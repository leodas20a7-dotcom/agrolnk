import { supabase } from '../lib/supabase';
import { createDelivery, getDeliveryForOrder } from './deliveries';
import { processLiveEscrowDeposit, processLiveEscrowRelease } from './escrowApi';
import { getUserBankDetails } from './bankDetails';
import { broadcastDataChange } from './syncChannel';
import { sendNotification } from './notifications';
import { getCurrentUser } from './auth';
import { convertVolume, normalizeUnitName } from './pricingUnits';
import { calculateFreightFinancials } from './commission';
import { deductListingQuantity } from './listings';
import { resolveWarehousePickupLocation } from './warehouses';
import { parseAuctionWarehouseOrigin } from './auctions';
import { cachedFetch, invalidateCache } from './requestCache';

function mapOrderFromDb(row) {
  if (!row) return null;
  const deliveryLocation = row.delivery_location || (
    row.buyer_address || row.buyer_district || row.buyer_state
      ? {
          state: row.buyer_state || row.state || '',
          district: row.buyer_district || row.district || '',
          address: row.buyer_address || '',
          pincode: row.buyer_pincode || '',
          companyName: row.buyer_company || '',
          phone: row.buyer_phone || '',
        }
      : null
  );

  return {
    id: row.id,
    orderNumber: row.order_number,
    listingId: row.listing_id,
    auctionId: row.auction_id,
    buyerId: row.buyer_id,
    buyerName: row.buyer_name,
    buyerPhone: row.buyer_phone || row.buyerPhone || row.meta?.buyer_phone || row.meta?.buyerPhone || null,
    buyerEmail: row.buyer_email || row.buyerEmail || row.meta?.buyer_email || row.meta?.buyerEmail || null,
    buyerCompany: row.buyer_company || row.buyerCompany || row.meta?.buyer_company || row.meta?.buyerCompany || null,
    buyerAddress: row.buyer_address || deliveryLocation?.address || null,
    buyerDistrict: row.buyer_district || deliveryLocation?.district || null,
    buyerState: row.buyer_state || deliveryLocation?.state || null,
    buyerPincode: row.buyer_pincode || deliveryLocation?.pincode || null,
    deliveryLocation: deliveryLocation,
    farmerId: row.farmer_id,
    farmerName: row.farmer_name,
    farmerPhone: row.farmer_phone || row.farmerPhone || row.meta?.farmer_phone || row.meta?.farmerPhone || null,
    farmerEmail: row.farmer_email || row.farmerEmail || row.meta?.farmer_email || row.meta?.farmerEmail || null,
    commodity: row.commodity,
    variety: row.variety,
    grade: row.grade,
    quantity: Number(row.quantity),
    unit: row.unit,
    quantityInListingUnit: row.quantity_in_listing_unit || row.quantityInListingUnit || row.meta?.quantity_in_listing_unit || null,
    listingUnit: row.listing_unit || row.listingUnit || row.meta?.listing_unit || null,
    totalKg: row.total_kg || row.totalKg || row.meta?.total_kg || null,
    totalMT: row.total_mt || row.totalMT || row.meta?.total_mt || null,
    totalQuintals: row.total_quintals || row.totalQuintals || row.meta?.total_quintals || null,
    pricePerUnit: Number(row.price_per_unit),
    totalAmount: Number(row.total_amount),
    freightAmount:
      row.freight_amount !== undefined && row.freight_amount !== null
        ? Number(row.freight_amount)
        : row.freightAmount !== undefined
        ? Number(row.freightAmount)
        : 0,
    freightFeeAmount:
      row.freight_fee_amount !== undefined && row.freight_fee_amount !== null
        ? Number(row.freight_fee_amount)
        : row.freightFeeAmount !== undefined
        ? Number(row.freightFeeAmount)
        : 0,
    grandTotalAmount:
      row.grand_total_amount !== undefined && row.grand_total_amount !== null
        ? Number(row.grand_total_amount)
        : row.grandTotalAmount !== undefined
        ? Number(row.grandTotalAmount)
        : Number(row.total_amount || 0),
    rfqExpiresAt: row.rfq_expires_at || row.rfqExpiresAt || null,
    state: row.state,
    district: row.district,
    escrowStatus: row.escrow_status || (row.status === 'completed' ? 'released' : 'funded'),
    status: row.status || 'placed',
    adminVerifiedBy: row.admin_verified_by || null,
    adminVerificationStatus: row.admin_verification_status || (row.status === 'completed' ? 'approved' : 'pending'),
    adminCallNotes: row.admin_call_notes || null,
    adminVerifiedAt: row.admin_verified_at || null,
    buyerConfirmedArrival: row.buyer_confirmed_arrival ?? (row.buyer_arrival_verified || !!row.buyer_verified_at || false),
    buyerArrivalVerified: row.buyer_arrival_verified || !!row.buyer_verified_at || false,
    buyerVerifiedAt: row.buyer_verified_at || null,
    payoutBankName: row.payout_bank_name || null,
    payoutAccountNumber: row.payout_account_number || null,
    payoutIfsc: row.payout_ifsc || null,
    bankUtr: row.bank_utr || row.payment_id || null,
    paymentMode: row.payment_mode || 'direct',
    paymentMethod: row.payment_method || row.payment_mode || 'direct',
    disbursedAt: row.disbursed_at || null,
    cancellationReason: row.cancellation_reason || null,
    cancelledBy: row.cancelled_by || null,
    cancelledAt: row.cancelled_at || null,
    refundUtr: row.refund_utr || null,
    refundAmount: row.refund_amount !== undefined && row.refund_amount !== null ? Number(row.refund_amount) : null,
    refundedAt: row.refunded_at || null,
    driverCompensationAmount: Number(row.driver_compensation_amount || 0),
    rtoRequested: Boolean(row.rto_requested),
    rtoReason: row.rto_reason || null,
    rtoApprovedAt: row.rto_approved_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const LOCAL_ORDERS_KEY = 'agrolnk_orders_local';

function getOrderCacheOwnerId() {
  try {
    const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    return u?.id || u?.email || 'anon';
  } catch {
    return 'anon';
  }
}

function dedupeOrdersList(list = []) {
  const seen = new Set();
  const deduped = [];
  for (const item of list) {
    if (!item) continue;
    const key = item.id || item.orderNumber;
    if (key && !seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }
  return deduped;
}

function getLocalOrders() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem(LOCAL_ORDERS_KEY);
    }
  } catch {}
  return [];
}

function replaceLocalOrders(_list = []) {
  // No-op: Order state is 100% server-authoritative in Supabase public.orders
}

function clearLegacyOrderOverrideKeys() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    localStorage.removeItem(LOCAL_ORDERS_KEY);
    Object.keys(localStorage).forEach((k) => {
      if (
        k.startsWith('agrolnk_order_status_') ||
        k.startsWith('agrolnk_order_escrow_') ||
        k.startsWith('agrolnk_buyer_verified_')
      ) {
        localStorage.removeItem(k);
      }
    });
  } catch {}
}

function saveLocalOrder(_item) {
  // No-op: Order state is 100% server-authoritative in Supabase public.orders
}

const generateStandardUuid = () => {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
  } catch {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

/**
 * Get all orders from Supabase merged with local cache
 */
export async function getOrders() {
  return cachedFetch('orders:all', async () => {
    let remote = [];
    let isDbSuccess = false;
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        remote = data.map(mapOrderFromDb);
        isDbSuccess = true;
      }
    } catch (err) {
      console.error('Error in getOrders:', err);
    }

    // When database query succeeds, Supabase is the 100% single source of truth (no split-brain overrides or stale local merges)
    if (isDbSuccess) {
      clearLegacyOrderOverrideKeys();
      if (remote.length === 0) {
        try {
          localStorage.removeItem(LOCAL_ORDERS_KEY);
          localStorage.removeItem('agrolnk_orders');
          localStorage.removeItem('agrolnk_farmer_orders');
          localStorage.removeItem('agrolnk_buyer_orders');
        } catch {}
        return [];
      }

      const authoritative = remote.map((r) => ({
        ...r,
        status: r.status || 'pending',
        escrowStatus: r.escrowStatus || 'pending',
        buyerConfirmedArrival: Boolean(r.buyerConfirmedArrival || r.buyerArrivalVerified),
        buyerArrivalVerified: Boolean(r.buyerArrivalVerified || r.buyerConfirmedArrival),
      }));

      // Replace local offline cache atomically with authoritative server truth
      replaceLocalOrders(authoritative);
      return authoritative;
    }

    // True offline fallback scoped to the active user when database request failed
    return getLocalOrders();
  }, 3000);
}

/**
 * Get orders for a specific buyer (strictly confidential to this buyer)
 */
export async function getBuyerOrders(buyerId, currentUser) {
  try {
    const all = await getOrders();
    const activeUser = (currentUser && (currentUser.id || currentUser.email))
      ? currentUser
      : (typeof getCurrentUser === 'function' ? getCurrentUser() : null) || {};
    const userEmail = (activeUser?.email || '').toLowerCase().trim();
    const userName = (activeUser?.name || '').toLowerCase().trim();
    const uid = String(buyerId || activeUser?.id || '').trim();

    if (!uid && !userEmail && !userName) return [];

    const buyerList = all.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'deleted') return false;

      const bName = (o.buyerName || '').toLowerCase().trim();
      const bEmail = (o.buyerEmail || '').toLowerCase().trim();
      const bId = String(o.buyerId || '').trim();

      const matchId = Boolean(uid && bId && (bId.toLowerCase() === uid.toLowerCase()));
      const matchEmail = Boolean(userEmail && bEmail && (bEmail === userEmail || bId.toLowerCase() === userEmail));
      const matchName = Boolean(userName && bName && !['buyer', 'verified buyer', 'user'].includes(bName) && bName === userName);

      return matchId || matchEmail || matchName;
    });

    // Deduplicate duplicate unquoted RFQs for the same produce lot:
    // When the buyer placed multiple RFQ quote requests for the same lot, keep only the latest active one
    // and cancel the superseded older ones.
    const seenRfqLots = new Set();
    const deduped = [];
    // Sort newest first so the active order (#AGM-6317) is retained
    buyerList.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    for (const o of buyerList) {
      const isUnquotedRfq = (o.status === 'awaiting_freight_quote' || Boolean(o.awaitingFreightQuote)) && !o.freightAmount;
      if (isUnquotedRfq) {
        const lotKey = `${o.listingId || ''}_${o.commodity || ''}_${o.variety || ''}_${o.farmerName || ''}`;
        if (seenRfqLots.has(lotKey)) {
          // Superseded duplicate RFQ from repeat clicks - cancel it in background
          try {
            updateOrderStatus(o.id || o.orderNumber, 'cancelled').catch(() => {});
          } catch {}
          continue;
        }
        seenRfqLots.add(lotKey);
      }
      deduped.push(o);
    }

    return deduped;
  } catch (err) {
    console.error('Error in getBuyerOrders:', err);
    return [];
  }
}

