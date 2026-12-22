import { supabase } from '../lib/supabase';
import { getCurrentUser } from './auth';
import { calculateOrderFinancials } from './commission';
import { computePricingBreakdown } from './pricingUnits';
import { broadcastDataChange } from './syncChannel';
import { createDelivery } from './deliveries';
import { invalidateCache } from './requestCache';

const LOCAL_STORAGE_DEMANDS_KEY = 'agrolnk_buyer_demands_v1';
const LOCAL_STORAGE_OFFERS_KEY = 'agrolnk_demand_offers_v1';

const DEFAULT_SEEDS = [];

function getLocalDemands() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_DEMANDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Filter out and purge any dummy seed records
    const cleaned = parsed.filter(
      (d) => !d.id?.startsWith('dmd_seed_') && !['#DMD-4820', '#DMD-5192', '#DMD-6231'].includes(d.demand_number)
    );
    if (cleaned.length !== parsed.length) {
      saveLocalDemands(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

function saveLocalDemands(list) {
  try {
    localStorage.setItem(LOCAL_STORAGE_DEMANDS_KEY, JSON.stringify(list || []));
  } catch {}
}

function getLocalOffers() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_OFFERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Filter out and purge any offers on dummy seeds
    const cleaned = parsed.filter(
      (o) => !o.demand_id?.startsWith('dmd_seed_') && !o.id?.startsWith('off_seed_')
    );
    if (cleaned.length !== parsed.length) {
      saveLocalOffers(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

function saveLocalOffers(list) {
  try {
    localStorage.setItem(LOCAL_STORAGE_OFFERS_KEY, JSON.stringify(list || []));
  } catch {}
}

/**
 * Create a new Buyer Demand (Requirement / Tender)
 */
export async function createBuyerDemand(demandData) {
  const demandId = `dmd_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  const demandNumber = `#DMD-${Math.floor(1000 + Math.random() * 9000)}`;

  const activeUser = getCurrentUser();
  const buyerId = demandData.buyerId || activeUser?.id || '';
  const buyerName = demandData.buyerName || activeUser?.name || 'Verified Buyer';
  const buyerPhone = demandData.buyerPhone || activeUser?.phone || '';

  const mode = demandData.procurementMode || 'direct_offers'; // 'direct_offers' | 'reverse_auction'
  const durationHours = Number(demandData.durationHours) || 24;
  const endsAt = mode === 'reverse_auction' 
    ? new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString()
    : null;

  const targetPrice = Number(demandData.targetPrice) || 0;
  const bidStep = Math.max(1, Number(demandData.bidStep) || 25);

  const newDemand = {
    id: demandId,
    demand_number: demandNumber,
    buyer_id: buyerId,
    buyer_name: buyerName,
    buyer_phone: buyerPhone,
    commodity: demandData.commodity,
    variety: demandData.variety || 'None',
    grade: demandData.grade || 'A',
    quantity: Number(demandData.quantity),
    unit: demandData.unit || 'kg',
    procurement_mode: mode,
    target_price: targetPrice,
    price_unit: demandData.priceUnit || 'Quintal',
    bid_step: bidStep,
    current_lowest_bid: mode === 'reverse_auction' ? targetPrice : null,
    leading_bidder_id: null,
    leading_bidder_name: null,
    delivery_state: demandData.deliveryState || '',
    delivery_district: demandData.deliveryDistrict || '',
    delivery_pincode: demandData.deliveryPincode || '',
    delivery_address: demandData.deliveryAddress || '',
    needed_by_date: demandData.neededByDate || null,
    duration_hours: durationHours,
    ends_at: endsAt,
    description: demandData.description || '',
    total_offers: 0,
    status: 'open',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // 1. Authoritative Supabase insert (never silently report success on localStorage-only fallback)
  const { data, error } = await supabase
    .from('buyer_demands')
    .insert([newDemand])
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Could not post your demand right now. Please try again.');
  }

  return data;
}

/**
 * Fetch Buyer Demands with optional filters
 */
export async function getBuyerDemands(filters = {}) {
  try {
    let query = supabase
      .from('buyer_demands')
      .select('*')
      .order('created_at', { ascending: false });

    if (filters.buyerId) {
      query = query.eq('buyer_id', filters.buyerId);
    }
    if (filters.commodity && filters.commodity !== 'All') {
      query = query.eq('commodity', filters.commodity);
    }
    if (filters.status && filters.status !== 'all') {
      query = query.eq('status', filters.status);
    }
    if (filters.procurementMode) {
      query = query.eq('procurement_mode', filters.procurementMode);
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(error.message || 'Failed to load buyer demands.');
    }

    return data || [];
  } catch (err) {
    console.error('Error loading buyer_demands from Supabase:', err);
    throw err;
  }
}

/**
 * Get a single Demand by ID
 */
export async function getDemandById(demandId) {
  try {
    const { data, error } = await supabase
      .from('buyer_demands')
      .select('*')
      .eq('id', demandId)
      .single();

    if (!error && data) return data;
  } catch {}

  const local = getLocalDemands();
  return local.find((d) => d.id === demandId) || null;
}

/**
 * Submit a supply offer from a Farmer to a Direct Demand
 */
export async function submitDemandOffer(offerData) {
  const offerId = offerData.offerId || `off_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  const activeUser = getCurrentUser();

  const { data, error } = await supabase.rpc('submit_demand_offer_atomic', {
    p_demand_id: offerData.demandId,
    p_offer_id: offerId,
    p_offer_price: Number(offerData.offerPrice),
    p_quantity_offered: Number(offerData.quantityOffered),
    p_unit: offerData.unit || 'kg',
    p_price_unit: offerData.priceUnit || null,
    p_message: offerData.message || '',
    p_farmer_name: offerData.farmerName || activeUser?.name || 'Farmer Partner',
    p_farmer_phone: offerData.farmerPhone || activeUser?.phone || '',
  });

  if (error || !data) {
    throw new Error(error?.message || 'Could not submit your offer. Please check your details and try again.');
  }

  return data;
}

/**
 * Fetch all offers submitted for a specific demand
 */
export async function getDemandOffers(demandId) {
  const { data, error } = await supabase
    .from('demand_offers')
    .select('*')
    .eq('demand_id', demandId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Failed to load incoming offers.');
  }

  return data || [];
}

/**
 * Accept a Farmer's Offer -> Atomically awards demand, computes 0.25%+0.25% fees,
 * creates an order in 'awaiting_freight_quote' (never pre-placed), and opens a 30-min freight RFQ.
 */
export async function acceptDemandOffer(demandId, offer) {
  const demand = await getDemandById(demandId);
  if (!demand) throw new Error('Requirement not found.');

  const qty = Number(offer.quantity_offered ?? demand.quantity ?? 0);
  const unitPrice = Number(offer.offer_price ?? 0);
  if (!(qty > 0) || !(unitPrice > 0)) {
    throw new Error('Invalid offer quantity or price.');
  }

  const unit = offer.unit || demand.unit || 'kg';
  const priceUnit = offer.price_unit || demand.price_unit || unit;
  const pricing = computePricingBreakdown({
    quantity: qty,
    unit,
    price: unitPrice,
    priceUnit,
  });
  const canonicalUnitPrice = pricing.canonicalPricePerListingUnit || unitPrice;
  const fin = calculateOrderFinancials(pricing.totalEscrowValue);
  const rfqExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  // 1. Authoritative atomic PostgreSQL RPC
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('accept_demand_offer_atomic', {
      p_demand_id: demandId,
      p_offer_id: offer.id,
    });

    if (!rpcErr && rpcData?.success) {
      // Sync local caches cleanly
      const demands = getLocalDemands();
      const dIdx = demands.findIndex((d) => d.id === demandId);
      if (dIdx !== -1) {
        demands[dIdx].status = 'awarded';
        demands[dIdx].updated_at = nowIso;
        saveLocalDemands(demands);
      }

      const offers = getLocalOffers();
      let offersChanged = false;
      const nextOffers = offers.map((o) => {
        if (o.id === offer.id) {
          offersChanged = true;
          return { ...o, status: 'accepted' };
        }
        if (o.demand_id === demandId && o.status === 'submitted') {
          offersChanged = true;
          return { ...o, status: 'rejected' };
        }
        return o;
      });
      if (offersChanged) saveLocalOffers(nextOffers);

      const syncedOrder = {
        ...rpcData,
        id: rpcData.order_id || rpcData.id,
        orderNumber: rpcData.order_number,
        buyerId: rpcData.buyer_id,
        buyerName: rpcData.buyer_name,
        farmerId: rpcData.farmer_id,
        farmerName: rpcData.farmer_name,
        pricePerUnit: Number(rpcData.price_per_unit ?? canonicalUnitPrice),
        priceUnit: rpcData.price_unit || priceUnit,
        totalAmount: Number(rpcData.total_amount ?? fin.tradeValue),
        buyerFeeAmount: Number(rpcData.buyer_fee_amount ?? fin.buyerFee),
        sellerFeeAmount: Number(rpcData.seller_fee_amount ?? fin.sellerFee),
        platformCommissionAmount: Number(rpcData.platform_commission_amount ?? fin.totalPlatformCommission),
        netSellerAmount: Number(rpcData.net_seller_amount ?? fin.netSellerReceivable),
        freightAmount: 0,
        freightFeeAmount: 0,
        grandTotalAmount: Number(rpcData.grand_total_amount ?? fin.totalBuyerPayable),
        rfqExpiresAt: rpcData.rfq_expires_at || rfqExpiresAt,
        deliveryId: rpcData.delivery_id || null,
        escrowStatus: 'awaiting_freight_quote',
        status: 'awaiting_freight_quote',
        createdAt: rpcData.created_at || nowIso,
        updatedAt: rpcData.updated_at || nowIso,
      };

      broadcastDataChange('orders', 'INSERT', syncedOrder);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: syncedOrder }));
        window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: syncedOrder }));
        window.dispatchEvent(new CustomEvent('agrolnk_deliveries_updated', { detail: syncedOrder }));
        window.dispatchEvent(new Event('storage'));
      }

      return syncedOrder;
    }

    if (rpcErr) {
      const msg = String(rpcErr.message || '');
      const isMissingRpc =
        rpcErr.code === 'PGRST202' ||
        msg.includes('Could not find the function');
      if (!isMissingRpc) {
        throw new Error(msg || 'Failed to accept offer.');
      }
    }
  } catch (err) {
    const msg = String(err?.message || '');
    const isOfflineOrMissingRpc =
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('Could not find the function') ||
      err?.code === 'PGRST202';
    if (!isOfflineOrMissingRpc) {
      throw err;
    }
    console.warn('acceptDemandOffer falling back to local mode (RPC unavailable):', msg);
  }

  // 2. Offline / pre-migration fallback (still enforces awaiting_freight_quote, fees & delivery RFQ)
  const orderNum = `#AGM-${Math.floor(1000 + Math.random() * 9000)}`;
  const orderId = `ord_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  const fallbackOrder = {
    id: orderId,
    order_number: orderNum,
    orderNumber: orderNum,
    auction_id: null,
    listing_id: null,
    buyer_id: demand.buyer_id,
    buyerId: demand.buyer_id,
    buyer_name: demand.buyer_name || 'Buyer Partner',
    buyerName: demand.buyer_name || 'Buyer Partner',
    farmer_id: offer.farmer_id,
    farmerId: offer.farmer_id,
    farmer_name: offer.farmer_name || 'Farmer Partner',
    farmerName: offer.farmer_name || 'Farmer Partner',
    commodity: demand.commodity,
    variety: demand.variety || 'None',
    grade: demand.grade || 'A',
    quantity: qty,
    unit,
    price_per_unit: canonicalUnitPrice,
    pricePerUnit: canonicalUnitPrice,
    price_unit: priceUnit,
    priceUnit,
    total_amount: fin.tradeValue,
    totalAmount: fin.tradeValue,
    buyer_fee_amount: fin.buyerFee,
    buyerFeeAmount: fin.buyerFee,
    seller_fee_amount: fin.sellerFee,
    sellerFeeAmount: fin.sellerFee,
    platform_commission_amount: fin.totalPlatformCommission,
    platformCommissionAmount: fin.totalPlatformCommission,
    net_seller_amount: fin.netSellerReceivable,
    netSellerAmount: fin.netSellerReceivable,
    freight_amount: 0,
    freightAmount: 0,
    freight_fee_amount: 0,
    freightFeeAmount: 0,
    grand_total_amount: fin.totalBuyerPayable,
    grandTotalAmount: fin.totalBuyerPayable,
    rfq_expires_at: rfqExpiresAt,
    rfqExpiresAt,
    state: demand.delivery_state || '',
    district: demand.delivery_district || '',
    escrow_status: 'awaiting_freight_quote',
    escrowStatus: 'awaiting_freight_quote',
    status: 'awaiting_freight_quote',
    created_at: nowIso,
    createdAt: nowIso,
    updated_at: nowIso,
    updatedAt: nowIso,
  };

  const { error: orderErr } = await supabase.from('orders').insert([
    {
      id: orderId,
      order_number: orderNum,
      buyer_id: demand.buyer_id,
      buyer_name: demand.buyer_name || 'Buyer Partner',
      farmer_id: offer.farmer_id,
      farmer_name: offer.farmer_name || 'Farmer Partner',
      commodity: demand.commodity,
      variety: demand.variety || 'None',
      grade: demand.grade || 'A',
      quantity: qty,
      unit,
      price_per_unit: canonicalUnitPrice,
      total_amount: fin.tradeValue,
      buyer_fee_amount: fin.buyerFee,
      seller_fee_amount: fin.sellerFee,
      platform_commission_amount: fin.totalPlatformCommission,
      net_seller_amount: fin.netSellerReceivable,
      freight_amount: 0,
      freight_fee_amount: 0,
      grand_total_amount: fin.totalBuyerPayable,
      rfq_expires_at: rfqExpiresAt,
      state: demand.delivery_state || '',
      district: demand.delivery_district || '',
      escrow_status: 'awaiting_freight_quote',
      status: 'awaiting_freight_quote',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ]);

  if (orderErr) {
    throw new Error(orderErr.message || 'Failed to create order in Supabase.');
  }

  const orderInserted = true;

  if (orderInserted) {
    try {
      await createDelivery({
        orderId,
        orderNumber: orderNum,
        farmerId: offer.farmer_id,
        farmerName: offer.farmer_name || 'Farmer Partner',
        buyerId: demand.buyer_id,
        buyerName: demand.buyer_name || 'Buyer Partner',
        commodity: demand.commodity,
        variety: demand.variety || 'None',
        grade: demand.grade || 'A',
        quantity: qty,
        unit,
        pickupLocation: {
          state: demand.delivery_state || '',
          district: demand.delivery_district || '',
          address: 'Verified Producer Farmgate Hub',
        },
        deliveryLocation: {
          state: demand.delivery_state || '',
          district: demand.delivery_district || '',
          pincode: demand.delivery_pincode || '',
          address: demand.delivery_address || demand.delivery_district || 'Buyer Delivery Hub',
        },
        rfqExpiresAt,
        status: 'transport_requested',
      });
    } catch (delErr) {
      console.error('Delivery RFQ creation error in acceptDemandOffer:', delErr);
      throw new Error('Offer accepted, but creating the transport request failed. Please refresh and contact support.');
    }
  }

  const demands = getLocalDemands();
  const dIdx = demands.findIndex((d) => d.id === demandId);
  if (dIdx !== -1) {
    demands[dIdx].status = 'awarded';
    saveLocalDemands(demands);
  }

  const offers = getLocalOffers();
  const nextOffers = offers.map((o) => {
    if (o.id === offer.id) return { ...o, status: 'accepted' };
    if (o.demand_id === demandId && o.status === 'submitted') return { ...o, status: 'rejected' };
    return o;
  });
  saveLocalOffers(nextOffers);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('agrolnk_orders_updated', { detail: fallbackOrder }));
    window.dispatchEvent(new CustomEvent('agrolnk_order_updated', { detail: fallbackOrder }));
    window.dispatchEvent(new CustomEvent('agrolnk_deliveries_updated', { detail: fallbackOrder }));
  }

  return fallbackOrder;
}

/**
 * Place a Reverse Bid on a Live Reverse Auction Tender
 */
export async function placeDemandBid(demandId, farmerId, farmerName, bidAmount, offerId = null) {
  const demand = await getDemandById(demandId);
  if (!demand) throw new Error('Auction demand not found.');

  const priceUnit = demand.price_unit || demand.unit || 'Quintal';

  if (demand.status !== 'open') {
    throw new Error('This procurement tender is no longer accepting bids.');
  }

  if (demand.ends_at && new Date(demand.ends_at).getTime() <= Date.now()) {
    throw new Error('This procurement tender has ended.');
  }

  const numBid = Number(bidAmount);
  const currentLow = Number(demand.current_lowest_bid || demand.target_price);
  const step = Number(demand.bid_step) || 25;

  if (numBid >= currentLow) {
    throw new Error(`Your quote must be lower than the current leading offer of ₹${currentLow}/${priceUnit}.`);
  }

  const dec = currentLow - numBid;
  if (dec < step) {
    throw new Error(`Your quote must be lower by at least the required step of ₹${step}/${priceUnit}.`);
  }

  const remainder = Math.round((dec % step) * 100) / 100;
  if (remainder > 0.01 && remainder < (step - 0.01)) {
    throw new Error(`Quotes must be in exact step decrements of ₹${step}/${priceUnit} (e.g. ₹${currentLow - step}).`);
  }

  const bidOfferId = offerId || `off_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  const { data: updated, error } = await supabase.rpc('place_demand_bid_atomic', {
    p_demand_id: demandId,
    p_bid_amount: numBid,
    p_offer_id: bidOfferId,
    p_farmer_name: farmerName || null,
  });

  if (error || !updated) {
    throw new Error(error?.message || 'Could not place your bid. Please refresh and try again.');
  }

  return updated;
}

/**
 * Convert a Direct Demand to a Live Flash Reverse Auction
 */
export async function convertDemandToLiveAuction(demandId, durationHours = 2) {
  const endsAt = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();
  const demand = await getDemandById(demandId);
  if (!demand) throw new Error('Requirement not found.');
  const currentLowest = Number(demand.current_lowest_bid || demand.target_price);

  const { data, error } = await supabase
    .from('buyer_demands')
    .update({
      procurement_mode: 'reverse_auction',
      duration_hours: durationHours,
      ends_at: endsAt,
      current_lowest_bid: currentLowest,
      updated_at: new Date().toISOString(),
    })
    .eq('id', demandId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to convert demand to live reverse auction.');
  }

  return data;
}

/**
 * Close / Withdraw an open Buyer Reverse Demand before accepting any farmer offer
 */
export async function closeBuyerDemand(demandId) {
  if (!demandId) throw new Error('Demand ID is required.');
  const nowIso = new Date().toISOString();

  const { data: existing, error: fetchErr } = await supabase
    .from('buyer_demands')
    .select('id, status')
    .eq('id', demandId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw fetchErr || new Error('Demand not found.');
  }
  if (existing.status !== 'open') {
    throw new Error(`This demand cannot be cancelled because it is already ${existing.status}.`);
  }

  const { data, error } = await supabase
    .from('buyer_demands')
    .update({
      status: 'closed',
      updated_at: nowIso,
    })
    .eq('id', demandId)
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to close demand.');
  }

  // Reject any pending submitted offers cleanly
  try {
    await supabase
      .from('demand_offers')
      .update({ status: 'rejected', updated_at: nowIso })
      .eq('demand_id', demandId)
      .eq('status', 'submitted');
  } catch {}

  invalidateCache('demands:');
  try {
    window.dispatchEvent(new CustomEvent('agrolnk_demands_updated', { detail: data }));
    window.dispatchEvent(new Event('storage'));
  } catch {}

  return data;
}
