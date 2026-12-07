import { supabase } from '../lib/supabase';
import { createListing } from './listings';
import { createAuction } from './auctions';
import { cachedFetch, invalidateCache } from './requestCache';

/**
 * Maps PostgreSQL snake_case database row to camelCase frontend receipt object
 */
export function mapReceiptFromDb(row) {
  if (!row) return null;
  return {
    id: row.id,
    receiptNumber: row.receipt_number,
    farmerId: row.farmer_id,
    farmerName: row.farmer_name,
    farmerPhone: row.farmer_phone || '',
    warehouseId: row.warehouse_id,
    warehouseName: row.warehouse_name,
    chamber: row.chamber,
    commodity: row.commodity,
    variety: row.variety,
    grade: row.grade,
    totalQuantity: Number(row.total_quantity || 0),
    availableQuantity: Number(row.available_quantity ?? row.total_quantity ?? 0),
    lockedQuantity: Number(row.locked_quantity || 0),
    unit: row.unit || 'kg',
    estimatedValue: Number(row.estimated_value || 0),
    storageFeeMonthly: Number(row.storage_fee_monthly || 0),
    quotedMonthlyRent: Number(row.storage_fee_monthly || 0),
    quotedRatePerTonne: Number(row.quoted_rate_per_tonne || (row.storage_fee_monthly && row.total_quantity ? Math.round((Number(row.storage_fee_monthly) / (Number(row.total_quantity) / 1000))) : 350)),
    assayedQuality: (row.assayed_quality && typeof row.assayed_quality === 'object') ? row.assayed_quality : {},
    storageDays: Number(
      row.assayed_quality?.storageDays ||
      (row.valid_until && row.deposited_at
        ? Math.max(1, Math.round((new Date(row.valid_until) - new Date(row.deposited_at)) / 86400000))
        : 30)
    ),
    transportMode: row.assayed_quality?.transportMode || 'self',
    transportRequested: Boolean(row.assayed_quality?.transportRequested),
    transportDeliveryId: row.assayed_quality?.transportDeliveryId || null,
    transportDeliveryNumber: row.assayed_quality?.transportDeliveryNumber || '',
    depositedAt: row.deposited_at,
    lastRentPaidAt: row.last_rent_paid_at,
    validUntil: row.valid_until,
    status: row.status || 'quote_requested',
    lienStatus: row.lien_status || 'unencumbered',
    isPledged: row.lien_status === 'pledged',
    lienHolderId: row.lien_holder_id || null,
    lienHolderName: row.lien_holder_name || null,
    lienLoanId: row.lien_loan_id || null,
    lienLoanNumber: row.lien_loan_number || null,
    pledgedAt: row.pledged_at || null,
    lienReleasedAt: row.lien_released_at || null,
    paymentMode: row.payment_mode || 'auto_deduct',
    initialPaymentStatus: row.initial_payment_status || 'pending',
    initialPaymentAmount: Number(row.initial_payment_amount || 0),
    rentPaymentHistory: Array.isArray(row.rent_payment_history) ? row.rent_payment_history : [],
    warehouseNotes: row.warehouse_notes || '',
    totalCommissionEarned: Number(row.total_commission_earned || 0),
    netSettledToWarehouse: Number(row.net_settled_to_warehouse || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Clean and format timestamp for PostgreSQL syntax compliance
 */
export function cleanTimestamp(val) {
  if (!val || val === '' || val === 'null' || val === 'undefined') return null;
  try {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}

/**
 * Fetch all warehouse receipts directly from Supabase PostgreSQL database
 */
export async function getWarehouseReceipts() {
  return cachedFetch('warehouses:receipts:all', async () => {
    try {
      const { data, error } = await supabase
        .from('warehouse_receipts')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Failed to fetch warehouse receipts from Supabase:', error);
        return [];
      }

      return (data || []).map(mapReceiptFromDb).filter(Boolean);
    } catch (err) {
      console.error('getWarehouseReceipts error:', err);
      return [];
    }
  }, 3000);
}

/**
 * Universal warehouse matcher (Strict Multi-Tenant Isolation)
 * Matches by exact warehouse ID, user/profile UUID, operator email, WDRA code, or exact facility name.
 * Prevents generic chamber collision or cross-tenant data leakage.
 */
export function isWarehouseMatch(r, userOrId, profile = null, managedWarehouseIds = null) {
  if (!r) return false;
  if (!userOrId && !profile) return false;

  const u = typeof userOrId === 'object' ? userOrId : { id: userOrId };
  const targetId = String(u?.id || (typeof userOrId === 'string' && !userOrId.includes('@') ? userOrId : '') || '').trim();
  const pId = String(profile?.id || profile?.userId || profile?.warehouseId || '').trim();
  const targetEmail = String(u?.email || profile?.email || profile?.operatorEmail || (typeof userOrId === 'string' && userOrId.includes('@') ? userOrId : '') || '').toLowerCase().trim();
  const targetName = String(profile?.companyName || profile?.company_name || profile?.warehouseName || profile?.facilityName || u?.companyName || u?.warehouseName || '').toLowerCase().trim();
  const targetWdra = String(profile?.wdraCode || profile?.wdraRegNo || u?.wdraCode || u?.wdraRegNo || '').toLowerCase().trim();

  const rWarehouseId = String(r.warehouseId || r.warehouse_id || r.userId || r.operatorId || '').trim();
  const rWarehouseEmail = String(r.warehouseEmail || r.warehouse_email || r.operatorEmail || '').toLowerCase().trim();
  const rWarehouseName = String(r.warehouseName || r.warehouse_name || '').toLowerCase().trim();
  const rWdra = String(r.wdraCode || r.wdra_code || '').toLowerCase().trim();

  const managedSet = Array.isArray(managedWarehouseIds)
    ? managedWarehouseIds
    : (Array.isArray(profile?.managedWarehouseIds) ? profile.managedWarehouseIds : null);

  // 1. Primary & Most Secure: Exact warehouse ID / Profile UUID / Managed Directory Warehouse ID match
  if (rWarehouseId) {
    if (targetId && rWarehouseId === targetId) return true;
    if (pId && rWarehouseId === pId) return true;
    if (managedSet && managedSet.includes(rWarehouseId)) return true;
  }

  // 2. Exact email match
  if (targetEmail && rWarehouseEmail && rWarehouseEmail === targetEmail) {
    return true;
  }

  // 3. Exact WDRA accreditation registration number match
  if (targetWdra && targetWdra.length > 3 && rWdra && rWdra === targetWdra) {
    return true;
  }

  // 4. Exact facility/company name match (Strict equality, never loose substring)
  if (targetName && targetName.length > 2 && rWarehouseName && rWarehouseName === targetName) {
    return true;
  }

  return false;
}

/**
 * Get warehouse inventory receipts for a farmer directly from database
 */
export async function getFarmerInventory(farmerId) {
  if (!farmerId) return [];
  return cachedFetch(`warehouses:farmer:${farmerId}`, async () => {
    try {
      const { data, error } = await supabase
        .from('warehouse_receipts')
        .select('*')
        .eq('farmer_id', String(farmerId))
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching farmer inventory from database:', error);
        // Fallback to full fetch & filter
        const all = await getWarehouseReceipts();
        return all.filter((r) => r.farmerId === farmerId || r.depositorId === farmerId);
      }

      return (data || []).map(mapReceiptFromDb).filter(Boolean);
    } catch (err) {
      console.error('getFarmerInventory error:', err);
      return [];
    }
  }, 3000);
}

/**
 * Get all receipts for a specific warehouse operator from database (Strict Isolation)
 */
export async function getWarehouseInventory(userOrId, profile = null, managedWarehouseIds = null) {
  if (!userOrId && !profile) return [];

  const all = await getWarehouseReceipts();
  // Strictly filter by warehouse match - never return another warehouse's lots or requests
  return all.filter((r) => isWarehouseMatch(r, userOrId, profile, managedWarehouseIds));
}

/**
 * Get warehouse operator stats & receipts
 */
export async function getWarehouseOperatorStats(userOrId, profile = null, managedWarehouseIds = null) {
  try {
    const receipts = await getWarehouseInventory(userOrId, profile, managedWarehouseIds);
    const activeReceipts = receipts.filter((r) => r.status === 'stored' || r.status === 'partially_listed');
    const totalValuation = activeReceipts.reduce((sum, r) => sum + (r.estimatedValue || 0), 0);
    const totalStoredKg = activeReceipts.reduce((sum, r) => sum + (r.totalQuantity || 0), 0);
    const totalStoredTonnes = Number((totalStoredKg / 1000).toFixed(1));
    const managedCap = Array.isArray(profile?.managedWarehouses) && profile.managedWarehouses.length > 0
      ? profile.managedWarehouses.reduce((sum, w) => sum + Number(w.capacityTotal || 0), 0)
      : 0;
    const capacityTonnes = managedCap > 0
      ? managedCap
      : (profile?.totalCapacityTonnes ? Number(profile.totalCapacityTonnes) : 2000);
    const computedOccupancy = capacityTonnes > 0 ? Number(((totalStoredTonnes / capacityTonnes) * 100).toFixed(1)) : 0;

    const u = typeof userOrId === 'object' ? userOrId : { id: userOrId };
    return {
      activeReceipts: activeReceipts.length,
      totalValuation: `₹${(totalValuation / 100000).toFixed(2)} Lakh`,
      totalStoredKg,
      totalStoredTonnes,
      releaseOrders: 0,
      occupancyPercentage: computedOccupancy,
      warehouse: {
        id: u?.id || profile?.id || '',
        name: profile?.companyName || profile?.warehouseName || u?.companyName || u?.name || 'Agri Storage Hub',
        capacity: `${capacityTonnes.toLocaleString('en-IN')} MT`,
        location: profile?.district ? `${profile.district}, ${profile.state || ''}` : 'Location Pending',
      },
    };
  } catch (err) {
    console.error('Error in getWarehouseOperatorStats:', err);
    return {
      activeReceipts: 0,
      totalValuation: '₹0',
      totalStoredKg: 0,
      totalStoredTonnes: 0,
      releaseOrders: 0,
      occupancyPercentage: 0,
    };
  }
}

/**
 * Create a new e-NWR Warehouse Receipt (Pure Database Operation)
 */
export async function createWarehouseReceipt(receiptData) {
  const generateId = () => {
    try {
      return crypto.randomUUID();
    } catch {
      return `inv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }
  };

  const generateReceiptNum = () => {
    const num = Math.floor(1000 + Math.random() * 9000);
    return `#eNWR-${num}`;
  };

  const id = receiptData.id || generateId();
  const receiptNum = receiptData.receiptNumber || generateReceiptNum();
  const totalQty = Number(receiptData.quantity || receiptData.totalQuantity || 1000);
  const estValue = Number(receiptData.priceEstimate ? receiptData.priceEstimate * totalQty : (receiptData.estimatedValue || totalQty * 40));

  let ratePerTonne = Number(receiptData.monthlyRatePerTonne || 350);
  if (receiptData.warehouseId) {
    const wh = getWarehouseById(receiptData.warehouseId);
    if (wh) {
      ratePerTonne = Number(wh.monthlyRatePerTonne || 350);
      if (receiptData.chamber && wh.chamberRates && wh.chamberRates[receiptData.chamber]) {
        ratePerTonne = Number(wh.chamberRates[receiptData.chamber]);
      }
    }
  }

  const calculatedMonthlyFee = Number(
    receiptData.storageFeeMonthly || Math.round((totalQty / 1000) * ratePerTonne)
  );

  const initialStatus = receiptData.status || 'quote_requested';
  const now = new Date().toISOString();

  const dbRow = {
    id,
    receipt_number: receiptNum,
    farmer_id: String(receiptData.farmerId || ''),
    farmer_name: String(receiptData.farmerName || 'Depositor / Farmer'),
    farmer_phone: String(receiptData.farmerPhone || ''),
    warehouse_id: String(receiptData.warehouseId || ''),
    warehouse_name: String(receiptData.warehouseName || 'Agri Storage Facility'),
    chamber: String(receiptData.chamber || 'General Storage Chamber'),
    commodity: String(receiptData.commodity || 'Agri Produce'),
    variety: String(receiptData.variety || 'Standard'),
    grade: String(receiptData.grade || 'A'),
    total_quantity: totalQty,
    available_quantity: totalQty,
    locked_quantity: 0,
    unit: String(receiptData.unit || 'kg'),
    estimated_value: estValue,
    storage_fee_monthly: calculatedMonthlyFee,
    assayed_quality: (receiptData.assayedQuality && typeof receiptData.assayedQuality === 'object') ? receiptData.assayedQuality : {
      moisture: '12%',
      purity: '99%',
      grade: receiptData.grade || 'A',
      assayStatus: 'Pending Assayer Check',
      storageDays: Number(receiptData.storageDays || 30),
      transportMode: receiptData.transportMode || 'self',
      transportRequested: Boolean(receiptData.transportRequested),
      transportDeliveryId: receiptData.transportDeliveryId || null,
      transportDeliveryNumber: receiptData.transportDeliveryNumber || '',
      pickupAddress: receiptData.pickupAddress || '',
    },
    deposited_at: initialStatus === 'stored' ? now : null,
    last_rent_paid_at: initialStatus === 'stored' ? now : null,
    valid_until: new Date(Date.now() + 3600000 * 24 * (Number(receiptData.storageDays) || 90)).toISOString(),
    status: initialStatus,
    warehouse_notes: String(receiptData.warehouseNotes || ''),
    created_at: now,
    updated_at: now,
  };

  const { data, error } = await supabase
    .from('warehouse_receipts')
    .upsert([dbRow], { onConflict: 'id' })
    .select()
    .single();

  if (error) {
    console.error('Failed to create warehouse receipt in database:', error);
    throw error;
  }

  const mapped = mapReceiptFromDb(data || dbRow);

  invalidateCache('warehouses:', 'notifications:', 'admin:');
  // Trigger UI events
  try {
    window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_created', { detail: mapped }));
    window.dispatchEvent(new Event('storage'));
  } catch {}

  return mapped;
}

export const requestDepositQuote = createWarehouseReceipt;
export const depositProduceToWarehouse = createWarehouseReceipt;
export const getInventory = getWarehouseReceipts;

/**
 * Delete a warehouse receipt / deposit lot permanently (Direct Database Operation)
 */
export async function deleteWarehouseReceipt(receiptId) {
  if (!receiptId) return false;
  try {
    const { error } = await supabase.from('warehouse_receipts').delete().eq('id', receiptId);
    if (error) {
      console.error('Failed to delete warehouse receipt from database:', error);
      return false;
    }
    invalidateCache('warehouses:', 'notifications:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_deleted', { detail: { id: receiptId } }));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    return true;
  } catch (err) {
    console.error('Delete receipt error:', err);
    return false;
  }
}

/**
 * Warehouse Operator provides customized rent quote & assigns chamber (Direct Database Operation)
 */
export async function provideWarehouseQuote(receiptId, { quotedRatePerTonne, quotedMonthlyRent, chamber, notes }) {
  if (!receiptId) return null;
  try {
    const updatePayload = {
      status: 'quote_provided',
      updated_at: new Date().toISOString(),
    };
    if (quotedMonthlyRent !== undefined) updatePayload.storage_fee_monthly = Number(quotedMonthlyRent);
    if (chamber) updatePayload.chamber = chamber;
    if (notes) updatePayload.warehouse_notes = notes;

    const { data, error } = await supabase
      .from('warehouse_receipts')
      .update(updatePayload)
      .eq('id', receiptId)
      .select()
      .single();

    if (error) {
      console.error('Error in provideWarehouseQuote database update:', error);
      return null;
    }

    const mapped = mapReceiptFromDb(data);
    invalidateCache('warehouses:', 'notifications:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_quote_updated', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    return mapped;
  } catch (err) {
    console.error('provideWarehouseQuote error:', err);
    return null;
  }
}

/**
 * Farmer accepts warehouse quote & initiates goods transit (Direct Database Operation)
 * Supports selecting payment mode (Advance Online, Gate Inward, or Auto-Deduct)
 */
export async function acceptWarehouseQuote(receiptId, paymentDetails = {}) {
  if (!receiptId) return null;
  try {
    const isAdvancePaid = Boolean(paymentDetails.isPaid || paymentDetails.mode === 'online_advance');
    const now = new Date().toISOString();
    const mode = paymentDetails.mode || (isAdvancePaid ? 'online_advance' : 'auto_deduct');

    let durationDays = Number(paymentDetails.extendedDays || paymentDetails.storageDays || 0);
    let existingRow = null;
    if (!durationDays || !paymentDetails.amount) {
      const { data: fetchedRow } = await supabase
        .from('warehouse_receipts')
        .select('storage_fee_monthly, assayed_quality, total_commission_earned, net_settled_to_warehouse')
        .eq('id', receiptId)
        .maybeSingle();
      existingRow = fetchedRow;
    }

    if (!durationDays || durationDays <= 0) {
      durationDays = Math.max(1, Number(existingRow?.assayed_quality?.storageDays || 30));
    }

    const fallbackMonthly = Number(existingRow?.storage_fee_monthly || 0);
    const amount = Number(paymentDetails.baseAmount || paymentDetails.amount || Math.round(fallbackMonthly * (durationDays / 30)) || 0);

    const updatePayload = {
      status: 'in_transit',
      payment_mode: mode,
      initial_payment_status: isAdvancePaid ? 'paid' : (mode === 'auto_deduct' ? 'escrow_lien' : 'pending'),
      initial_payment_amount: amount,
      updated_at: now,
    };

    if (isAdvancePaid) {
      const depositorFee = Math.round(amount * 0.0025 * 100) / 100;
      const warehouseFee = Math.round(amount * 0.0025 * 100) / 100;
      const totalCommission = Math.round((depositorFee + warehouseFee) * 100) / 100;
      const netWarehouseSettled = Math.round((amount - warehouseFee) * 100) / 100;
      const totalPaidByDepositor = Math.round((amount + depositorFee) * 100) / 100;

      updatePayload.last_rent_paid_at = now;
      updatePayload.valid_until = new Date(Date.now() + durationDays * 86400000).toISOString();
      updatePayload.total_commission_earned = Math.round((Number(existingRow?.total_commission_earned || 0) + totalCommission) * 100) / 100;
      updatePayload.net_settled_to_warehouse = Math.round((Number(existingRow?.net_settled_to_warehouse || 0) + netWarehouseSettled) * 100) / 100;

      const paymentRecord = {
        id: `rent_init_${Date.now()}`,
        receiptId,
        baseAmount: amount,
        amount,
        totalPaid: totalPaidByDepositor,
        depositorFee,
        warehouseFee,
        totalCommission,
        netWarehouseSettled,
        type: durationDays > 30 ? `${durationDays}_days_advance` : '1st_month_advance',
        paymentMethod: paymentDetails.method || 'Razorpay / UPI Online',
        transactionRef: paymentDetails.transactionRef || `INIT-RENT-${Math.floor(100000 + Math.random() * 900000)}`,
        paidAt: now,
        extendedDays: durationDays,
        paidBy: paymentDetails.paidBy || 'Farmer Depositor',
      };
      updatePayload.rent_payment_history = [paymentRecord];
    }

    const { data, error } = await supabase
      .from('warehouse_receipts')
      .update(updatePayload)
      .eq('id', receiptId)
      .select()
      .single();

    if (error) {
      console.error('Error in acceptWarehouseQuote database update:', error);
      return null;
    }

    const mapped = mapReceiptFromDb(data);
    invalidateCache('warehouses:', 'notifications:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_quote_updated', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    return mapped;
  } catch (err) {
    console.error('acceptWarehouseQuote error:', err);
    return null;
  }
}

/**
 * Record warehouse payment for storage dues via Razorpay Gateway
 */
export async function recordWarehouseRentPayment(receiptId, paymentDetails = {}) {
  if (!receiptId) return { success: false };
  try {
    const { data: receipt, error: fetchErr } = await supabase
      .from('warehouse_receipts')
      .select('*')
      .eq('id', receiptId)
      .maybeSingle();

    if (fetchErr || !receipt) {
      console.error('Receipt not found for recordWarehouseRentPayment:', fetchErr);
      return { success: false };
    }

    const extendedDays = Number(paymentDetails.extendedDays || 30);
    const paidAt = new Date().toISOString();
    const prevValid = receipt.valid_until ? new Date(receipt.valid_until) : new Date();
    const safePrevValid = isNaN(prevValid.getTime()) ? new Date() : prevValid;
    const newValidUntil = new Date(Math.max(Date.now(), safePrevValid.getTime()) + (extendedDays * 86400000)).toISOString();

    const paymentAmount = Number(paymentDetails.baseAmount || paymentDetails.amount || receipt.storage_fee_monthly || 0);
    // 0.25% Depositor booking fee + 0.25% Warehouse facilitation fee = 0.50% total platform revenue
    const depositorFee = Math.round(paymentAmount * 0.0025 * 100) / 100;
    const warehouseFee = Math.round(paymentAmount * 0.0025 * 100) / 100;
    const totalCommission = Math.round((depositorFee + warehouseFee) * 100) / 100;
    const netWarehouseSettled = Math.round((paymentAmount - warehouseFee) * 100) / 100;
    const totalPaidByDepositor = Math.round((paymentAmount + depositorFee) * 100) / 100;

    const paymentRecord = {
      id: `rent_rec_${Date.now()}`,
      receiptId,
      baseAmount: paymentAmount,
      amount: paymentAmount,
      totalPaid: totalPaidByDepositor,
      depositorFee,
      warehouseFee,
      totalCommission,
      netWarehouseSettled,
      paymentMethod: paymentDetails.method || 'Razorpay Gateway',
      transactionRef: paymentDetails.transactionRef || `WH-RCPT-${Math.floor(100000 + Math.random() * 900000)}`,
      paidAt,
      extendedDays,
      paidBy: paymentDetails.paidBy || receipt.farmer_name || 'Farmer Depositor',
      notes: paymentDetails.notes || 'Direct payment with 0.25% AgrowLink platform facilitation fee',
    };

    const existingHistory = Array.isArray(receipt.rent_payment_history) ? receipt.rent_payment_history : [];
    const prevCommission = Number(receipt.total_commission_earned || 0);
    const prevSettled = Number(receipt.net_settled_to_warehouse || 0);

    const { data: updated, error: updateErr } = await supabase
      .from('warehouse_receipts')
      .update({
        last_rent_paid_at: paidAt,
        valid_until: newValidUntil,
        initial_payment_status: 'paid',
        total_commission_earned: Math.round((prevCommission + totalCommission) * 100) / 100,
        net_settled_to_warehouse: Math.round((prevSettled + netWarehouseSettled) * 100) / 100,
        rent_payment_history: [paymentRecord, ...existingHistory],
        updated_at: paidAt,
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (updateErr) {
      console.error('Error recording warehouse payment in database:', updateErr);
      return { success: false };
    }

    const mapped = mapReceiptFromDb(updated);
    invalidateCache('warehouses:', 'notifications:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_stored', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    } catch {}

    return { success: true, receipt: mapped, payment: paymentRecord };
  } catch (err) {
    console.error('recordWarehouseRentPayment error:', err);
    return { success: false };
  }
}

/**
 * Farmer declines quote or cancels request (Direct Database Operation)
 */
export async function declineWarehouseQuote(receiptId, reason = 'Quote declined by depositor') {
  if (!receiptId) return null;
  try {
    const { data, error } = await supabase
      .from('warehouse_receipts')
      .update({
        status: 'rejected',
        warehouse_notes: reason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (error) {
      console.error('Error in declineWarehouseQuote database update:', error);
      return null;
    }

    const mapped = mapReceiptFromDb(data);
    invalidateCache('warehouses:', 'notifications:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_quote_updated', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    return mapped;
  } catch (err) {
    console.error('declineWarehouseQuote error:', err);
    return null;
  }
}

/**
 * Warehouse confirms gate arrival, assayer check, and officially issues eNWR (Direct Database Operation)
 */
export async function confirmProduceInward(receiptId, { actualWeight, assayerGrade, moisture, chamberBay }) {
  if (!receiptId) return null;
  try {
    const now = new Date();
    const verifiedWeight = actualWeight ? Number(actualWeight) : undefined;
    const verifiedGrade = assayerGrade || 'A';

    const { data: existingRow } = await supabase
      .from('warehouse_receipts')
      .select('assayed_quality')
      .eq('id', receiptId)
      .maybeSingle();

    const existingAssayed = (existingRow?.assayed_quality && typeof existingRow.assayed_quality === 'object')
      ? existingRow.assayed_quality
      : {};
    const durationDays = Number(existingAssayed.storageDays || 30);

    const updatePayload = {
      status: 'stored',
      grade: verifiedGrade,
      assayed_quality: {
        ...existingAssayed,
        moisture: moisture ? `${moisture}%` : '11.8%',
        purity: '99.2%',
        grade: verifiedGrade,
        assayStatus: `WDRA Certified Grade ${verifiedGrade}`,
        assayedAt: now.toISOString(),
      },
      deposited_at: now.toISOString(),
      last_rent_paid_at: now.toISOString(),
      valid_until: new Date(now.getTime() + durationDays * 86400000).toISOString(),
      updated_at: now.toISOString(),
    };

    if (verifiedWeight !== undefined) {
      updatePayload.total_quantity = verifiedWeight;
      updatePayload.available_quantity = verifiedWeight;
    }
    if (chamberBay) {
      updatePayload.chamber = chamberBay;
    }

    const { data, error } = await supabase
      .from('warehouse_receipts')
      .update(updatePayload)
      .eq('id', receiptId)
      .select()
      .single();

    if (error) {
      console.error('Error confirming produce inward in database:', error);
      return null;
    }

    const mapped = mapReceiptFromDb(data);
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_stored', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    return mapped;
  } catch (err) {
    console.error('confirmProduceInward error:', err);
    return null;
  }
}

/**
 * Resolve authoritative warehouse pickup details for a warehouse-origin listing or order
 */
export async function resolveWarehousePickupLocation(warehouseId, receiptNumber = null, chamber = null) {
  if (!warehouseId) return null;
  try {
    const { data: wh } = await supabase
      .from('warehouses')
      .select('id, name, state, district, address, operator_name, operator_id')
      .eq('id', warehouseId)
      .maybeSingle();

    if (!wh) return null;

    let contactPhone = '';
    if (wh.operator_id) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('phone')
        .eq('id', wh.operator_id)
        .maybeSingle();
      if (prof?.phone) contactPhone = prof.phone;
    }

    const chamberPart = chamber ? ` (${chamber})` : '';
    const fullAddress = [
      `${wh.name || 'Certified Warehouse'}${chamberPart}`,
      wh.address,
      wh.district,
      wh.state,
    ]
      .filter(Boolean)
      .join(', ');

    return {
      warehouseId: wh.id,
      warehouseName: wh.name || '',
      state: wh.state || '',
      district: wh.district || '',
      address: fullAddress,
      rawAddress: wh.address || '',
      landmark: receiptNumber
        ? `Warehouse Gate Pickup (e-NWR ${receiptNumber})`
        : 'Certified Warehouse Gate Pickup',
      contactName: wh.name || wh.operator_name || 'Warehouse Manager',
      phone: contactPhone,
    };
  } catch (err) {
    console.warn('resolveWarehousePickupLocation notice:', err);
    return null;
  }
}

/**
 * List produce from inventory for direct marketplace sale (Direct Database Operation)
 */
export async function listProduceFromInventory(receiptId, listData, currentUser = null) {
  if (!receiptId) return null;
  try {
    const { data: receipt, error: fetchErr } = await supabase
      .from('warehouse_receipts')
      .select('*')
      .eq('id', receiptId)
      .maybeSingle();

    if (fetchErr || !receipt) {
      console.error('Receipt not found for listing:', fetchErr);
      return null;
    }

    // Security Check: Block listing if active institutional lien exists
    if (receipt.lien_status === 'pledged') {
      const lender = receipt.lien_holder_name || 'an institutional lender';
      const loan = receipt.lien_loan_number ? ` under loan #${receipt.lien_loan_number}` : '';
      throw new Error(`Cannot list produce: Warehouse receipt #${receipt.receipt_number || receiptId} has an active institutional lien held by ${lender}${loan}. Multiple pledges or sales of mortgaged stock are strictly prohibited.`);
    }

    const qtyToList = Number(listData.quantity || receipt.available_quantity);
    const newAvail = Math.max(0, Number(receipt.available_quantity || 0) - qtyToList);
    const newLocked = Number(receipt.locked_quantity || 0) + qtyToList;
    const newStatus = newAvail === 0 ? 'listed' : 'partially_listed';

    const { data: updated, error: updateErr } = await supabase
      .from('warehouse_receipts')
      .update({
        available_quantity: newAvail,
        locked_quantity: newLocked,
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (updateErr) {
      console.error('Error updating receipt for listing in database:', updateErr);
      throw new Error(updateErr.message || 'Database rejected listing pledged warehouse receipt.');
    }

    // Create the actual marketplace trade item (Direct Listing or Live Clock Auction)
    const farmerId = receipt.farmer_id || currentUser?.id || '';
    const farmerName = receipt.farmer_name || currentUser?.name || 'Farmer';
    const saleType = listData.saleType || 'direct';
    const pricePerKg = Number(listData.pricePerUnit || listData.price || 40);

    const whLoc = await resolveWarehousePickupLocation(
      receipt.warehouse_id,
      receipt.receipt_number,
      receipt.chamber
    );
    const resolvedState = whLoc?.state || 'Tamil Nadu';
    const resolvedDistrict = whLoc?.district || 'Certified Warehouse Hub';
    const resolvedVillage = whLoc?.address || [receipt.warehouse_name, receipt.chamber].filter(Boolean).join(' - ');
    const resolvedLandmark = whLoc?.landmark || (receipt.receipt_number ? `Warehouse Gate Pickup (e-NWR ${receipt.receipt_number})` : '');

    let createdTradeItem = null;
    if (saleType === 'auction') {
      createdTradeItem = await createAuction({
        farmerId,
        farmerName,
        commodity: receipt.commodity,
        variety: receipt.variety || 'Standard Lot',
        grade: receipt.grade || 'Grade A',
        quantity: qtyToList,
        unit: receipt.unit || 'kg',
        startingBid: pricePerKg,
        reservePrice: Number(listData.reservePrice || pricePerKg * 1.1),
        durationMinutes: 1440,
        state: resolvedState,
        district: resolvedDistrict,
        village: resolvedVillage,
        originWarehouseId: receipt.warehouse_id,
        originReceiptNumber: receipt.receipt_number,
      });
    } else {
      createdTradeItem = await createListing({
        farmerId,
        farmerName,
        commodity: receipt.commodity,
        variety: receipt.variety || 'Standard Lot',
        grade: receipt.grade || 'Grade A',
        quantity: qtyToList,
        unit: receipt.unit || 'kg',
        price: pricePerKg,
        pricePerUnit: pricePerKg,
        totalAmount: qtyToList * pricePerKg,
        saleType: 'direct',
        state: resolvedState,
        district: resolvedDistrict,
        village: resolvedVillage,
        landmark: resolvedLandmark,
        status: 'active',
        originWarehouseId: receipt.warehouse_id,
        originReceiptNumber: receipt.receipt_number,
      });
    }

    invalidateCache('warehouses:', 'listings:', 'notifications:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_stored', { detail: mapReceiptFromDb(updated) }));
      window.dispatchEvent(new CustomEvent('agrolnk_listings_updated', { detail: createdTradeItem }));
      window.dispatchEvent(new Event('storage'));
    } catch {}

    const mapped = mapReceiptFromDb(updated);
    mapped.createdListing = createdTradeItem;
    return mapped;
  } catch (err) {
    console.error('listProduceFromInventory error:', err);
    throw err;
  }
}

/**
 * Dispatch produce from warehouse upon sale or self-pickup (Direct Database Operation)
 */
export async function dispatchProduceFromWarehouse(receiptId, dispatchData = {}) {
  if (!receiptId) return null;
  try {
    const { data: receipt, error: fetchErr } = await supabase
      .from('warehouse_receipts')
      .select('*')
      .eq('id', receiptId)
      .maybeSingle();

    if (fetchErr || !receipt) {
      console.error('Receipt not found for dispatch:', fetchErr);
      throw new Error(fetchErr?.message || 'Warehouse receipt not found for dispatch.');
    }

    // Security Check: Block physical withdrawal if active institutional lien exists (DB triggers also enforce this)
    if (receipt.lien_status === 'pledged') {
      const lender = receipt.lien_holder_name || 'an institutional financier';
      throw new Error(`Cannot release produce: Warehouse receipt #${receipt.receipt_number || receiptId} has an active institutional lien held by ${lender}. Physical withdrawal is prohibited until loan clearance.`);
    }

    const qtyToDispatch = Number(dispatchData.quantity || receipt.locked_quantity || receipt.total_quantity);
    const updatedAvail = Math.max(0, Number(receipt.available_quantity || 0) - (dispatchData.fromAvailable ? qtyToDispatch : 0));
    const updatedLocked = Math.max(0, Number(receipt.locked_quantity || 0) - (!dispatchData.fromAvailable ? qtyToDispatch : 0));
    const isFullyCleared = updatedAvail + updatedLocked === 0;
    const targetStatus = isFullyCleared ? 'released' : (updatedAvail === 0 ? 'listed' : 'partially_listed');

    const { data: updated, error: updateErr } = await supabase
      .from('warehouse_receipts')
      .update({
        available_quantity: updatedAvail,
        locked_quantity: updatedLocked,
        status: targetStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (updateErr) {
      console.error('Error updating receipt for dispatch in database:', updateErr);
      throw new Error(updateErr.message || 'Database rejected dispatch of warehouse receipt.');
    }

    return mapReceiptFromDb(updated);
  } catch (err) {
    console.error('dispatchProduceFromWarehouse error:', err);
    throw err;
  }
}

/**
 * Un-list produce from Marketplace back to Warehouse Receipt (unlocks locked_quantity -> available_quantity)
 */
export async function unlistProduceToWarehouse(receiptId) {
  if (!receiptId) throw new Error('Receipt ID is required.');
  try {
    const { data: receipt, error: fetchErr } = await supabase
      .from('warehouse_receipts')
      .select('*')
      .eq('id', receiptId)
      .maybeSingle();

    if (fetchErr || !receipt) {
      throw new Error(fetchErr?.message || 'Warehouse receipt not found.');
    }

    const lockedQty = Number(receipt.locked_quantity || 0);
    if (lockedQty <= 0) {
      throw new Error('No listed/locked stock remaining on this receipt to un-list.');
    }

    // Safety check: block un-listing if an active non-cancelled paid order exists for this receipt
    if (receipt.receipt_number) {
      const { data: linkedListings } = await supabase
        .from('listings')
        .select('id')
        .eq('origin_receipt_number', receipt.receipt_number)
        .neq('status', 'cancelled');

      const listingIds = (linkedListings || []).map((l) => l.id).filter(Boolean);
      if (listingIds.length > 0) {
        const { data: activeOrders } = await supabase
          .from('orders')
          .select('id, order_number, status')
          .in('listing_id', listingIds)
          .not('status', 'in', '("cancelled","completed")');

        if (activeOrders && activeOrders.length > 0) {
          throw new Error(
            `Cannot un-list while order #${activeOrders[0].order_number || activeOrders[0].id} is active (${activeOrders[0].status}). Cancel or complete that order first.`
          );
        }

        await supabase
          .from('listings')
          .update({ quantity: 0, status: 'cancelled', updated_at: new Date().toISOString() })
          .in('id', listingIds);
      }
    }

    const restoredAvail = Math.round((Number(receipt.available_quantity || 0) + lockedQty) * 10000) / 10000;
    const { data: updated, error: updateErr } = await supabase
      .from('warehouse_receipts')
      .update({
        available_quantity: restoredAvail,
        locked_quantity: 0,
        status: 'stored',
        updated_at: new Date().toISOString(),
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (updateErr) throw updateErr;

    invalidateCache('warehouses:', 'listings:', 'notifications:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_stored', { detail: mapReceiptFromDb(updated) }));
      window.dispatchEvent(new CustomEvent('agrolnk_listings_updated'));
      window.dispatchEvent(new Event('storage'));
    } catch {}

    return mapReceiptFromDb(updated);
  } catch (err) {
    console.error('unlistProduceToWarehouse error:', err);
    throw err;
  }
}

/**
 * Warehouse confirms Return-to-Origin (RTO) Gate-In for a mid-transit cancelled shipment
 */
export async function confirmWarehouseReturnGateIn(deliveryId, receiptNumber = null) {
  if (!deliveryId) throw new Error('Delivery ID is required.');
  try {
    const nowIso = new Date().toISOString();
    const { data: dlv, error: dlvErr } = await supabase
      .from('deliveries')
      .select('*')
      .eq('id', deliveryId)
      .maybeSingle();

    if (dlvErr || !dlv) throw dlvErr || new Error('Delivery record not found.');

    // Complete the return delivery
    await supabase
      .from('deliveries')
      .update({
        status: 'completed',
        notes: `${dlv.notes ? `${dlv.notes} | ` : ''}Returned to warehouse gate at ${nowIso}`,
        updated_at: nowIso,
      })
      .eq('id', dlv.id);

    // Restore stock on the originating warehouse receipt if present
    const targetReceiptNo = receiptNumber || dlv.pickup_location?.originReceiptNumber || null;
    let updatedReceipt = null;
    if (targetReceiptNo) {
      const { data: rec } = await supabase
        .from('warehouse_receipts')
        .select('*')
        .eq('receipt_number', targetReceiptNo)
        .maybeSingle();

      if (rec) {
        const returnedQty = Number(dlv.quantity || 0);
        const nextAvail = Math.round((Number(rec.available_quantity || 0) + returnedQty) * 10000) / 10000;
        const nextLocked = Math.max(0, Math.round((Number(rec.locked_quantity || 0) - returnedQty) * 10000) / 10000);
        const { data: recUpd } = await supabase
          .from('warehouse_receipts')
          .update({
            available_quantity: nextAvail,
            locked_quantity: nextLocked,
            status: 'stored',
            updated_at: nowIso,
          })
          .eq('id', rec.id)
          .select()
          .maybeSingle();
        if (recUpd) updatedReceipt = mapReceiptFromDb(recUpd);
      }
    }

    invalidateCache('warehouses:', 'deliveries:', 'orders:', 'notifications:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_receipt_stored', { detail: updatedReceipt }));
      window.dispatchEvent(new Event('storage'));
    } catch {}

    return { deliveryId: dlv.id, receipt: updatedReceipt };
  } catch (err) {
    console.error('confirmWarehouseReturnGateIn error:', err);
    throw err;
  }
}

/**
 * Settle warehouse storage rental dues (Direct Database Operation)
 */
export async function payStorageRent(receiptId, paymentDetails = {}) {
  if (!receiptId) return { success: false };
  try {
    const { data: receipt, error: fetchErr } = await supabase
      .from('warehouse_receipts')
      .select('*')
      .eq('id', receiptId)
      .maybeSingle();

    if (fetchErr || !receipt) {
      console.error('Receipt not found for payStorageRent:', fetchErr);
      return { success: false };
    }

    const extendedDays = Number(paymentDetails.extendedDays || 30);
    const paidAt = new Date().toISOString();
    const prevValid = receipt.valid_until ? new Date(receipt.valid_until) : new Date();
    const safePrevValid = isNaN(prevValid.getTime()) ? new Date() : prevValid;
    const newValidUntil = new Date(Math.max(Date.now(), safePrevValid.getTime()) + (extendedDays * 86400000)).toISOString();

    const { data: updated, error: updateErr } = await supabase
      .from('warehouse_receipts')
      .update({
        last_rent_paid_at: paidAt,
        valid_until: newValidUntil,
        updated_at: paidAt,
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (updateErr) {
      console.error('Error updating rent in database:', updateErr);
      return { success: false };
    }

    const mapped = mapReceiptFromDb(updated);
    const paymentRecord = {
      id: `rent_pay_${Date.now()}`,
      receiptId,
      amount: Number(paymentDetails.amount || 0),
      paymentMethod: paymentDetails.method || 'UPI / Auto-Escrow',
      transactionRef: `RENT-TXN-${Math.floor(100000 + Math.random() * 900000)}`,
      paidAt,
      extendedDays,
      paidBy: paymentDetails.paidBy || 'Farmer Depositor',
    };

    return { success: true, receipt: mapped, payment: paymentRecord };
  } catch (err) {
    console.error('payStorageRent error:', err);
    return { success: false };
  }
}

/**
 * Calculate accrued storage rental dues and validity metrics for an e-NWR lot
 */
export function calculateStorageRentalDues(receipt) {
  const safeFallback = {
    monthlyRate: 700,
    dailyRate: 23,
    daysStored: 0,
    accruedDue: 0,
    amountDue: 0,
    daysRemaining: 90,
    validUntil: new Date(Date.now() + 90 * 86400000).toISOString(),
    isExpiringSoon: false,
    isExpired: false,
    paymentMode: 'auto_deduct_or_direct',
  };

  if (!receipt) return safeFallback;

  try {
    const totalQty = Number(receipt.totalQuantity || receipt.quantity || 0);
    const monthlyRate = Number(receipt.storageFeeMonthly || receipt.quotedMonthlyRent || (totalQty > 0 ? Math.round((totalQty / 1000) * 350) : 700)) || 700;
    const dailyRate = Math.round(monthlyRate / 30) || 23;

    // Use monthly deadline status to determine if rent is actually due
    const deadline = calculateMonthlyRentDeadline(receipt);
    const isDue = deadline ? Boolean(deadline.isDue) : false;
    const amountDue = isDue ? (deadline.totalDue || monthlyRate) : 0;

    const now = new Date();
    let depositedDate = receipt.depositedAt ? new Date(receipt.depositedAt) : now;
    if (isNaN(depositedDate.getTime())) depositedDate = now;

    const daysStored = Math.max(0, Math.floor((now - depositedDate) / (1000 * 60 * 60 * 24)));

    // Expiry calculation
    let validUntilDate = receipt.validUntil ? new Date(receipt.validUntil) : new Date(depositedDate.getTime() + 90 * 86400000);
    if (isNaN(validUntilDate.getTime())) {
      validUntilDate = new Date(now.getTime() + 90 * 86400000);
    }

    const daysRemaining = Math.ceil((validUntilDate - now) / (1000 * 60 * 60 * 24));

    return {
      monthlyRate,
      dailyRate,
      daysStored,
      accruedDue: amountDue,
      amountDue: amountDue,
      isDue,
      daysRemaining: isNaN(daysRemaining) ? 90 : Math.max(0, daysRemaining),
      validUntil: isNaN(validUntilDate.getTime()) ? new Date().toISOString() : validUntilDate.toISOString(),
      isExpiringSoon: !isNaN(daysRemaining) && daysRemaining <= 10 && daysRemaining > 0,
      isExpired: !isNaN(daysRemaining) && daysRemaining <= 0,
      paymentMode: 'auto_deduct_or_direct',
    };
  } catch (err) {
    console.warn('Error calculating storage rental dues:', err);
    return safeFallback;
  }
}

/**
 * Get warehouse & storage notifications and alerts
 */
export function getWarehouseNotifications(userId, role = 'farmer', receiptsList = null) {
  const notifications = [];
  if (!userId) return [];

  const list = Array.isArray(receiptsList) ? receiptsList : [];

  list.forEach((r) => {
    if (!r) return;
    if ((role === 'farmer' || role === 'fpo') && r.farmerId && r.farmerId !== userId) return;
    if (role === 'warehouse' && r.warehouseId && r.warehouseId !== userId) return;

    const dues = calculateStorageRentalDues(r);
    if (!dues) return;

    if (role === 'farmer' || role === 'fpo') {
      if (dues.isExpired && r.status === 'stored') {
        notifications.push({
          id: `notif_expired_${r.id || Math.random()}`,
          type: 'warning',
          title: 'Storage Term Expired — Daily Rent Accruing',
          message: `${r.commodity || 'Commodity'} lot (${r.receiptNumber || 'Receipt'}) at ${r.warehouseName || 'Warehouse'} has passed its storage validity. Total due: ₹${(dues.accruedDue || dues.monthlyRate).toLocaleString('en-IN')} (₹${dues.dailyRate}/day).`,
          date: new Date().toISOString(),
          receiptId: r.id,
          amountDue: dues.accruedDue || dues.amountDue || 0,
        });
      } else if (dues.isExpiringSoon) {
        notifications.push({
          id: `notif_exp_${r.id || Math.random()}`,
          type: 'warning',
          title: 'Storage Validity Expiring Soon',
          message: `${r.commodity || 'Commodity'} lot (${r.receiptNumber || 'Receipt'}) at ${r.warehouseName || 'Warehouse'} has ${dues.daysRemaining} days remaining. Settle rent or list for direct sale.`,
          date: new Date().toISOString(),
          receiptId: r.id,
          amountDue: dues.accruedDue || dues.amountDue || 0,
        });
      }
      if (dues.accruedDue > 0 && dues.daysStored >= 25) {
        notifications.push({
          id: `notif_rent_${r.id || Math.random()}`,
          type: 'info',
          title: 'Monthly Storage Rent Due Reminder',
          message: `Rent of ₹${dues.accruedDue.toLocaleString('en-IN')} is due for ${r.commodity || 'Commodity'} lot (${r.receiptNumber || 'Receipt'}). Auto-deduct on sale or pay online.`,
          date: new Date().toISOString(),
          receiptId: r.id,
          amountDue: dues.accruedDue || dues.amountDue || 0,
        });
      }
    } else if (role === 'warehouse') {
      if (r.status === 'stored' && (dues.isExpired || dues.isDue)) {
        notifications.push({
          id: `wh_due_${r.id || Math.random()}`,
          type: 'warning',
          title: dues.isExpired ? 'Storage Term Overdue — Rent Pending' : 'Storage Rent Due Soon',
          message: `${r.farmerName || 'Farmer'}'s ${r.commodity || 'Produce'} (${r.receiptNumber || 'Receipt'}) has ₹${(dues.accruedDue || dues.monthlyRate).toLocaleString('en-IN')} rent due.`,
          date: new Date().toISOString(),
          receiptId: r.id,
          amountDue: dues.accruedDue || dues.amountDue || 0,
        });
      }
      if (r.status === 'stored') {
        notifications.push({
          id: `wh_notif_${r.id || Math.random()}`,
          type: 'success',
          title: 'Active In-Storage Produce Lot',
          message: `${r.farmerName || 'Farmer'} deposited ${r.totalQuantity || 0} ${r.unit || 'kg'} ${r.commodity || 'Produce'} in ${r.chamber || 'Chamber'}.`,
          date: r.depositedAt || new Date().toISOString(),
          receiptId: r.id,
        });
      }
    }
  });

  return notifications;
}

/**
 * Simple Monthly Rent Deadline Tracker
 */
export function calculateMonthlyRentDeadline(receipt) {
  if (!receipt || receipt.status !== 'stored') return null;

  const now = new Date();
  let deposited = receipt.depositedAt ? new Date(receipt.depositedAt) : now;
  if (isNaN(deposited.getTime())) deposited = now;

  let lastPaid = receipt.lastRentPaidAt ? new Date(receipt.lastRentPaidAt) : deposited;
  if (isNaN(lastPaid.getTime())) lastPaid = deposited;

  const paidDurationDays = Math.max(
    1,
    Number(
      receipt.rentPaymentHistory?.[0]?.extendedDays ||
      receipt.storageDays ||
      receipt.assayedQuality?.storageDays ||
      30
    )
  );
  let nextDueDate = receipt.validUntil
    ? new Date(receipt.validUntil)
    : new Date(lastPaid.getTime() + paidDurationDays * 86400000);
  if (isNaN(nextDueDate.getTime())) {
    nextDueDate = new Date(lastPaid.getTime() + paidDurationDays * 86400000);
  }
  const diffDays = Math.ceil((nextDueDate - now) / (1000 * 60 * 60 * 24));
  const monthlyAmount = Number(receipt.storageFeeMonthly) || Math.round((Number(receipt.totalQuantity || 0) / 1000) * 350);

  const dailyRate = Math.round(monthlyAmount / 30) || 12;

  if (diffDays > 5) {
    return {
      status: 'paid',
      label: `Paid • ${diffDays}d left`,
      daysRemaining: diffDays,
      daysOverdue: 0,
      overduePenalty: 0,
      nextDueDate: nextDueDate.toISOString(),
      monthlyAmount,
      dailyRate,
      accruedDue: 0,
      totalDue: 0,
      isDue: false,
      paymentMode: receipt.paymentMode || 'auto_deduct',
      initialPaymentStatus: receipt.initialPaymentStatus || 'pending',
    };
  } else if (diffDays >= 0) {
    return {
      status: 'due_soon',
      label: diffDays === 0 ? 'Due Today' : `Due in ${diffDays}d`,
      daysRemaining: diffDays,
      daysOverdue: 0,
      overduePenalty: 0,
      nextDueDate: nextDueDate.toISOString(),
      monthlyAmount,
      dailyRate,
      accruedDue: monthlyAmount,
      totalDue: monthlyAmount,
      isDue: true,
      paymentMode: receipt.paymentMode || 'auto_deduct',
      initialPaymentStatus: receipt.initialPaymentStatus || 'pending',
    };
  } else {
    const overdueDays = Math.abs(diffDays);
    const extraDaysRent = overdueDays * dailyRate;
    return {
      status: 'overdue',
      label: `${overdueDays}d Overdue (+₹${extraDaysRent.toLocaleString('en-IN')})`,
      daysRemaining: 0,
      daysOverdue: overdueDays,
      overduePenalty: 0,
      extraDaysRent,
      nextDueDate: nextDueDate.toISOString(),
      monthlyAmount,
      dailyRate,
      accruedDue: monthlyAmount + extraDaysRent,
      totalDue: monthlyAmount + extraDaysRent,
      isDue: true,
      paymentMode: receipt.paymentMode || 'auto_deduct',
      initialPaymentStatus: receipt.initialPaymentStatus || 'pending',
    };
  }
}

export const DEMO_WAREHOUSES = [];
const WAREHOUSE_PROFILES_KEY = 'agrolnk_warehouse_profiles';

/**
 * Get all available active warehouses directly from Supabase PostgreSQL database
 */
export async function getWarehouses() {
  return cachedFetch('warehouses:list', async () => {
    const activeWarehouses = [];

    try {
      const [
        { data: dbProfiles, error: profError },
        { data: dbDirectory, error: dirError },
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, email, name, company_name, phone, state, district, address, kyc_status, meta')
          .eq('role', 'warehouse'),
        supabase
          .from('warehouses')
          .select('*')
          .order('district', { ascending: true })
          .order('name', { ascending: true }),
      ]);

      if (!profError && Array.isArray(dbProfiles)) {
        dbProfiles.forEach((p) => {
          const meta = p.meta || {};
          if (meta.managesDirectoryWarehouses) return;
          const isVerified = p.kyc_status === 'verified' || meta.verificationStatus === 'verified';

          if (isVerified) {
            const approvedCapacity = Number(meta.totalCapacityTonnes || p.totalCapacityTonnes || 2000);
            const baseRate = Number(meta.monthlyRatePerTonne || p.monthlyRatePerTonne || 350);
            const resolvedName = p.company_name || meta.companyName || p.name || 'Agri Storage Hub';
            const resolvedDistrict = p.district || 'Salem';

            const existingIdx = activeWarehouses.findIndex(
              (w) =>
                w.id === p.id ||
                (w.name?.toLowerCase() === resolvedName.toLowerCase() &&
                  w.district?.toLowerCase() === resolvedDistrict.toLowerCase())
            );

            const chambersToUse = (Array.isArray(meta.storageTypes) && meta.storageTypes.length > 0)
              ? meta.storageTypes
              : ['Chamber A1 (Multi-Commodity)'];

            const formattedChambers = Array.isArray(chambersToUse) && chambersToUse.length > 0 && typeof chambersToUse[0] === 'object'
              ? chambersToUse.map((st) => `${st.name} (${st.capacity}T - ${st.temp || 'Controlled'})`)
              : chambersToUse;

            const dynamicWh = {
              id: p.id || `wh_${Date.now()}`,
              userId: p.id,
              email: p.email || '',
              name: resolvedName,
              companyName: resolvedName,
              warehouseName: resolvedName,
              code: `WH-${(p.district || 'TN').slice(0, 3).toUpperCase()}-${(p.id || '101').slice(0, 4).toUpperCase()}`,
              wdraCode: meta.wdraCode || 'WDRA/2025/VERIFIED',
              wdraRegNo: meta.wdraCode || 'WDRA/2025/VERIFIED',
              location: p.district && p.state ? `${p.district}, ${p.state}` : (p.district || p.state || 'Tamil Nadu'),
              district: resolvedDistrict,
              state: p.state || 'Tamil Nadu',
              address: p.address ? `${p.address}${p.district ? `, ${p.district}` : ''}` : (p.district || 'Tamil Nadu'),
              type: 'WDRA Accredited Agri Storage',
              facilityType: 'WDRA Accredited Agri Storage',
              capacity: `${approvedCapacity.toLocaleString('en-IN')} MT`,
              totalCapacityTonnes: approvedCapacity,
              occupiedTonnes: 0,
              occupancyPct: 0,
              occupancyPercent: 0,
              temperatureRange: (typeof chambersToUse[0] === 'object' && chambersToUse[0]?.temp) || '2°C to 12°C',
              humidityRange: '85% to 95% RH',
              monthlyRatePerKg: Number((baseRate / 1000).toFixed(2)),
              monthlyRatePerTonne: baseRate,
              chamberRates: meta.chamberRates || {},
              minBillingDays: Number(meta.minBillingDays || p.minBillingDays || 0),
              handlingFeePerTonne: Number(meta.handlingFeePerTonne || p.handlingFeePerTonne || 0),
              enableBulkDiscount: Boolean(meta.enableBulkDiscount || p.enableBulkDiscount || false),
              bulkDiscountThreshold: Number(meta.bulkDiscountThreshold || p.bulkDiscountThreshold || 50),
              bulkDiscountRate: Number(meta.bulkDiscountRate || p.bulkDiscountRate || 10),
              operatorContact: p.phone || meta.phone || '+91 98421 88901',
              websiteUrl: meta.websiteUrl || '',
              commodities: ['Tomato', 'Potato', 'Onion', 'Turmeric', 'Grains', 'Pulses'],
              chambers: formattedChambers,
              isUserSubmitted: true,
              isDirectoryOnly: false,
              verificationStatus: 'verified',
              hasPendingReview: Boolean(meta.hasPendingReview),
            };

            if (existingIdx >= 0) {
              activeWarehouses[existingIdx] = { ...activeWarehouses[existingIdx], ...dynamicWh };
            } else {
              activeWarehouses.push(dynamicWh);
            }
          }
        });
      }

      if (!dirError && Array.isArray(dbDirectory)) {
        dbDirectory.forEach((row) => {
          const cap = Number(row.capacity_total || 0);
          const avail = Number(row.capacity_available ?? cap);
          const baseRate = Number(row.storage_fee_per_mt_monthly || 350);
          const isCold = Boolean(row.is_cold_storage);
          const dist = row.district || 'Tamil Nadu';
          const state = row.state || 'Tamil Nadu';

          const alreadyExists = activeWarehouses.some(
            (w) =>
              w.id === row.id ||
              (w.name?.toLowerCase() === (row.name || '').toLowerCase() &&
                w.district?.toLowerCase() === dist.toLowerCase())
          );

          if (!alreadyExists) {
            activeWarehouses.push({
              id: row.id,
              userId: null,
              email: '',
              name: row.name,
              companyName: row.name,
              warehouseName: row.name,
              operatorName: row.operator_name || 'State / Regulated Storage',
              code: `WH-${dist.slice(0, 3).toUpperCase()}-${String(row.id).replace(/^wh_tn_/i, '').toUpperCase()}`,
              wdraCode: row.wdra_reg_no || 'STATE-DIRECTORY',
              wdraRegNo: row.wdra_reg_no || 'STATE-DIRECTORY',
              location: `${dist}, ${state}`,
              district: dist,
              state,
              address: row.address || `${dist}, ${state}`,
              type: isCold ? 'Cold Storage Facility' : (row.operator_name || 'Dry Agri Godown'),
              facilityType: isCold ? 'Cold Storage Facility' : (row.operator_name || 'Dry Agri Godown'),
              isColdStorage: isCold,
              capacity: `${cap.toLocaleString('en-IN')} ${row.unit || 'MT'}`,
              totalCapacityTonnes: cap,
              availableCapacityTonnes: avail,
              occupiedTonnes: Math.max(0, cap - avail),
              occupancyPct: cap > 0 ? Math.round(((cap - avail) / cap) * 100) : 0,
              occupancyPercent: cap > 0 ? Math.round(((cap - avail) / cap) * 100) : 0,
              temperatureRange: row.temperature_range || (isCold ? '2°C to 8°C' : 'Ambient (Dry)'),
              humidityRange: isCold ? '85% to 95% RH' : 'Ambient',
              monthlyRatePerKg: Number((baseRate / 1000).toFixed(2)),
              monthlyRatePerTonne: baseRate,
              chamberRates: {},
              minBillingDays: 0,
              handlingFeePerTonne: 0,
              enableBulkDiscount: false,
              bulkDiscountThreshold: 50,
              bulkDiscountRate: 10,
              operatorContact: '',
              websiteUrl: '',
              remarks: row.remarks || '',
              commodities: isCold
                ? ['Tomato', 'Potato', 'Onion', 'Fruits', 'Vegetables']
                : ['Paddy', 'Rice', 'Grains', 'Pulses', 'Turmeric'],
              chambers: Array.isArray(row.chambers) && row.chambers.length > 0
                ? row.chambers
                : [isCold ? 'Cold Chamber 1' : 'Dry Godown 1'],
              isUserSubmitted: false,
              isDirectoryOnly: true,
              verificationStatus: 'verified',
              hasPendingReview: false,
            });
          }
        });
      }

      if (activeWarehouses.length === 0) {
        try {
          localStorage.removeItem(WAREHOUSE_PROFILES_KEY);
        } catch {}
        return [];
      }

      // Sync warehouses into cache in normalized shape so getWarehousesSync / getWarehouseById resolve
      try {
        const rawExisting = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
        const existingCache = rawExisting ? JSON.parse(rawExisting) : {};
        activeWarehouses.forEach((wh) => {
          if (wh.id) existingCache[wh.id] = { ...(existingCache[wh.id] || {}), ...wh };
          if (wh.email) existingCache[wh.email] = { ...(existingCache[wh.email] || {}), ...wh };
        });
        localStorage.setItem(WAREHOUSE_PROFILES_KEY, JSON.stringify(existingCache));
      } catch {}
    } catch (err) {
      console.warn('Supabase getWarehouses direct query notice:', err);
    }

    return activeWarehouses;
  }, 15000);
}

export async function getManagedWarehouses(userId) {
  if (!userId) return [];
  return cachedFetch(`warehouses:managed:${userId}`, async () => {
    try {
      const { data, error } = await supabase
        .from('warehouses')
        .select('id, name, operator_name, state, district, address, capacity_total, capacity_available, unit, is_cold_storage, temperature_range, storage_fee_per_mt_monthly, chambers, remarks, operator_id')
        .eq('operator_id', String(userId))
        .order('district', { ascending: true })
        .order('name', { ascending: true });

      if (error || !Array.isArray(data)) return [];
      return data.map((row) => ({
        id: row.id,
        name: row.name,
        operatorName: row.operator_name || '',
        state: row.state || 'Tamil Nadu',
        district: row.district || '',
        address: row.address || '',
        capacityTotal: Number(row.capacity_total || 0),
        capacityAvailable: Number(row.capacity_available ?? row.capacity_total ?? 0),
        unit: row.unit || 'MT',
        isColdStorage: Boolean(row.is_cold_storage),
        temperatureRange: row.temperature_range || '',
        monthlyRatePerTonne: Number(row.storage_fee_per_mt_monthly || 350),
        chambers: Array.isArray(row.chambers) ? row.chambers : [],
        remarks: row.remarks || '',
        operatorId: row.operator_id || null,
      }));
    } catch (err) {
      console.warn('getManagedWarehouses error:', err);
      return [];
    }
  }, 15000);
}

export function getWarehousesSync() {
  const active = [];
  try {
    const raw = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
    const profiles = raw ? JSON.parse(raw) : {};
    Object.values(profiles).forEach((p) => {
      if (p && (p.verificationStatus === 'verified' || p.kycStatus === 'verified')) {
        if (p.id?.startsWith('wh_demo_') || p.id === 'usr_warehouse_04') return;
        const existingIdx = active.findIndex((w) => w.id === p.userId || w.id === p.id);
        if (existingIdx >= 0) {
          active[existingIdx] = { ...active[existingIdx], ...p };
        } else {
          active.push(p);
        }
      }
    });
  } catch {}
  return active;
}

export function getWarehouseById(id, warehouseList = null) {
  const all = warehouseList || getWarehousesSync();
  return all.find((w) => w.id === id) || null;
}

export function getWarehouseProfile(userId, userEmail) {
  try {
    const raw = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
    const profiles = raw ? JSON.parse(raw) : {};
    if (userId && profiles[userId]) return profiles[userId];
    if (userEmail && profiles[userEmail]) return profiles[userEmail];
    return null;
  } catch {
    return null;
  }
}

export async function getWarehouseOperatorProfile(userIdOrEmail) {
  if (!userIdOrEmail) return null;

  const rawTarget = String(userIdOrEmail).trim();
  return cachedFetch(`warehouses:op:${rawTarget.toLowerCase()}`, async () => {
    try {
      let query = supabase.from('profiles').select('id, email, phone, role, name, company_name, state, district, address, pincode, kyc_status, meta');
      if (rawTarget.includes('@')) {
        query = query.ilike('email', rawTarget);
      } else {
        query = query.eq('id', rawTarget);
      }
      let { data: profile, error } = await query.maybeSingle();

      if (!profile && !rawTarget.includes('@')) {
        const { data: byEmail } = await supabase
          .from('profiles')
          .select('id, email, phone, role, name, company_name, state, district, address, pincode, kyc_status, meta')
          .ilike('email', rawTarget)
          .maybeSingle();
        if (byEmail) profile = byEmail;
      }

      if (!error && profile) {
        const meta = profile.meta || {};
        if (meta.setupCompleted || meta.totalCapacityTonnes || profile.company_name || profile.address) {
          const isVerified = profile.kyc_status === 'verified';
          const hasActivePendingChanges = Boolean(meta.pendingChanges && Object.keys(meta.pendingChanges).length > 0 && !isVerified);

          const mapped = {
            ...meta,
            userId: profile.id,
            id: profile.id,
            email: profile.email,
            phone: profile.phone || meta.phone || '',
            role: profile.role || 'warehouse',
            operatorName: profile.name,
            companyName: profile.company_name || meta.companyName || meta.warehouseName || '',
            warehouseName: profile.company_name || meta.warehouseName || meta.companyName || '',
            state: profile.state || meta.state || 'Tamil Nadu',
            district: profile.district || meta.district || 'Salem',
            address: profile.address || meta.address || '',
            pincode: profile.pincode || meta.pincode || '',
            monthlyRatePerTonne: Number(meta.monthlyRatePerTonne || 350),
            monthlyRatePerKg: Number(meta.monthlyRatePerKg || 0.35),
            chamberRates: meta.chamberRates || {},
            kycStatus: profile.kyc_status || 'pending',
            verificationStatus: isVerified ? 'verified' : (profile.kyc_status || meta.verificationStatus || 'pending'),
            hasPendingReview: isVerified ? false : hasActivePendingChanges,
            setupCompleted: Boolean(meta.setupCompleted || meta.totalCapacityTonnes || profile.company_name),
          };

          try {
            const raw = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
            const profiles = raw ? JSON.parse(raw) : {};
            if (profile.id) profiles[profile.id] = mapped;
            if (profile.email) profiles[profile.email] = mapped;
            localStorage.setItem(WAREHOUSE_PROFILES_KEY, JSON.stringify(profiles));
          } catch {}

          return mapped;
        }
      }
    } catch (err) {
      console.warn('Supabase getWarehouseOperatorProfile fetch notice:', err);
    }

    const localProfile = getWarehouseProfile(userIdOrEmail);
    if (localProfile) {
      return { ...localProfile, role: localProfile.role || 'warehouse' };
    }
    return null;
  }, 10000);
}

export async function saveWarehouseProfile(userId, profileData) {
  try {
    const raw = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
    const profiles = raw ? JSON.parse(raw) : {};
    const localExisting = profiles[userId] || (profileData.email ? profiles[profileData.email] : null) || {};

    let serverProfile = null;
    try {
      const { data: currentProf } = await supabase
        .from('profiles')
        .select('id, email, kyc_status, company_name, address, meta')
        .or(`id.eq.${userId || 'none'},email.eq.${profileData.email || 'none'}`)
        .maybeSingle();
      if (currentProf) serverProfile = currentProf;
    } catch {}

    const serverMeta = serverProfile?.meta && typeof serverProfile.meta === 'object' ? serverProfile.meta : {};
    const authoritativeKycStatus = serverProfile?.kyc_status || 'pending';
    const existing = {
      ...localExisting,
      ...serverMeta,
      companyName: serverProfile?.company_name || serverMeta.companyName || localExisting.companyName,
      address: serverProfile?.address || serverMeta.address || localExisting.address,
      setupCompleted: Boolean(serverMeta.setupCompleted || serverMeta.totalCapacityTonnes || serverProfile?.company_name || localExisting.setupCompleted),
      verificationStatus: authoritativeKycStatus === 'verified' ? 'verified' : authoritativeKycStatus,
    };

    const isInitialSetup = !existing.setupCompleted;
    const isPreviouslyVerified = authoritativeKycStatus === 'verified';

    const protectedFieldsChanged = !isInitialSetup && isPreviouslyVerified && (
      Number(existing.totalCapacityTonnes) !== Number(profileData.totalCapacityTonnes) ||
      existing.wdraCode !== profileData.wdraCode ||
      existing.gstin !== profileData.gstin ||
      existing.companyName !== profileData.companyName ||
      existing.address !== profileData.address ||
      JSON.stringify(existing.storageTypesConfig) !== JSON.stringify(profileData.storageTypesConfig) ||
      JSON.stringify(existing.customChambers || []) !== JSON.stringify(profileData.customChambers || []) ||
      JSON.stringify(existing.documentNames) !== JSON.stringify(profileData.documentNames)
    );

    const baseRate = Number(profileData.monthlyRatePerTonne || existing.monthlyRatePerTonne || 350);
    const kgRate = Number((baseRate / 1000).toFixed(2));
    const chamberRates = profileData.chamberRates || existing.chamberRates || {};

    let updated;

    if (protectedFieldsChanged) {
      updated = {
        ...existing,
        role: existing.role || profileData.role || 'warehouse',
        websiteUrl: profileData.websiteUrl || existing.websiteUrl,
        phone: profileData.phone || existing.phone,
        monthlyRatePerTonne: baseRate,
        monthlyRatePerKg: kgRate,
        chamberRates,
        hasPendingReview: true,
        verificationStatus: 'modification_pending',
        pendingChanges: {
          ...profileData,
          requestedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };
    } else {
      updated = {
        ...existing,
        ...profileData,
        userId,
        role: profileData.role || existing.role || 'warehouse',
        monthlyRatePerTonne: baseRate,
        monthlyRatePerKg: kgRate,
        chamberRates,
        setupCompleted: true,
        hasPendingReview: isInitialSetup,
        verificationStatus: isPreviouslyVerified ? 'verified' : 'pending',
        pendingChanges: isInitialSetup ? { ...profileData, requestedAt: new Date().toISOString() } : null,
        updatedAt: new Date().toISOString(),
      };
    }

    const docsToUse = protectedFieldsChanged ? (profileData.documentUrls || {}) : (updated.documentUrls || {});
    const namesToUse = protectedFieldsChanged ? (profileData.documentNames || {}) : (updated.documentNames || {});

    const docList = [];
    if (namesToUse.wdraCert || docsToUse.wdraCert) {
      docList.push({
        type: 'WDRA Accreditation Certificate',
        number: (protectedFieldsChanged ? profileData.wdraCode : updated.wdraCode) || 'WDRA Submitted',
        status: 'pending',
        fileUrl: docsToUse.wdraCert || '',
        fileName: namesToUse.wdraCert || '',
      });
    }

    if (namesToUse.gstinCert || docsToUse.gstinCert) {
      docList.push({
        type: 'GST / Commercial Storage License',
        number: (protectedFieldsChanged ? profileData.gstin : updated.gstin) || 'GST Submitted',
        status: 'pending',
        fileUrl: docsToUse.gstinCert || '',
        fileName: namesToUse.gstinCert || '',
      });
    }

    if (docsToUse.insuranceCert || namesToUse.insuranceCert) {
      docList.push({
        type: 'Storage Facility Insurance / FSSAI',
        number: 'Insured Facility',
        status: 'pending',
        fileUrl: docsToUse.insuranceCert || '',
        fileName: namesToUse.insuranceCert || '',
      });
    }

    updated.documents = docList;
    profiles[userId] = updated;
    if (profileData.email) profiles[profileData.email] = updated;
    localStorage.setItem(WAREHOUSE_PROFILES_KEY, JSON.stringify(profiles));

    // Persist to Supabase Database 'profiles' table
    try {
      let existingDbMeta = {};
      try {
        const { data: currentProf } = await supabase
          .from('profiles')
          .select('meta')
          .or(`id.eq.${userId || 'none'},email.eq.${profileData.email || 'none'}`)
          .maybeSingle();
        if (currentProf?.meta && typeof currentProf.meta === 'object') {
          existingDbMeta = currentProf.meta;
        }
      } catch {}

      const dbPayload = {
        company_name: updated.companyName || updated.warehouseName,
        state: updated.state || 'Tamil Nadu',
        district: updated.district || 'Salem',
        address: updated.address || '',
        pincode: updated.pincode || '',
        kyc_status: updated.verificationStatus === 'verified' ? 'verified' : 'pending',
        meta: {
          ...existingDbMeta,
          totalCapacityTonnes: updated.totalCapacityTonnes,
          storageTypes: updated.storageTypes,
          storageTypesConfig: updated.storageTypesConfig,
          customChambers: updated.customChambers || [],
          chambers: updated.chambers || [],
          wdraCode: updated.wdraCode,
          gstin: updated.gstin,
          websiteUrl: updated.websiteUrl,
          documentNames: updated.documentNames,
          documentUrls: updated.documentUrls,
          documents: docList,
          monthlyRatePerTonne: updated.monthlyRatePerTonne,
          monthlyRatePerKg: updated.monthlyRatePerKg,
          chamberRates: updated.chamberRates,
          setupCompleted: true,
          verificationStatus: updated.verificationStatus,
          hasPendingReview: updated.hasPendingReview,
          pendingChanges: updated.pendingChanges,
        },
        updated_at: new Date().toISOString(),
      };

      if (userId) {
        const { data: updatedRows, error: idErr } = await supabase
          .from('profiles')
          .update(dbPayload)
          .eq('id', userId)
          .select('id');

        if (idErr || !Array.isArray(updatedRows) || updatedRows.length === 0) {
          let emailUpdated = false;
          if (profileData.email) {
            const { data: emailRows } = await supabase
              .from('profiles')
              .update(dbPayload)
              .ilike('email', profileData.email.trim())
              .select('id');
            emailUpdated = Array.isArray(emailRows) && emailRows.length > 0;
          }
          if (!emailUpdated) {
            await supabase
              .from('profiles')
              .upsert(
                {
                  id: userId,
                  name: updated.operatorName || profileData.operatorName || 'Warehouse Operator',
                  email: (profileData.email || '').trim().toLowerCase(),
                  phone: updated.phone || '',
                  role: 'warehouse',
                  ...dbPayload,
                },
                { onConflict: 'id' }
              );
          }
        }
      } else if (profileData.email) {
        await supabase
          .from('profiles')
          .update(dbPayload)
          .ilike('email', profileData.email.trim());
      }
    } catch (dbErr) {
      console.warn('Supabase profile database update notice:', dbErr);
    }

    invalidateCache('warehouses:', 'profile:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_user_profile_updated', { detail: updated }));
      window.dispatchEvent(new CustomEvent('agrolnk_kyc_updated', { detail: updated }));
    } catch {}

    return updated;
  } catch (err) {
    console.error('Error saving warehouse profile:', err);
    throw err;
  }
}

export async function approveWarehouseProfileModification(userId) {
  try {
    const raw = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
    const profiles = raw ? JSON.parse(raw) : {};
    let p = profiles[userId] || (profiles && Object.values(profiles).find(item => item.email === userId || item.id === userId));
    if (!p && userId) {
      p = await getWarehouseOperatorProfile(userId);
    }
    if (!p) return null;

    let merged;
    if (p.pendingChanges) {
      merged = {
        ...p,
        ...p.pendingChanges,
        pendingChanges: null,
        hasPendingReview: false,
        verificationStatus: 'verified',
        verifiedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } else {
      merged = {
        ...p,
        hasPendingReview: false,
        verificationStatus: 'verified',
        verifiedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    if (userId) profiles[userId] = merged;
    if (merged.id) profiles[merged.id] = merged;
    if (merged.email) profiles[merged.email] = merged;
    localStorage.setItem(WAREHOUSE_PROFILES_KEY, JSON.stringify(profiles));

    // Sync to Supabase Database profiles table
    try {
      const targetId = merged.id || userId;
      const targetEmail = merged.email || '';
      let filter = targetId ? `id.eq.${targetId}` : '';
      if (targetEmail) {
        filter = filter ? `${filter},email.eq.${targetEmail}` : `email.eq.${targetEmail}`;
      }

      if (targetId) {
        try {
          await supabase.rpc('admin_update_kyc_status_atomic', {
            p_user_id: String(targetId),
            p_new_status: 'verified',
            p_audit_notes: 'Approved warehouse facility modification.',
          });
        } catch {}
      }

      if (filter) {
        const { data: existingProf } = await supabase
          .from('profiles')
          .select('meta')
          .or(filter)
          .maybeSingle();

        const existingMeta = existingProf?.meta || {};
        await supabase
          .from('profiles')
          .update({
            kyc_status: 'verified',
            meta: {
              ...existingMeta,
              ...merged,
              verificationStatus: 'verified',
              hasPendingReview: false,
              pendingChanges: null,
            },
            updated_at: new Date().toISOString(),
          })
          .or(filter);
      }
    } catch (dbErr) {
      console.warn('Could not sync approved warehouse profile to Supabase:', dbErr);
    }

    invalidateCache('warehouses:', 'profile:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_profile_updated', { detail: merged }));
      window.dispatchEvent(new CustomEvent('agrolnk_kyc_updated', { detail: merged }));
      window.dispatchEvent(new CustomEvent('agrolnk_user_profile_updated', { detail: merged }));
    } catch {}

    return merged;
  } catch (err) {
    console.error('Error approving warehouse profile modification:', err);
    return null;
  }
}

export async function rejectWarehouseProfileModification(userId, reason = 'Modification rejected by Compliance Board') {
  try {
    const raw = localStorage.getItem(WAREHOUSE_PROFILES_KEY);
    const profiles = raw ? JSON.parse(raw) : {};
    let p = profiles[userId] || (profiles && Object.values(profiles).find(item => item.email === userId || item.id === userId));
    if (!p && userId) {
      p = await getWarehouseOperatorProfile(userId);
    }
    if (!p) return null;

    const reverted = {
      ...p,
      pendingChanges: null,
      hasPendingReview: false,
      lastRejectionReason: reason,
      updatedAt: new Date().toISOString(),
    };

    if (userId) profiles[userId] = reverted;
    if (reverted.id) profiles[reverted.id] = reverted;
    if (reverted.email) profiles[reverted.email] = reverted;
    localStorage.setItem(WAREHOUSE_PROFILES_KEY, JSON.stringify(profiles));

    try {
      const targetId = reverted.id || userId;
      const targetEmail = reverted.email || '';
      let filter = targetId ? `id.eq.${targetId}` : '';
      if (targetEmail) {
        filter = filter ? `${filter},email.eq.${targetEmail}` : `email.eq.${targetEmail}`;
      }
      if (filter) {
        const { data: existingProf } = await supabase
          .from('profiles')
          .select('meta')
          .or(filter)
          .maybeSingle();
        const existingMeta = existingProf?.meta || {};
        await supabase
          .from('profiles')
          .update({
            meta: {
              ...existingMeta,
              hasPendingReview: false,
              pendingChanges: null,
              lastRejectionReason: reason,
            },
            updated_at: new Date().toISOString(),
          })
          .or(filter);
      }
    } catch {}

    invalidateCache('warehouses:', 'profile:', 'admin:');
    try {
      window.dispatchEvent(new CustomEvent('agrolnk_warehouse_profile_updated', { detail: reverted }));
      window.dispatchEvent(new CustomEvent('agrolnk_kyc_updated', { detail: reverted }));
      window.dispatchEvent(new CustomEvent('agrolnk_user_profile_updated', { detail: reverted }));
    } catch {}

    return reverted;
  } catch (err) {
    console.error('Error rejecting warehouse profile modification:', err);
    return null;
  }
}

/**
 * Fetch outbound Marketplace deliveries originating from this warehouse (by warehouseId or receiptNumber)
 */
export async function getWarehouseOutboundDeliveries(warehouseIds = [], receiptNumbers = []) {
  try {
    const whSet = new Set((warehouseIds || []).filter(Boolean).map(String));
    const rcptSet = new Set((receiptNumbers || []).filter(Boolean).map(String));
    if (whSet.size === 0 && rcptSet.size === 0) return [];

    const { data, error } = await supabase
      .from('deliveries')
      .select('id, delivery_number, order_id, order_number, farmer_id, farmer_name, buyer_id, buyer_name, transporter_id, transporter_name, commodity, variety, grade, quantity, unit, status, pickup_location, delivery_location, pickup_otp, created_at, updated_at')
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error || !Array.isArray(data)) return [];

    return data
      .filter((row) => {
        const p = row.pickup_location || {};
        return (
          (p.warehouseId && whSet.has(String(p.warehouseId))) ||
          (p.originReceiptNumber && rcptSet.has(String(p.originReceiptNumber)))
        );
      })
      .map((row) => ({
        id: row.id,
        deliveryNumber: row.delivery_number,
        orderId: row.order_id,
        orderNumber: row.order_number,
        farmerId: row.farmer_id,
        farmerName: row.farmer_name,
        buyerId: row.buyer_id,
        buyerName: row.buyer_name,
        transporterId: row.transporter_id,
        transporterName: row.transporter_name,
        commodity: row.commodity,
        variety: row.variety,
        grade: row.grade,
        quantity: Number(row.quantity || 0),
        unit: row.unit || 'kg',
        status: row.status,
        pickupLocation: row.pickup_location || {},
        deliveryLocation: row.delivery_location || {},
        pickupOtpVerified: ['picked_up', 'dispatched', 'in_transit', 'delivered', 'completed', 'returning_to_origin'].includes(String(row.status || '').toLowerCase()),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  } catch (err) {
    console.warn('getWarehouseOutboundDeliveries notice:', err);
    return [];
  }
}