/**
 * Get orders for a specific farmer (strictly confidential to this farmer)
 */
export async function getFarmerOrders(farmerId, currentUser) {
  try {
    const all = await getOrders();
    const activeUser = (currentUser && (currentUser.id || currentUser.email))
      ? currentUser
      : (typeof getCurrentUser === 'function' ? getCurrentUser() : null) || {};
    const userEmail = (activeUser?.email || '').toLowerCase().trim();
    const userName = (activeUser?.name || '').toLowerCase().trim();
    const uid = String(farmerId || activeUser?.id || '').trim();

    if (!uid && !userEmail && !userName) return [];

    const farmerList = all.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'deleted') return false;

      const fName = (o.farmerName || '').toLowerCase().trim();
      const fEmail = (o.farmerEmail || '').toLowerCase().trim();
      const fId = String(o.farmerId || '').toLowerCase().trim();

      const matchId = Boolean(uid && fId && (fId === uid.toLowerCase()));
      const matchEmail = Boolean(userEmail && (fEmail === userEmail || fId === userEmail));
      const matchName = Boolean(
        userName &&
        fName &&
        !['farmer', 'verified producer', 'producer', 'user'].includes(fName) &&
        (fName === userName || fName.includes(userName) || userName.includes(fName))
      );

      return matchId || matchEmail || matchName;
    });

    const seenRfqLots = new Set();
    const deduped = [];
    farmerList.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    for (const o of farmerList) {
      const isUnquotedRfq = (o.status === 'awaiting_freight_quote' || Boolean(o.awaitingFreightQuote)) && !o.freightAmount;
      if (isUnquotedRfq) {
        const lotKey = `${o.listingId || ''}_${o.commodity || ''}_${o.variety || ''}_${o.buyerId || o.buyerName || ''}`;
        if (seenRfqLots.has(lotKey)) {
          continue;
        }
        seenRfqLots.add(lotKey);
      }
      deduped.push(o);
    }

    return deduped;
  } catch (err) {
    console.error('Error in getFarmerOrders:', err);
    return [];
  }
}

/**
 * Create a new order in Supabase & local cache
 */
export async function createOrder(orderData) {
  try {
    const generateId = () => {
      try {
        return crypto.randomUUID();
      } catch {
        return `ord_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      }
    };

    const generateOrderNum = () => {
      const num = Math.floor(1000 + Math.random() * 9000);
      return `#AGM-${num}`;
    };

    // Anti-Self-Trading Guard: Prevent producers/sellers from purchasing their own produce
    const buyerIdStr = String(orderData.buyerId || '').trim();
    const farmerIdStr = String(orderData.farmerId || '').trim();
    if (buyerIdStr && farmerIdStr && buyerIdStr === farmerIdStr) {
      throw new Error('You cannot buy your own produce. Self-trading is not permitted on AgrowLink.');
    }

    let orderId = orderData.id || generateId();
    let orderNumber = orderData.orderNumber || generateOrderNum();
    const isTradeCredit = orderData.paymentMode === 'trade_credit';
    const isFreightRfq = Boolean(
      orderData.awaitingFreightQuote ||
      orderData.status === 'awaiting_freight_quote' ||
      orderData.escrowStatus === 'awaiting_freight_quote'
    );
    const rfqExpiresAt =
      orderData.rfqExpiresAt ||
      (isFreightRfq ? new Date(Date.now() + 30 * 60 * 1000).toISOString() : null);

    // Cancel any prior unquoted RFQs for this listing & buyer to prevent duplicate entries
    if (isFreightRfq && orderData.listingId) {
      try {
        const priorOrders = await getOrders();
        const staleRfqs = priorOrders.filter((o) => {
          const sameListing = String(o.listingId || o.listing_id || '') === String(orderData.listingId);
          const isPending = o.status === 'awaiting_freight_quote' || Boolean(o.awaitingFreightQuote);
          const isUnquoted = !o.freightAmount;
          return sameListing && isPending && isUnquoted && o.id !== orderId && o.orderNumber !== orderNumber;
        });
        for (const stale of staleRfqs) {
          updateOrderStatus(stale.id || stale.orderNumber, 'cancelled').catch(() => {});
        }
      } catch {}
    }

    // Pre-flight MOQ check if listing MOQ was passed by caller
    if (orderData.minOrderQuantity && Number(orderData.minOrderQuantity) > 0) {
      const listingUnit = orderData.listingUnit || orderData.unit || 'kg';
      const buyerUnit = orderData.unit || listingUnit;
      const reqInListingUnit =
        orderData.quantityInListingUnit !== undefined && Number(orderData.quantityInListingUnit) > 0
          ? Number(orderData.quantityInListingUnit)
          : convertVolume(orderData.quantity, buyerUnit, listingUnit);
      const availInListingUnit =
        orderData.availableQuantity !== undefined && Number(orderData.availableQuantity) > 0
          ? Number(orderData.availableQuantity)
          : Infinity;
      const effectiveMoq = Math.min(Number(orderData.minOrderQuantity), availInListingUnit);

      if (reqInListingUnit + 1e-6 < effectiveMoq) {
        throw new Error(
          `Minimum Order Quantity (MOQ) for this lot is ${effectiveMoq} ${listingUnit}. Please increase your order quantity.`
        );
      }
    }

    const deliveryLocation = orderData.deliveryLocation || {
      state: orderData.buyerState || orderData.deliveryState || orderData.state || '',
      district: orderData.buyerDistrict || orderData.deliveryDistrict || orderData.district || '',
      address: orderData.buyerAddress || orderData.deliveryAddress || '',
      pincode: orderData.buyerPincode || orderData.deliveryPincode || '',
      companyName: orderData.buyerCompany || '',
      phone: orderData.buyerPhone || '',
    };

    const localItem = {
      id: orderId,
      orderNumber: orderNumber,
      listingId: orderData.listingId || null,
      auctionId: orderData.auctionId || null,
      buyerId: orderData.buyerId || null,
      buyerName: orderData.buyerName || 'Buyer',
      buyerPhone: orderData.buyerPhone || '',
      buyerEmail: orderData.buyerEmail || '',
      buyerCompany: orderData.buyerCompany || '',
      buyerAddress: orderData.buyerAddress || deliveryLocation.address || '',
      buyerDistrict: orderData.buyerDistrict || deliveryLocation.district || '',
      buyerState: orderData.buyerState || deliveryLocation.state || '',
      buyerPincode: orderData.buyerPincode || deliveryLocation.pincode || '',
      deliveryLocation: deliveryLocation,
      farmerId: orderData.farmerId || null,
      farmerName: orderData.farmerName || 'Verified Producer',
      commodity: orderData.commodity || 'Produce',
      variety: orderData.variety || 'Standard',
      grade: orderData.grade || 'A',
      quantity: Number(orderData.quantity),
      unit: orderData.unit || 'kg',
      quantityInListingUnit: orderData.quantityInListingUnit !== undefined ? Number(orderData.quantityInListingUnit) : undefined,
      listingUnit: orderData.listingUnit || undefined,
      totalKg: orderData.totalKg !== undefined ? Number(orderData.totalKg) : undefined,
      totalMT: orderData.totalMT !== undefined ? Number(orderData.totalMT) : undefined,
      totalQuintals: orderData.totalQuintals !== undefined ? Number(orderData.totalQuintals) : undefined,
      pricePerUnit: Number(orderData.pricePerUnit),
      totalAmount: Number(orderData.totalAmount),
      freightAmount: Number(orderData.freightAmount || 0),
      freightFeeAmount: Number(orderData.freightFeeAmount || 0),
      grandTotalAmount: Number(orderData.grandTotalAmount || orderData.totalAmount || 0),
      rfqExpiresAt: rfqExpiresAt,
      state: orderData.state || '',
      district: orderData.district || '',
      escrowStatus: isFreightRfq
        ? 'awaiting_freight_quote'
        : isTradeCredit
        ? 'financing_pending'
        : orderData.escrowStatus || (orderData.paymentMode === 'escrow_van' ? 'pending' : 'funded'),
      status: isFreightRfq
        ? 'awaiting_freight_quote'
        : orderData.status || (orderData.paymentMode === 'escrow_van' ? 'pending' : 'order_placed'),
      paymentMode: orderData.paymentMode || (isTradeCredit ? 'trade_credit' : 'direct'),
      paymentMethod: orderData.paymentMethod || (orderData.paymentMode === 'escrow_van' ? 'escrow_van' : 'razorpay_route'),
      bankUtr: orderData.bankUtr || orderData.razorpay_payment_id || null,
      financingAmount: orderData.financingAmount,
      buyerMarginDeposit: orderData.buyerMarginDeposit,
      financingRequestId: orderData.financingRequestId,
      financingRequestNumber: orderData.financingRequestNumber,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // 1. Try atomic PostgreSQL purchase RPC (Eliminates inventory race condition & oversell)
    // Note: Deduct in the listing's native inventory unit (e.g. 50 Quintals => 5 MT deducted from 30 MT lot)
    if (orderData.listingId) {
      try {
        let deductQty = Number(orderData.quantityInListingUnit);
        if (isNaN(deductQty) || deductQty <= 0) {
          if (orderData.listingUnit && orderData.unit) {
            deductQty = convertVolume(orderData.quantity, orderData.unit, orderData.listingUnit);
          } else {
            deductQty = Number(orderData.quantity);
          }
        }

        let { data: rpcData, error: rpcErr } = await supabase.rpc('create_direct_order_atomic', {
          p_listing_id: orderData.listingId,
          p_buyer_id: orderData.buyerId || '',
          p_buyer_name: orderData.buyerName || 'Wholesale Buyer',
          p_quantity: deductQty,
          p_delivery_location: deliveryLocation,
          p_is_trade_credit: Boolean(isTradeCredit),
          p_awaiting_freight_quote: Boolean(isFreightRfq),
          p_buyer_unit: orderData.unit || orderData.listingUnit || 'kg',
        });

        // Backward compatibility: If Supabase function was deployed with 7 parameters (without p_awaiting_freight_quote)
        if (rpcErr && (rpcErr.message?.includes('function') || rpcErr.message?.includes('parameter') || rpcErr.code === 'PGRST202')) {
          const retry7 = await supabase.rpc('create_direct_order_atomic', {
            p_listing_id: orderData.listingId,
            p_buyer_id: orderData.buyerId || '',
            p_buyer_name: orderData.buyerName || 'Wholesale Buyer',
            p_quantity: deductQty,
            p_delivery_location: deliveryLocation,
            p_is_trade_credit: Boolean(isTradeCredit),
            p_buyer_unit: orderData.unit || orderData.listingUnit || 'kg',
          });
          if (!retry7.error && retry7.data?.success) {
            rpcData = retry7.data;
            rpcErr = null;
          }
        }

        if (!rpcErr && rpcData?.success) {
          orderNumber = rpcData.order_number;
          orderId = rpcData.order_id;
          localItem.id = orderId;
          localItem.orderNumber = orderNumber;
          localItem.totalAmount = Number(rpcData.total_amount || localItem.totalAmount);
          localItem.escrowStatus = rpcData.escrow_status || localItem.escrowStatus;
          localItem.status = rpcData.status || localItem.status;
          localItem.rfqExpiresAt = rpcData.rfq_expires_at || localItem.rfqExpiresAt;
          localItem.deliveryId = rpcData.delivery_id || null;
          localItem.atomicDeducted = true;
          saveLocalOrder(localItem);

          if (isFreightRfq) {
            // Broadcast 30-Minute RFQ to verified transporters
            try {
              const { data: transporters } = await supabase
                .from('profiles')
                .select('id')
                .eq('role', 'transporter');
              if (Array.isArray(transporters) && transporters.length > 0) {
                for (const t of transporters) {
                  if (!t?.id) continue;
                  await sendNotification({
                    recipientId: t.id,
                    recipientRole: 'transporter',
                    title: `New 30-Min Freight RFQ: ${localItem.commodity}`,
                    message: `Quote requested for ${localItem.quantity} ${localItem.unit} from ${localItem.district || 'Origin'}, ${localItem.state || ''} to ${deliveryLocation?.district || 'Destination'}, ${deliveryLocation?.state || ''}. Lowest bid wins!`,
                    type: 'delivery',
                    link: '/transporter-dashboard',
                  });
                }
              }
            } catch {}
          } else {
            // Register in Live Escrow API Engine only when payment is already funded
            try {
              await processLiveEscrowDeposit({
                orderNumber: orderNumber,
                commodity: `${localItem.commodity} (${localItem.variety || 'Standard'}, ${localItem.grade || 'A'})`,
                tradeAmount: localItem.totalAmount,
                buyerName: localItem.buyerName,
                farmerName: localItem.farmerName,
                paymentMode: isTradeCredit ? 'NBFC Institutional Trade Credit' : 'Buyer Instant Virtual Nodal UPI',
              });
            } catch {}
          }

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: localItem }));
            window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: localItem }));
            window.dispatchEvent(new CustomEvent('agrolnk_deliveries_updated', { detail: localItem }));
            window.dispatchEvent(new Event('storage'));
          }

          return localItem;
        }

        if (rpcErr) {
          const msg = rpcErr.message || '';
          // Business rejections must fail immediately - do NOT fall back to creating an unbacked order
          if (
            msg.includes('sold out') ||
            msg.includes('exceeds available inventory') ||
            msg.includes('Minimum Order Quantity') ||
            msg.includes('not found') ||
            msg.includes('cannot buy your own produce') ||
            msg.includes('Self-trading')
          ) {
            throw new Error(msg);
          }
        }
      } catch (rpcCatch) {
        if (
          rpcCatch.message &&
          (rpcCatch.message.includes('sold out') ||
            rpcCatch.message.includes('exceeds available inventory') ||
            rpcCatch.message.includes('Minimum Order Quantity') ||
            rpcCatch.message.includes('not found') ||
            rpcCatch.message.includes('cannot buy your own produce') ||
            rpcCatch.message.includes('Self-trading'))
        ) {
          throw rpcCatch;
        }
      }
    }

    // 2. Client-side Fallback with Strict Concurrency & Inventory Lock
    let verifiedPricePerUnit = Number(orderData.pricePerUnit);
    let verifiedTotalAmount = Number(orderData.totalAmount);

    if (orderData.listingId && Number(orderData.quantity) > 0) {
      // Step A: Verify stock availability, MOQ & authoritative price in live Supabase listing
      const { data: currentListing, error: checkErr } = await supabase
        .from('listings')
        .select('id, quantity, min_order_quantity, status, price, farmer_id, unit, description, state, district, farmer_name')
        .eq('id', orderData.listingId)
        .maybeSingle();

      if (!checkErr && currentListing) {
        if (orderData.buyerId && currentListing.farmer_id && String(orderData.buyerId) === String(currentListing.farmer_id)) {
          throw new Error('You cannot buy your own produce. Self-trading is not permitted on AgrowLink.');
        }

        // Enforce accurate cross-unit conversion against live listing's native unit
        const listingUnit = currentListing.unit || orderData.listingUnit || orderData.unit || 'kg';
        const buyerUnit = orderData.unit || listingUnit;
        const actualDeductQty = convertVolume(orderData.quantity, buyerUnit, listingUnit);

        if (currentListing.status === 'sold' || Number(currentListing.quantity) <= 0) {
          throw new Error('This lot is already sold out. Order cannot be placed.');
        }
        if (actualDeductQty > Number(currentListing.quantity)) {
          throw new Error(
            `Requested quantity (${orderData.quantity} ${buyerUnit} = ${actualDeductQty} ${listingUnit}) exceeds available inventory (${currentListing.quantity} ${listingUnit}).`
          );
        }

        // Enforce Minimum Order Quantity (MOQ) from authoritative DB column or description fallback tag
        let liveMoq = Math.max(
          Number(currentListing.min_order_quantity || 0),
          Number(orderData.minOrderQuantity || 0)
        );
        if (currentListing.description) {
          const moqMatch = String(currentListing.description).match(/<!--agrolnk:minOrderQty:([0-9.]+)-->/);
          if (moqMatch && Number(moqMatch[1]) > 0) {
            liveMoq = Math.max(liveMoq, Number(moqMatch[1]));
          }
        }
        if (liveMoq > 0) {
          const effectiveMoq = Math.min(liveMoq, Number(currentListing.quantity));
          if (actualDeductQty + 1e-6 < effectiveMoq) {
            throw new Error(
              `Minimum Order Quantity (MOQ) for this lot is ${effectiveMoq} ${listingUnit}.`
            );
          }
        }

        // Authoritative Server-Side Pricing Guard: Override any client-tampered price
        if (currentListing.price !== undefined && currentListing.price !== null && Number(currentListing.price) > 0) {
          verifiedPricePerUnit = Number(currentListing.price);
          verifiedTotalAmount = Math.round(actualDeductQty * verifiedPricePerUnit * 100) / 100;
          localItem.pricePerUnit = verifiedPricePerUnit;
          localItem.totalAmount = verifiedTotalAmount;
          localItem.grandTotalAmount = Number(orderData.grandTotalAmount || verifiedTotalAmount);
        }

        // Step B: Atomically decrement stock with conditional .gte guard to eliminate overselling
        const newQty = Math.round((Number(currentListing.quantity) - actualDeductQty) * 10000) / 10000;
        const newStatus = newQty <= 0 ? 'sold' : 'active';

        const { data: updatedListing, error: deductErr } = await supabase
          .from('listings')
          .update({
            quantity: Math.max(0, newQty),
            status: newStatus,
            updated_at: new Date().toISOString(),
          })
          .eq('id', orderData.listingId)
          .gte('quantity', actualDeductQty)
          .select();

        if (deductErr || !updatedListing || updatedListing.length === 0) {
          // Detect if this failure is caused by Supabase RLS policies (e.g. buyer is forbidden from updating another user's listing row)
          const isRlsRestriction =
            deductErr?.code === '42501' ||
            deductErr?.message?.toLowerCase().includes('policy') ||
            deductErr?.message?.toLowerCase().includes('permission') ||
            (!deductErr && Number(currentListing.quantity) >= actualDeductQty);

          if (isRlsRestriction) {
            console.warn(
              'Supabase RLS prevented direct client-side listing quantity deduction. Proceeding with order placement and local listing synchronization.'
            );
            deductListingQuantity(orderData.listingId, actualDeductQty);
            localItem.atomicDeducted = true;
          } else {
            throw new Error(
              'Inventory was just purchased by another buyer or is no longer available. Order aborted to prevent overselling.'
            );
          }
        } else {
          localItem.atomicDeducted = true;
          deductListingQuantity(orderData.listingId, actualDeductQty);
        }
      }
    }

    const isUuid = (str) =>
      typeof str === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

    const dbOrderId = isUuid(orderId) ? orderId : generateStandardUuid();
    localItem.id = dbOrderId;
    const dbRow = {
      id: dbOrderId,
      order_number: orderNumber,
      listing_id: isUuid(orderData.listingId) ? orderData.listingId : null,
      auction_id: isUuid(orderData.auctionId) ? orderData.auctionId : null,
      buyer_id: isUuid(orderData.buyerId) ? orderData.buyerId : null,
      buyer_name: orderData.buyerName || 'Buyer',
      buyer_phone: orderData.buyerPhone || '',
      buyer_email: orderData.buyerEmail || '',
      buyer_company: orderData.buyerCompany || '',
      buyer_address: orderData.buyerAddress || deliveryLocation.address || '',
      buyer_district: orderData.buyerDistrict || deliveryLocation.district || '',
      buyer_state: orderData.buyerState || deliveryLocation.state || '',
      buyer_pincode: orderData.buyerPincode || deliveryLocation.pincode || '',
      delivery_location: deliveryLocation,
      farmer_id: isUuid(orderData.farmerId) ? orderData.farmerId : null,
      farmer_name: orderData.farmerName || 'Verified Producer',
      commodity: orderData.commodity || 'Produce',
      variety: orderData.variety || 'Standard',
      grade: orderData.grade || 'A',
      quantity: Number(orderData.quantity),
      unit: orderData.unit || 'kg',
      price_per_unit: verifiedPricePerUnit,
      total_amount: verifiedTotalAmount,
      state: orderData.state || '',
      district: orderData.district || '',
      payment_id: orderData.razorpay_payment_id || orderData.paymentId || orderData.bankUtr || null,
      payment_mode: orderData.paymentMode || (isTradeCredit ? 'trade_credit' : 'direct'),
      escrow_status: isFreightRfq
        ? 'awaiting_freight_quote'
        : isTradeCredit
        ? 'pending'
        : orderData.paymentMode === 'escrow_van'
        ? 'pending'
        : orderData.razorpay_payment_id || orderData.paymentId
        ? 'funded'
        : 'pending',
      status: isFreightRfq
        ? 'awaiting_freight_quote'
        : orderData.status || (orderData.paymentMode === 'escrow_van' ? 'pending' : 'order_placed'),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    try {
      let { data, error } = await supabase
        .from('orders')
        .insert([dbRow])
        .select()
        .single();

      // Fallback if DB check constraint hasn't been migrated with awaiting_freight_quote yet
      if (error && isFreightRfq) {
        const fallbackRow = {
          ...dbRow,
          escrow_status: 'pending',
          status: 'pending',
        };
        const retry = await supabase.from('orders').insert([fallbackRow]).select().single();
        data = retry.data;
        error = retry.error;
      }

      if (!error && data) {
        const mapped = mapOrderFromDb(data);
        saveLocalOrder({
          ...localItem,
          ...mapped,
          status: isFreightRfq ? 'awaiting_freight_quote' : mapped.status,
          escrowStatus: isFreightRfq ? 'awaiting_freight_quote' : mapped.escrowStatus,
          rfqExpiresAt: rfqExpiresAt || mapped.rfqExpiresAt,
          atomicDeducted: true,
        });
      } else {
        saveLocalOrder(localItem);
      }
    } catch (dbErr) {
      console.warn('Supabase order creation note:', dbErr);
      saveLocalOrder(localItem);
    }

    if (isFreightRfq) {
      // Automatically create 30-Minute Competitive Freight RFQ in public.deliveries
      try {
        let warehouseId = orderData.originWarehouseId || null;
        let receiptNum = orderData.originReceiptNumber || null;
        if (!warehouseId && orderData.listingId) {
          const { data: srcListing } = await supabase
            .from('listings')
            .select('origin_warehouse_id, origin_receipt_number')
            .eq('id', orderData.listingId)
            .maybeSingle();
          if (srcListing?.origin_warehouse_id) {
            warehouseId = srcListing.origin_warehouse_id;
            receiptNum = receiptNum || srcListing.origin_receipt_number || null;
          } else {
            const { data: srcAuction } = await supabase
              .from('auctions')
              .select('id, description')
              .eq('id', orderData.listingId)
              .maybeSingle();
            if (srcAuction) {
              const parsed = parseAuctionWarehouseOrigin(srcAuction);
              if (parsed.originWarehouseId) {
                warehouseId = parsed.originWarehouseId;
                receiptNum = receiptNum || parsed.originReceiptNumber || null;
              }
            }
          }
        }
        const whPickup = warehouseId
          ? await resolveWarehousePickupLocation(warehouseId, receiptNum)
          : null;

        const createdDel = await createDelivery({
          orderId: dbOrderId,
          orderNumber: orderNumber,
          listingId: orderData.listingId,
          farmerId: orderData.farmerId,
          farmerName: orderData.farmerName || 'Verified Producer',
          farmerPhone: orderData.farmerPhone || '',
          buyerId: orderData.buyerId,
          buyerName: orderData.buyerName || 'Buyer',
          buyerPhone: orderData.buyerPhone || deliveryLocation.phone || '',
          commodity: localItem.commodity,
          variety: localItem.variety,
          grade: localItem.grade,
          quantity: localItem.quantity,
          unit: localItem.unit,
          totalAmount: localItem.totalAmount,
          pickupLocation: whPickup
            ? {
                state: whPickup.state || localItem.state || '',
                district: whPickup.district || localItem.district || '',
                address: whPickup.address,
                landmark: whPickup.landmark,
                contactName: whPickup.contactName,
                phone: whPickup.phone || orderData.farmerPhone || '',
                warehouseId: whPickup.warehouseId,
                warehouseName: whPickup.warehouseName,
                originReceiptNumber: receiptNum || null,
              }
            : {
                state: localItem.state || '',
                district: localItem.district || '',
                address:
                  orderData.pickupAddress ||
                  [orderData.village || localItem.village, localItem.district, localItem.state].filter(Boolean).join(', ') ||
                  `${localItem.district || ''}, ${localItem.state || ''}`,
                landmark: orderData.landmark || localItem.landmark || '',
                contactName: localItem.farmerName || 'Verified Producer',
                phone: orderData.farmerPhone || '',
              },
          deliveryLocation: deliveryLocation,
          status: 'transport_requested',
          rfqExpiresAt: rfqExpiresAt,
          freightPayerRole: 'buyer',
        });
        if (createdDel?.id) {
          localItem.deliveryId = createdDel.id;
          saveLocalOrder(localItem);
        }
      } catch (delErr) {
        console.warn('Auto freight RFQ creation notice:', delErr);
      }
    } else {
      // Register deposit in Live Escrow API Engine only when order payment is already funded
      try {
        await processLiveEscrowDeposit({
          orderNumber: orderNumber,
          commodity: `${localItem.commodity} (${localItem.variety || 'Standard'}, ${localItem.grade || 'A'})`,
          tradeAmount: localItem.totalAmount,
          buyerName: localItem.buyerName,
          farmerName: localItem.farmerName,
          paymentMode: isTradeCredit ? 'NBFC Institutional Trade Credit' : 'Buyer Instant Virtual Nodal UPI',
        });
      } catch (escrowErr) {
        console.warn('Live escrow deposit record notice:', escrowErr);
      }

      // Dispatch targeted notification to Producer when payment is funded immediately
      try {
        sendNotification({
          recipientId: localItem.farmerId,
          recipientRole: 'farmer',
          title: `New Purchase Order ${localItem.orderNumber}`,
          message: `Order for ${localItem.quantity} ${localItem.unit} of ${localItem.commodity} received from ${localItem.buyerName}. Total ₹${localItem.totalAmount.toLocaleString('en-IN')} escrow funded.`,
          type: 'order',
          link: '/farmer-orders',
        });
      } catch (notifErr) {
        console.warn('Order notification notice:', notifErr);
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: localItem }));
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: localItem }));
      window.dispatchEvent(new Event('storage'));
    }

    return localItem;
  } catch (err) {
    console.error('Error creating order:', err);
    throw err;
  }
}

/**
 * Complete Buyer's Combined Crop + Freight Escrow Checkout after Transporter Quote is Ready.
 * Atomically locks Crop Escrow + Freight Escrow, assigns Winning Transporter, and notifies both Farmer & Transporter.
 */
export async function completeBuyerOrderWithFreightPayment(orderId, paymentData = {}) {
  try {
    const allOrders = await getOrders();
    const existingOrder = allOrders.find(
      (o) => o.id === orderId || o.orderNumber === orderId
    );

    const resolvedOrderId = existingOrder?.id || orderId;
    const liveDelivery = await getDeliveryForOrder(existingOrder?.orderNumber || resolvedOrderId);
    const resolvedDeliveryId = liveDelivery?.id || paymentData.deliveryId || existingOrder?.deliveryId || null;

    // Anti-Tampering Guard: Always use authoritative freight quote from live delivery/order in Supabase, never client-manipulated values
    const serverFreightAmount = Number(
      liveDelivery?.lowestQuote?.freightAmount ||
      liveDelivery?.freightAmount ||
      existingOrder?.freightAmount ||
      0
    );

    if (!(serverFreightAmount > 0)) {
      throw new Error(
        'Cannot complete combined escrow checkout before a verified transporter freight quote (> ₹0) is recorded.'
      );
    }

    const paymentId =
      paymentData.paymentId ||
      paymentData.razorpay_payment_id ||
      paymentData.bankUtr ||
      `ESC-COMBINED-${Date.now()}`;
    const rawPaymentMode = paymentData.paymentMode || existingOrder?.paymentMode || 'direct_razorpay';
    const normalizedRpcPaymentMode =
      rawPaymentMode === 'trade_credit'
        ? 'trade_credit'
        : rawPaymentMode === 'escrow_van' || String(rawPaymentMode).includes('VAN')
        ? 'escrow_van'
        : 'direct_razorpay';

    if (normalizedRpcPaymentMode === 'direct_razorpay' && !paymentData?.verified) {
      throw new Error('Server payment gateway verification is required before locking escrow.');
    }

    // 1. Authoritative Server-Side Atomic RPC (Never allows client-side funding bypass)
    if (!resolvedOrderId) {
      throw new Error('Order identifier is required to lock combined escrow.');
    }

    const { data: rpcRes, error: rpcErr } = await supabase.rpc(
      'lock_buyer_order_and_freight_escrow_atomic',
      {
        p_order_id: resolvedOrderId,
        p_payment_mode: normalizedRpcPaymentMode,
        p_payment_id: paymentId,
        p_bank_utr: paymentData.bankUtr || paymentId,
        p_auto_verified: false,
      }
    );

    if (rpcErr || !rpcRes?.success) {
      throw new Error(
        rpcErr?.message ||
          'Combined escrow lock rejected by server security policy. Payment verification required.'
      );
    }

    const finalFreightAmt = Number(rpcRes.freight_amount ?? serverFreightAmount);
    const freightFin = calculateFreightFinancials(finalFreightAmt);
    const updatedLocal = {
      ...(existingOrder || {}),
      id: resolvedOrderId,
      deliveryId: rpcRes.delivery_id || resolvedDeliveryId,
      status: rpcRes.status || 'pending',
      escrowStatus: rpcRes.escrow_status || 'pending',
      paymentMode: rawPaymentMode,
      bankUtr: paymentData.bankUtr || paymentId,
      freightAmount: finalFreightAmt,
      freightFeeAmount: freightFin.consignorFee,
      grandTotalAmount: Number(
        rpcRes.grand_total_amount ?? existingOrder?.totalAmount ?? 0
      ),
      updatedAt: new Date().toISOString(),
    };
    saveLocalOrder(updatedLocal);

    if (updatedLocal.escrowStatus === 'funded') {
      try {
        await processLiveEscrowDeposit({
          orderNumber: updatedLocal.orderNumber,
          commodity: `${updatedLocal.commodity || 'Produce'} (+ ₹${updatedLocal.freightAmount.toLocaleString('en-IN')} Freight)`,
          tradeAmount: updatedLocal.totalAmount,
          buyerName: updatedLocal.buyerName,
          farmerName: updatedLocal.farmerName,
          paymentMode: 'Combined Crop + Freight Escrow Nodal Deposit',
        });
      } catch {}
    }

    broadcastDataChange('orders', 'update');
    broadcastDataChange('deliveries', 'update');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: updatedLocal }));
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: updatedLocal }));
      window.dispatchEvent(new CustomEvent('agrolnk_deliveries_updated', { detail: updatedLocal }));
      window.dispatchEvent(new Event('storage'));
    }

    return updatedLocal;
  } catch (err) {
    console.error('Error in completeBuyerOrderWithFreightPayment:', err);
    throw err;
  }
}

/**
 * Ensure an order exists and is fully funded when trade credit margin is paid
 */
export async function ensureOrderForFinancing(request, paymentData) {
  if (!request) return null;
  const generateId = () => {
    try {
      return crypto.randomUUID();
    } catch {
      return `ord_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }
  };

  const orderNum = request.orderNumber || `#AGM-${Math.floor(1000 + Math.random() * 9000)}`;
  const orderId = request.orderId || generateId();

  const allOrders = await getOrders();
  const existing = allOrders.find(
    (o) =>
      (request.orderNumber && o.orderNumber === request.orderNumber) ||
      (request.orderId && (o.id === request.orderId || o.orderNumber === request.orderId)) ||
      (request.id && o.id === request.id)
  );

  const updatedPayload = {
    ...(existing || {}),
    id: existing?.id || orderId,
    orderNumber: existing?.orderNumber || orderNum,
    listingId: request.listingId || existing?.listingId || null,
    buyerId: request.applicantId || existing?.buyerId || 'buyer',
    buyerName: request.applicantName || existing?.buyerName || 'Buyer',
    farmerId: request.farmerId || existing?.farmerId || '',
    farmerName: request.farmerName || existing?.farmerName || 'Verified Producer',
    commodity: request.commodity || existing?.commodity || 'Produce',
    variety: request.variety || existing?.variety || 'Standard',
    grade: request.grade || existing?.grade || 'A',
    quantity: Number(request.quantity || existing?.quantity || 1),
    unit: request.unit || existing?.unit || 'kg',
    pricePerUnit: Number(
      existing?.pricePerUnit ||
      (request.transactionValue && request.quantity ? request.transactionValue / request.quantity : 0)
    ),
    totalAmount: Number(request.transactionValue || existing?.totalAmount || request.requestedAmount || 0),
    state: request.state || existing?.state || '',
    district: request.district || existing?.district || '',
    escrowStatus: 'funded',
    status: existing?.status && existing.status !== 'pending' ? existing.status : 'order_placed',
    paymentMode: 'trade_credit',
    financingRequestId: request.id,
    financingRequestNumber: request.requestNumber,
    paymentId: paymentData?.razorpay_payment_id || existing?.paymentId || null,
    updatedAt: new Date().toISOString(),
  };

  saveLocalOrder(updatedPayload);

  // Sync to Supabase
  try {
    const dbOrderId = isUuid(updatedPayload.id) ? updatedPayload.id : generateStandardUuid();
    const dbRow = {
      id: dbOrderId,
      order_number: updatedPayload.orderNumber,
      listing_id: isUuid(updatedPayload.listingId) ? updatedPayload.listingId : null,
      buyer_id: isUuid(updatedPayload.buyerId) ? updatedPayload.buyerId : null,
      buyer_name: updatedPayload.buyerName,
      farmer_id: isUuid(updatedPayload.farmerId) ? updatedPayload.farmerId : null,
      farmer_name: updatedPayload.farmerName,
      commodity: updatedPayload.commodity,
      variety: updatedPayload.variety,
      grade: updatedPayload.grade,
      quantity: updatedPayload.quantity,
      unit: updatedPayload.unit,
      price_per_unit: updatedPayload.pricePerUnit,
      total_amount: updatedPayload.totalAmount,
      state: updatedPayload.state,
      district: updatedPayload.district,
      escrow_status: 'funded',
      status: updatedPayload.status,
      updated_at: new Date().toISOString(),
    };

    if (existing && isUuid(existing.id)) {
      await supabase.from('orders').update(dbRow).eq('id', existing.id);
    } else {
      dbRow.created_at = new Date().toISOString();
      await supabase.from('orders').upsert([dbRow], { onConflict: 'order_number' });
    }
  } catch (err) {
    console.warn('Supabase order sync note on financing margin:', err);
  }

  // Register in Live Escrow API
  try {
    await processLiveEscrowDeposit({
      orderNumber: updatedPayload.orderNumber,
      commodity: `${updatedPayload.commodity} (${updatedPayload.variety}, ${updatedPayload.grade})`,
      tradeAmount: updatedPayload.totalAmount,
      buyerName: updatedPayload.buyerName,
      farmerName: updatedPayload.farmerName,
      paymentMode: 'NBFC Institutional Trade Credit (Margin Paid)',
    });
  } catch (escrowErr) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: updatedPayload }));
    window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: updatedPayload }));
    window.dispatchEvent(new Event('storage'));
  }

  return updatedPayload;
}

/**
 * Confirm physical produce receipt by buyer (Moves order to 'delivered' awaiting Admin Call Verification & Escrow Release)
 */
export async function confirmOrderReceipt(orderId) {
  try {
    const { error: rpcErr } = await supabase.rpc('confirm_buyer_order_receipt_atomic', {
      p_order_id: String(orderId),
    });

    if (rpcErr) {
      if (rpcErr.code === 'PGRST202' || String(rpcErr.message || '').includes('confirm_buyer_order_receipt_atomic')) {
        const updatePayload = {
          status: 'delivered',
          admin_verification_status: 'pending',
          buyer_confirmed_arrival: true,
          buyer_arrival_verified: true,
          buyer_verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        const { error } = await supabase
          .from('orders')
          .update(updatePayload)
          .or(`id.eq.${orderId},order_number.eq.${orderId}`);

        if (error) {
          throw new Error(error.message || 'Server rejected order receipt confirmation.');
        }

        await supabase
          .from('deliveries')
          .update({
            status: 'delivered',
            updated_at: new Date().toISOString(),
          })
          .or(`order_id.eq.${orderId},order_number.eq.${orderId}`);
      } else {
        throw new Error(rpcErr.message || 'Server rejected order arrival confirmation.');
      }
    }

    const freshOrder = await getOrderById(orderId);
    const resolved = freshOrder || {
      id: orderId,
      orderNumber: orderId,
      status: 'delivered',
      adminVerificationStatus: 'pending',
      buyerConfirmedArrival: true,
      buyerArrivalVerified: true,
    };

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: resolved }));
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: resolved }));
      window.dispatchEvent(new Event('storage'));
    }

    try {
      if (resolved.farmerId) {
        sendNotification({
          recipientId: resolved.farmerId,
          recipientRole: 'farmer',
          title: `Produce Arrival Confirmed: ${resolved.orderNumber}`,
          message: `Buyer ${resolved.buyerName || 'Buyer'} has inspected and confirmed produce arrival. Escrow release is being finalized.`,
          type: 'order',
          link: '/farmer-orders',
        });
      }
    } catch (_notifErr) {}

    return resolved;
  } catch (err) {
    console.error('Error confirming order receipt:', err);
    throw err;
  }
}

/**
 * Update order status
 */
/**
 * Update order status with automatic inventory restoration on cancellation
 */
export async function updateOrderStatus(orderId, newStatus) {
  try {
    const isUuid = (str) =>
      typeof str === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
    const matchCol = isUuid(orderId) ? 'id' : 'order_number';

    // 1. Fetch current order state before updating
    const { data: existingOrder } = await supabase
      .from('orders')
      .select('*')
      .eq(matchCol, orderId)
      .maybeSingle();

    const previousStatus = existingOrder?.status;
    const updatePayload = {
      status: newStatus,
      updated_at: new Date().toISOString(),
    };

    const { error: rpcErr } = await supabase.rpc('update_order_status_atomic', {
      p_order_id: String(orderId),
      p_new_status: newStatus,
    });

    let data = null;
    if (rpcErr) {
      if (rpcErr.code === 'PGRST202' || String(rpcErr.message || '').includes('update_order_status_atomic')) {
        if (newStatus === 'completed') {
          updatePayload.escrow_status = 'released';
        } else if (newStatus === 'cancelled') {
          if (existingOrder?.escrow_status && ['funded', 'escrow_secured', 'escrow_locked', 'locked', 'held'].includes(existingOrder.escrow_status)) {
            updatePayload.escrow_status = 'refunded';
          }
        }

        const { data: updatedRow, error } = await supabase
          .from('orders')
          .update(updatePayload)
          .eq(matchCol, orderId)
          .select()
          .maybeSingle();

        if (error) throw error;
        data = updatedRow;
      } else {
        throw new Error(rpcErr.message || 'Server rejected order status update.');
      }
    } else {
      const { data: freshRow } = await supabase
        .from('orders')
        .select('*')
        .eq(matchCol, orderId)
        .maybeSingle();
      data = freshRow;
    }

    // 2. Inventory Restoration: If order was cancelled before truck pickup/dispatch, return stock to listing
    if (
      newStatus === 'cancelled' &&
      previousStatus !== 'cancelled' &&
      existingOrder?.listing_id &&
      Number(existingOrder?.quantity) > 0 &&
      !['dispatched', 'in_transit', 'delivered', 'completed'].includes(previousStatus)
    ) {
      try {
        const { data: listingData } = await supabase
          .from('listings')
          .select('id, quantity, status, unit')
          .eq('id', existingOrder.listing_id)
          .maybeSingle();

        if (listingData) {
          const listingUnit = listingData.unit || existingOrder.unit || 'kg';
          const orderUnit = existingOrder.unit || listingUnit;
          const restoreQty = convertVolume(existingOrder.quantity, orderUnit, listingUnit);

          const restoredStock = Math.round((Number(listingData.quantity || 0) + restoreQty) * 10000) / 10000;
          await supabase
            .from('listings')
            .update({
              quantity: restoredStock,
              status: 'active',
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingOrder.listing_id);
        }
      } catch (restoreErr) {
        console.warn('Client-side inventory restoration notice:', restoreErr);
      }
    }

    const mapped = data
      ? mapOrderFromDb(data)
      : { id: orderId, orderNumber: orderId, status: newStatus, updatedAt: new Date().toISOString() };

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    }

    return mapped;
  } catch (err) {
    console.error('Error updating order status:', err);
    throw err;
  }
}

/**
 * Verify and Lock Escrow Deposit (Admin Bank Statement Verification)
 * Strictly unlocks produce dispatch only after real-world credit verification.
 */
export async function verifyAndLockEscrowDeposit(orderId, adminName = 'AgrowLink Admin') {
  try {
    // 1. Try atomic combined order + freight escrow lock RPC as Admin (auto-verified)
    let atomicLocked = false;
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc(
        'lock_buyer_order_and_freight_escrow_atomic',
        {
          p_order_id: orderId,
          p_payment_mode: 'escrow_van',
          p_auto_verified: true,
        }
      );
      if (!rpcErr && rpcRes?.success) {
        atomicLocked = true;
      }
    } catch (_rpcErr) {}

    // 2. Otherwise execute admin_verify_and_lock_escrow_atomic RPC
    if (!atomicLocked) {
      const { data: adminRpc, error: adminRpcErr } = await supabase.rpc(
        'admin_verify_and_lock_escrow_atomic',
        {
          p_order_id: String(orderId),
          p_admin_name: adminName,
        }
      );

      if (adminRpcErr || !adminRpc?.success) {
        throw new Error(adminRpcErr?.message || 'Server rejected escrow verification lock.');
      }
    }

    broadcastDataChange('orders', 'update');
    broadcastDataChange('deliveries', 'update');

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('agrolnk_orders_updated'));
      window.dispatchEvent(new Event('agrolnk_order_updated'));
      window.dispatchEvent(new Event('agrolnk_deliveries_updated'));
      window.dispatchEvent(new Event('agrolnk_escrow_updated'));
      window.dispatchEvent(new Event('storage'));
    }

    return true;
  } catch (err) {
    console.error('Failed to verify & lock escrow deposit:', err);
    throw err;
  }
}

/**
 * Deposit Escrow for an Order (e.g. following an auction win or pending direct order)
 * Moves escrow_status from 'pending' to 'funded' and status to 'order_placed',
 * then initializes delivery dispatch in public.deliveries.
 */
export async function depositOrderEscrow(orderId, paymentMetadata = {}) {
  try {
    const { data: order, error: fetchErr } = await supabase
      .from('orders')
      .select('*')
      .or(`id.eq.${orderId},order_number.eq.${orderId}`)
      .single();

    if (fetchErr || !order) {
      throw new Error('Order not found for deposit: ' + (fetchErr?.message || orderId));
    }

    const paymentId = paymentMetadata?.paymentId || paymentMetadata?.razorpay_payment_id;
    const bankUtr = paymentMetadata?.bankUtr || paymentId;
    if (!bankUtr || String(bankUtr).trim().length < 6) {
      throw new Error('A valid bank UTR or payment reference is required to submit escrow payment.');
    }

    const nowIso = new Date().toISOString();
    const resolvedPaymentMode =
      paymentMetadata?.paymentMode === 'escrow_van' || paymentMetadata?.bankUtr
        ? 'escrow_van'
        : paymentMetadata?.paymentMode || 'direct_razorpay';

    let updatedOrder = order;
    if (order.escrow_status !== 'funded' && order.escrow_status !== 'held') {
      const { error: rpcErr } = await supabase.rpc('submit_buyer_van_utr_atomic', {
        p_order_id: String(order.id),
        p_bank_utr: String(bankUtr).trim().toUpperCase(),
        p_payment_mode: resolvedPaymentMode,
      });

      if (rpcErr) {
        if (rpcErr.code === 'PGRST202' || String(rpcErr.message || '').includes('submit_buyer_van_utr_atomic')) {
          const { data: rpcUpdated, error: updateErr } = await supabase
            .from('orders')
            .update({
              escrow_status: 'pending_verification',
              status: 'payment_verification_pending',
              payment_id: paymentId || null,
              bank_utr: String(bankUtr).trim().toUpperCase(),
              payment_mode: resolvedPaymentMode,
              updated_at: nowIso,
            })
            .eq('id', order.id)
            .select()
            .single();

          if (updateErr) throw updateErr;
          updatedOrder = rpcUpdated;
        } else {
          throw new Error(rpcErr.message || 'Server rejected escrow deposit reference.');
        }
      } else {
        const { data: freshOrder } = await supabase
          .from('orders')
          .select('*')
          .eq('id', order.id)
          .maybeSingle();
        if (freshOrder) updatedOrder = freshOrder;
      }
    }

    // Trigger delivery request now that escrow is funded
    try {
      const { data: existingDel } = await supabase
        .from('deliveries')
        .select('id')
        .eq('order_id', order.id)
        .maybeSingle();

      if (!existingDel) {
        let whPickup = null;
        if (order.listing_id) {
          const { data: srcListing } = await supabase
            .from('listings')
            .select('origin_warehouse_id, origin_receipt_number')
            .eq('id', order.listing_id)
            .maybeSingle();
          if (srcListing?.origin_warehouse_id) {
            whPickup = await resolveWarehousePickupLocation(
              srcListing.origin_warehouse_id,
              srcListing.origin_receipt_number
            );
          } else {
            const { data: srcAuction } = await supabase
              .from('auctions')
              .select('id, description')
              .eq('id', order.listing_id)
              .maybeSingle();
            if (srcAuction) {
              const parsed = parseAuctionWarehouseOrigin(srcAuction);
              if (parsed.originWarehouseId) {
                whPickup = await resolveWarehousePickupLocation(
                  parsed.originWarehouseId,
                  parsed.originReceiptNumber
                );
              }
            }
          }
        }

        const deliveryId = `del_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const deliveryNum = `DEL-${Math.floor(1000 + Math.random() * 9000)}`;
        await supabase.from('deliveries').insert([
          {
            id: deliveryId,
            delivery_number: deliveryNum,
            order_id: order.id,
            order_number: order.order_number,
            farmer_id: order.farmer_id,
            farmer_name: order.farmer_name,
            buyer_id: order.buyer_id,
            buyer_name: order.buyer_name,
            commodity: order.commodity,
            grade: order.grade || 'A',
            variety: order.variety || 'Standard Lot',
            quantity: order.quantity,
            unit: order.unit,
            pickup_location: whPickup
              ? {
                  state: whPickup.state || order.state || 'Tamil Nadu',
                  district: whPickup.district || order.district || 'Certified Warehouse Hub',
                  address: whPickup.address,
                  landmark: whPickup.landmark,
                  contactName: whPickup.contactName,
                  phone: whPickup.phone || '',
                  warehouseId: whPickup.warehouseId,
                  warehouseName: whPickup.warehouseName,
                  originReceiptNumber: srcListing?.origin_receipt_number || null,
                }
              : {
                  state: order.state || 'Madhya Pradesh',
                  district: order.district || 'Indore',
                  address: `${order.district || 'Farmgate'} Aggregation Depot`,
                },
            delivery_location: {
              state: 'Tamil Nadu',
              district: 'Chennai',
              address: 'Buyer Central Receiving Hub',
            },
            distance_km: null,
            fare_amount: null,
            status: 'transport_requested',
            tracking_steps: [
              { step: 'Order Confirmed', completed: true, timestamp: nowIso },
              { step: 'Transporter Assigned', completed: false },
              { step: 'Pickup Completed', completed: false },
              { step: 'In Transit', completed: false },
              { step: 'Delivered', completed: false },
            ],
            created_at: nowIso,
            updated_at: nowIso,
          },
        ]);
      }
    } catch (delErr) {
      console.warn('Delivery dispatch notice after escrow deposit:', delErr);
    }

    // Register deposit in Live Escrow API Engine
    try {
      await processLiveEscrowDeposit({
        orderNumber: order.order_number,
        commodity: `${order.commodity} (${order.variety || 'Standard'}, ${order.grade || 'A'})`,
        tradeAmount: Number(order.total_amount),
        buyerName: order.buyer_name,
        farmerName: order.farmer_name,
        paymentMode: paymentMetadata.paymentMode || 'Razorpay Gateway (Instant Escrow Deposit)',
      });
    } catch (escrowErr) {
      console.warn('Live escrow deposit record notice:', escrowErr);
    }

    // Dispatch notifications
    try {
      sendNotification({
        recipientId: order.farmer_id,
        recipientRole: 'farmer',
        title: `Escrow Funded for Order ${order.order_number}`,
        message: `Buyer deposited ₹${Number(order.total_amount).toLocaleString('en-IN')} into Escrow vault. Produce pickup and packaging is now authorized.`,
        type: 'order',
        link: '/farmer-orders',
      });
      sendNotification({
        recipientId: order.buyer_id,
        recipientRole: 'buyer',
        title: `Escrow Secured (${order.order_number})`,
        message: `Your deposit of ₹${Number(order.total_amount).toLocaleString('en-IN')} is locked in AgrowLink Escrow. Produce is being prepared for transport.`,
        type: 'order',
        link: '/buyer-orders',
      });
    } catch (notifErr) {
      console.warn('Escrow deposit notification notice:', notifErr);
    }

    const mapped = mapOrderFromDb(updatedOrder);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    }

    return mapped;
  } catch (err) {
    console.error('Error depositing escrow for order:', err);
    throw err;
  }
}

/**
 * Get order by ID
 */
export async function getOrderById(orderId) {
  try {
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .or(`id.eq.${orderId},order_number.eq.${orderId}`)
      .maybeSingle();

    if (error || !data) return null;
    return mapOrderFromDb(data);
  } catch {
    return null;
  }
}

/**
 * Supervised Admin Verification & Immediate Escrow Release to Farmer
 */
export async function adminVerifyAndReleaseOrderEscrow({
  orderId,
  adminNotes = '',
  adminUser = null,
  verificationChecks = {}
}) {
  try {
    const currentOrder = await getOrderById(orderId);
    const orderKey = currentOrder?.orderNumber || currentOrder?.id || orderId;

    // 1. Fetch beneficiary farmer bank account
    const farmerBank = getUserBankDetails(currentOrder?.farmerId) || {
      bankName: currentOrder?.payoutBankName || 'Bank Account',
      accountNumber: currentOrder?.payoutAccountNumber || '—',
      ifscCode: currentOrder?.payoutIfsc || '—',
      accountHolderName: currentOrder?.farmerName || 'Producer',
    };

    // 2. Authentic Banking Settlement Reference (if supplied by bank webhook, admin, or gateway)
    const verifiedUtr = verificationChecks?.bankUtr || verificationChecks?.utr || farmerBank?.bankUtr || null;

    const adminName = adminUser?.name || 'AgrowLink Operations Ombudsman';
    const notes = adminNotes || 'Telephonic verification completed with buyer. Goods and weight confirmed in good order.';

    // 3. Strictly execute Production Atomic Stored Procedure (Row-level lock, eliminates double-disbursement & client bypass)
    const { data: rpcData, error: rpcErr } = await supabase.rpc('release_escrow_atomic', {
      p_order_id: String(orderId),
      p_admin_name: adminName,
      p_admin_notes: notes,
      p_bank_name: farmerBank.bankName,
      p_account_number: farmerBank.accountNumber,
      p_ifsc: farmerBank.ifscCode,
      p_utr: verifiedUtr,
    });

    if (rpcErr || !rpcData?.success) {
      throw new Error(rpcErr?.message || 'Escrow release rejected by server security policy.');
    }

    const freshOrder = await getOrderById(orderId);

    // 4. Notify Live Escrow Nodal UI
    try {
      await processLiveEscrowRelease(orderKey, 'ADMIN_CALL_VERIFIED_RELEASE', { bankUtr: verifiedUtr });
    } catch (_escrowErr) {}

    const resolved = freshOrder || {
      ...(currentOrder || {}),
      status: 'completed',
      escrowStatus: 'released',
      escrow_status: 'released',
      adminVerifiedBy: adminName,
      adminVerificationStatus: 'approved',
      admin_verification_status: 'approved',
      adminCallNotes: notes,
      adminVerifiedAt: new Date().toISOString(),
      payoutBankName: farmerBank.bankName,
      payoutAccountNumber: farmerBank.accountNumber,
      payoutIfsc: farmerBank.ifscCode,
      bankUtr: verifiedUtr,
      disbursedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: resolved }));
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: resolved }));
      window.dispatchEvent(new Event('storage'));
    }
    return resolved;
  } catch (err) {
    console.error('Error in adminVerifyAndReleaseOrderEscrow:', err);
    throw err;
  }
}

/**
 * Admin Hold / Dispute Escrow for an Order
 */
export async function adminHoldOrDisputeOrderEscrow({
  orderId,
  disputeReason = '',
  adminUser = null
}) {
  try {
    const { data: existingOrder, error: lookupErr } = await supabase
      .from('orders')
      .select('id, order_number, escrow_status, status')
      .or(`id.eq.${orderId},order_number.eq.${orderId}`)
      .maybeSingle();

    if (lookupErr) throw lookupErr;
    if (!existingOrder) {
      throw new Error(`Order ${orderId} not found.`);
    }

    const currentEscrow = existingOrder.escrow_status || 'pending';
    const currentStatus = existingOrder.status || 'pending';
    if (['released', 'refunded', 'settled'].includes(currentEscrow) || ['completed', 'cancelled', 'refunded'].includes(currentStatus)) {
      throw new Error(`Cannot place dispute hold on already closed order (${currentEscrow} / ${currentStatus}).`);
    }
    if (!['funded', 'escrow_secured', 'escrow_locked', 'locked', 'held', 'disputed'].includes(currentEscrow) || ['pending', 'awaiting_freight_quote', 'freight_quoted'].includes(currentStatus)) {
      throw new Error(`Cannot place dispute hold on unpaid order (${currentEscrow} / ${currentStatus}).`);
    }

    const updatePayload = {
      escrow_status: 'disputed',
      admin_verified_by: adminUser?.name || 'AgrowLink Dispute Desk',
      admin_verification_status: 'disputed',
      admin_call_notes: disputeReason || 'Buyer flagged produce discrepancy during telephonic verification.',
      admin_verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('orders')
      .update(updatePayload)
      .eq('id', existingOrder.id)
      .select()
      .single();

    if (error) throw error;
    const resolved = mapOrderFromDb(data);
    window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: resolved }));
    return resolved;
  } catch (err) {
    console.error('Error in adminHoldOrDisputeOrderEscrow:', err);
    throw err;
  }
}

/**
 * 3-Stage Mid-Way Order Cancellation Workflow:
 * - Stage 1 (Before driver assigned & before Pickup OTP): Auto-cancel order + delivery, restore listing stock, set refund_pending if paid.
 * - Stage 2 (Driver assigned / at gate, before Pickup OTP): Same + flags driver_assigned cancellation for optional Admin deadhead compensation.
 * - Stage 3 (After Pickup OTP — dispatched / in_transit): Blocks direct cancel; caller must use requestMidTransitReturn.
 */
export async function cancelOrderWithWorkflow(orderId, { reason = '', cancelledBy = 'buyer' } = {}) {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(orderId || ''));
    const matchCol = isUuid ? 'id' : 'order_number';

    const { data: order, error: fetchErr } = await supabase
      .from('orders')
      .select('*')
      .eq(matchCol, orderId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!order) throw new Error(`Order ${orderId} not found.`);

    const currentStatus = String(order.status || '').toLowerCase();
    if (['cancelled', 'completed', 'delivered'].includes(currentStatus)) {
      throw new Error(`Order is already ${currentStatus}.`);
    }

    // Check linked delivery status
    const { data: linkedDelivery } = await supabase
      .from('deliveries')
      .select('*')
      .or(`order_id.eq.${order.id},order_number.eq.${order.order_number}`)
      .neq('status', 'cancelled')
      .maybeSingle();

    const dlvStatus = String(linkedDelivery?.status || '').toLowerCase();
    if (
      ['dispatched', 'in_transit'].includes(currentStatus) ||
      ['picked_up', 'dispatched', 'in_transit', 'delivered', 'completed', 'returning_to_origin'].includes(dlvStatus)
    ) {
      throw new Error('Produce has already been picked up / is in transit. Direct cancellation is blocked — please use "Request Mid-Transit Return (Admin)".');
    }

    const wasFunded = ['funded', 'escrow_secured', 'escrow_locked', 'locked', 'held', 'disputed'].includes(
      String(order.escrow_status || '').toLowerCase()
    );
    const driverWasAssigned = Boolean(
      linkedDelivery && (linkedDelivery.transporter_id || ['assigned', 'price_offered'].includes(dlvStatus))
    );

    const nowIso = new Date().toISOString();
    const nextEscrowStatus = wasFunded ? 'refund_pending' : order.escrow_status || 'pending';
    const fullUpdate = {
      status: 'cancelled',
      escrow_status: nextEscrowStatus,
      cancellation_reason: reason || `Cancelled by ${cancelledBy}`,
      cancelled_by: cancelledBy,
      cancelled_at: nowIso,
      refund_amount: wasFunded ? Number(order.grand_total_amount || order.total_amount || 0) : null,
      updated_at: nowIso,
    };

    let updatedOrder = null;
    const { data: updData, error: updErr } = await supabase
      .from('orders')
      .update(fullUpdate)
      .eq('id', order.id)
      .select()
      .maybeSingle();

    if (updErr) {
      // Fallback if optional columns or refund_pending constraint not migrated yet
      const { data: fallbackData, error: fallbackErr } = await supabase
        .from('orders')
        .update({
          status: 'cancelled',
          escrow_status: wasFunded ? 'refunded' : order.escrow_status || 'pending',
          updated_at: nowIso,
        })
        .eq('id', order.id)
        .select()
        .maybeSingle();
      if (fallbackErr) throw fallbackErr;
      updatedOrder = fallbackData;
    } else {
      updatedOrder = updData;
    }

    // Auto-cancel linked delivery so transporters stop seeing it
    if (linkedDelivery?.id) {
      const dlvUpdate = {
        status: 'cancelled',
        cancellation_reason: reason || `Order cancelled by ${cancelledBy}`,
        cancelled_after_driver_assigned: driverWasAssigned,
        updated_at: nowIso,
      };
      const { error: dlvErr } = await supabase
        .from('deliveries')
        .update(dlvUpdate)
        .eq('id', linkedDelivery.id);
      if (dlvErr) {
        await supabase
          .from('deliveries')
          .update({ status: 'cancelled', updated_at: nowIso })
          .eq('id', linkedDelivery.id);
      }
    }

    // Restore listing stock
    if (order.listing_id && Number(order.quantity) > 0) {
      try {
        const { data: listingData } = await supabase
          .from('listings')
          .select('id, quantity, unit, origin_warehouse_id')
          .eq('id', order.listing_id)
          .maybeSingle();
        if (listingData) {
          const listingUnit = listingData.unit || order.unit || 'kg';
          const restoreQty = convertVolume(order.quantity, order.unit || listingUnit, listingUnit);
          const restoredStock = Math.round((Number(listingData.quantity || 0) + restoreQty) * 10000) / 10000;
          await supabase
            .from('listings')
            .update({ quantity: restoredStock, status: 'active', updated_at: nowIso })
            .eq('id', listingData.id);
        }
      } catch (restErr) {
        console.warn('Listing restoration notice:', restErr);
      }
    }

    // Notify stakeholders
    const notifyTargets = [order.farmer_id, order.buyer_id, linkedDelivery?.transporter_id].filter(Boolean);
    for (const uid of new Set(notifyTargets)) {
      sendNotification(uid, {
        title: `Order #${order.order_number} Cancelled`,
        message: `${order.commodity} (${order.quantity} ${order.unit}) cancelled by ${cancelledBy}.${reason ? ` Reason: ${reason}` : ''}${driverWasAssigned ? ' Driver assignment aborted.' : ''}`,
        type: 'order_cancelled',
        link: uid === linkedDelivery?.transporter_id ? '/transporter/loads' : uid === order.farmer_id ? '/farmer/orders' : '/buyer/orders',
      }).catch(() => {});
    }

    invalidateCache('orders:', 'deliveries:', 'listings:', 'admin:');
    const mapped = mapOrderFromDb(updatedOrder || { ...order, ...fullUpdate });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: mapped }));
      window.dispatchEvent(new Event('storage'));
    }
    return {
      order: mapped,
      wasFunded,
      driverWasAssigned,
      deliveryCancelled: Boolean(linkedDelivery?.id),
    };
  } catch (err) {
    console.error('cancelOrderWithWorkflow error:', err);
    throw err;
  }
}

/**
 * Stage 3: Request Mid-Transit Return-to-Origin (RTO) when Pickup OTP is already verified
 */
export async function requestMidTransitReturn(orderId, { reason = '', requestedBy = 'buyer' } = {}) {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(orderId || ''));
    const matchCol = isUuid ? 'id' : 'order_number';
    const { data: order, error: fetchErr } = await supabase
      .from('orders')
      .select('*')
      .eq(matchCol, orderId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!order) throw new Error('Order not found.');

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from('orders')
      .update({
        rto_requested: true,
        rto_reason: reason || `Mid-transit return requested by ${requestedBy}`,
        escrow_status: 'disputed',
        updated_at: nowIso,
      })
      .eq('id', order.id)
      .select()
      .maybeSingle();

    if (error) {
      const { data: fb, error: fbErr } = await supabase
        .from('orders')
        .update({ escrow_status: 'disputed', admin_call_notes: reason || 'Mid-transit return requested', updated_at: nowIso })
        .eq('id', order.id)
        .select()
        .maybeSingle();
      if (fbErr) throw fbErr;
      return mapOrderFromDb(fb);
    }

    invalidateCache('orders:', 'admin:');
    const mapped = mapOrderFromDb(data);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
    }
    return mapped;
  } catch (err) {
    console.error('requestMidTransitReturn error:', err);
    throw err;
  }
}

/**
 * Admin approves Return-to-Origin (RTO) on a mid-transit shipment
 */
export async function approveMidTransitReturnByAdmin(orderId, { driverCompensationAmount = 0, adminName = 'AgrowLink Admin' } = {}) {
  try {
    const { data: order, error: fetchErr } = await supabase
      .from('orders')
      .select('*')
      .or(`id.eq.${orderId},order_number.eq.${orderId}`)
      .maybeSingle();
    if (fetchErr || !order) throw fetchErr || new Error('Order not found.');

    const nowIso = new Date().toISOString();
    const { data: updOrder, error: updErr } = await supabase
      .from('orders')
      .update({
        rto_approved_at: nowIso,
        driver_compensation_amount: Number(driverCompensationAmount || 0),
        admin_verified_by: adminName,
        updated_at: nowIso,
      })
      .eq('id', order.id)
      .select()
      .maybeSingle();
    if (updErr) throw updErr;

    await supabase
      .from('deliveries')
      .update({
        status: 'returning_to_origin',
        driver_compensation_amount: Number(driverCompensationAmount || 0),
        updated_at: nowIso,
      })
      .or(`order_id.eq.${order.id},order_number.eq.${order.order_number}`)
      .neq('status', 'cancelled');

    invalidateCache('orders:', 'deliveries:', 'admin:');
    const mapped = mapOrderFromDb(updOrder);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
    }
    return mapped;
  } catch (err) {
    console.error('approveMidTransitReturnByAdmin error:', err);
    throw err;
  }
}

/**
 * Admin marks a cancelled/returned order as Refunded with Refund UTR & optional Transporter Compensation
 */
export async function markOrderRefundedByAdmin(orderId, { refundUtr, refundAmount, driverCompensationAmount = 0, adminName = 'AgrowLink Admin' } = {}) {
  try {
    if (!refundUtr || !String(refundUtr).trim()) {
      throw new Error('Please enter a valid Refund Bank UTR / Reference.');
    }
    const { data: order, error: fetchErr } = await supabase
      .from('orders')
      .select('*')
      .or(`id.eq.${orderId},order_number.eq.${orderId}`)
      .maybeSingle();
    if (fetchErr || !order) throw fetchErr || new Error('Order not found.');

    const nowIso = new Date().toISOString();
    const comp = Number(driverCompensationAmount || 0);
    const nextEscrow = comp > 0 ? 'partial_refund' : 'refunded';

    const { data, error } = await supabase
      .from('orders')
      .update({
        status: 'cancelled',
        escrow_status: nextEscrow,
        refund_utr: String(refundUtr).trim(),
        refund_amount: Number(refundAmount ?? order.refund_amount ?? order.grand_total_amount ?? order.total_amount ?? 0),
        driver_compensation_amount: comp,
        refunded_at: nowIso,
        admin_verified_by: adminName,
        updated_at: nowIso,
      })
      .eq('id', order.id)
      .select()
      .maybeSingle();

    if (error) {
      const { data: fb, error: fbErr } = await supabase
        .from('orders')
        .update({
          status: 'cancelled',
          escrow_status: 'refunded',
          admin_verified_by: adminName,
          admin_call_notes: `Refund UTR: ${String(refundUtr).trim()}${comp > 0 ? ` | Driver Comp: ₹${comp}` : ''}`,
          updated_at: nowIso,
        })
        .eq('id', order.id)
        .select()
        .maybeSingle();
      if (fbErr) throw fbErr;
      return mapOrderFromDb(fb);
    }

    if (order.buyer_id) {
      sendNotification(order.buyer_id, {
        title: `Refund Processed for Order #${order.order_number}`,
        message: `₹${Number(refundAmount ?? order.total_amount).toLocaleString('en-IN')} refunded (UTR: ${String(refundUtr).trim()}).`,
        type: 'escrow_refunded',
        link: '/buyer/orders',
      }).catch(() => {});
    }

    invalidateCache('orders:', 'deliveries:', 'admin:');
    const mapped = mapOrderFromDb(data);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
      window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: mapped }));
    }
    return mapped;
  } catch (err) {
    console.error('markOrderRefundedByAdmin error:', err);
    throw err;
  }
}

// Setup Supabase Realtime Subscription for Orders Table
if (typeof window !== 'undefined') {
  try {
    supabase
      .channel('public:orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          invalidateCache('orders:', 'notifications:', 'admin:');
          if (payload.new) {
            const mapped = mapOrderFromDb(payload.new);
            saveLocalOrder(mapped);
            broadcastDataChange('orders', payload.eventType || 'UPDATE', mapped);
            window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: mapped }));
          }
        }
      )
      .subscribe();
  } catch (e) {
    console.info('Supabase Realtime for orders initialized');
  }
}

