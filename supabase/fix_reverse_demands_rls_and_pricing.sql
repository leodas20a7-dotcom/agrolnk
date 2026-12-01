-- ============================================================================
-- AGROWLINK SECURITY & PRICING FIX: REVERSE DEMANDS RLS & UNIT CONVERSION
-- File: supabase/fix_reverse_demands_rls_and_pricing.sql
-- Fixes:
--   1. Replaces broken FOR ALL RLS policies on public.buyer_demands and
--      public.demand_offers with explicit per-operation policies so:
--      - Farmers can SELECT open demands, INSERT valid offers, and
--        UPDATE/DELETE only their own unaccepted ('submitted') offers.
--      - Buyers can SELECT incoming offers on their own demands and manage
--        only their own demands.
--   2. Adds server-authoritative SECURITY DEFINER RPCs:
--      - submit_demand_offer_atomic(...)
--      - place_demand_bid_atomic(...)
--      with authentication, demand status, bid-step validation, row locking
--      (FOR UPDATE), anti-self-dealing, and idempotency protections.
--   3. Fixes the 100x kg/Quintal (and 1000x kg/MT) pricing bug in
--      accept_demand_offer_atomic(p_demand_id, p_offer_id) by normalizing
--      quantity (unit) and price (price_unit) through kg factors.
--   4. Does NOT rewrite historical orders or financial records.
-- ============================================================================

-- 1. Ensure public.buyer_demands & public.demand_offers tables exist + price_unit column
CREATE TABLE IF NOT EXISTS public.buyer_demands (
  id TEXT PRIMARY KEY,
  demand_number TEXT,
  buyer_id TEXT,
  buyer_name TEXT,
  buyer_phone TEXT,
  commodity TEXT NOT NULL,
  variety TEXT DEFAULT 'None',
  grade TEXT DEFAULT 'A',
  quantity NUMERIC NOT NULL,
  unit TEXT DEFAULT 'kg',
  procurement_mode TEXT DEFAULT 'direct_offers', -- 'direct_offers' | 'reverse_auction'
  target_price NUMERIC,
  price_unit TEXT DEFAULT 'Quintal',
  bid_step NUMERIC DEFAULT 25,
  current_lowest_bid NUMERIC,
  leading_bidder_id TEXT,
  leading_bidder_name TEXT,
  delivery_state TEXT,
  delivery_district TEXT,
  delivery_pincode TEXT,
  delivery_address TEXT,
  needed_by_date DATE,
  duration_hours NUMERIC DEFAULT 24,
  ends_at TIMESTAMP WITH TIME ZONE,
  description TEXT,
  total_offers INTEGER DEFAULT 0,
  status TEXT DEFAULT 'open', -- 'open' | 'awarded' | 'closed' | 'cancelled'
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.demand_offers (
  id TEXT PRIMARY KEY,
  demand_id TEXT,
  farmer_id TEXT,
  farmer_name TEXT,
  farmer_phone TEXT,
  offer_price NUMERIC NOT NULL,
  quantity_offered NUMERIC NOT NULL,
  unit TEXT DEFAULT 'kg',
  price_unit TEXT,
  message TEXT,
  status TEXT DEFAULT 'submitted', -- 'submitted' | 'accepted' | 'rejected' | 'countered'
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_buyer_demands_status ON public.buyer_demands(status);
CREATE INDEX IF NOT EXISTS idx_buyer_demands_commodity ON public.buyer_demands(commodity);
CREATE INDEX IF NOT EXISTS idx_buyer_demands_buyer ON public.buyer_demands(buyer_id);
CREATE INDEX IF NOT EXISTS idx_buyer_demands_created ON public.buyer_demands(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_demand_offers_demand ON public.demand_offers(demand_id);
CREATE INDEX IF NOT EXISTS idx_demand_offers_farmer ON public.demand_offers(farmer_id);

ALTER TABLE IF EXISTS public.demand_offers
    ADD COLUMN IF NOT EXISTS price_unit TEXT;

-- 2. Explicit Per-Operation RLS Policies for public.buyer_demands & public.demand_offers
ALTER TABLE IF EXISTS public.buyer_demands ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.demand_offers ENABLE ROW LEVEL SECURITY;

-- Remove old / conflicting policies
DROP POLICY IF EXISTS "Allow public write buyer_demands" ON public.buyer_demands;
DROP POLICY IF EXISTS "buyer_demands_write_policy" ON public.buyer_demands;
DROP POLICY IF EXISTS "buyer_demands_select_policy" ON public.buyer_demands;
DROP POLICY IF EXISTS "buyer_demands_insert_policy" ON public.buyer_demands;
DROP POLICY IF EXISTS "buyer_demands_update_policy" ON public.buyer_demands;
DROP POLICY IF EXISTS "buyer_demands_delete_policy" ON public.buyer_demands;

DROP POLICY IF EXISTS "Allow public write demand_offers" ON public.demand_offers;
DROP POLICY IF EXISTS "demand_offers_write_policy" ON public.demand_offers;
DROP POLICY IF EXISTS "demand_offers_select_policy" ON public.demand_offers;
DROP POLICY IF EXISTS "demand_offers_insert_policy" ON public.demand_offers;
DROP POLICY IF EXISTS "demand_offers_update_policy" ON public.demand_offers;
DROP POLICY IF EXISTS "demand_offers_delete_policy" ON public.demand_offers;

-- public.buyer_demands explicit policies
CREATE POLICY "buyer_demands_select_policy" ON public.buyer_demands
    FOR SELECT TO authenticated
    USING (
        COALESCE(status, 'open') = 'open'
        OR auth.uid()::text = buyer_id
        OR auth.uid()::text = leading_bidder_id
        OR public.is_admin()
    );

CREATE POLICY "buyer_demands_insert_policy" ON public.buyer_demands
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid()::text = buyer_id
        OR public.is_admin()
    );

CREATE POLICY "buyer_demands_update_policy" ON public.buyer_demands
    FOR UPDATE TO authenticated
    USING (
        auth.uid()::text = buyer_id
        OR public.is_admin()
    )
    WITH CHECK (
        auth.uid()::text = buyer_id
        OR public.is_admin()
    );

CREATE POLICY "buyer_demands_delete_policy" ON public.buyer_demands
    FOR DELETE TO authenticated
    USING (
        auth.uid()::text = buyer_id
        OR public.is_admin()
    );

-- public.demand_offers explicit policies
CREATE POLICY "demand_offers_select_policy" ON public.demand_offers
    FOR SELECT TO authenticated
    USING (
        auth.uid()::text = farmer_id
        OR public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.buyer_demands d
            WHERE d.id = demand_offers.demand_id
              AND d.buyer_id = auth.uid()::text
        )
    );

CREATE POLICY "demand_offers_insert_policy" ON public.demand_offers
    FOR INSERT TO authenticated
    WITH CHECK (
        (
            auth.uid()::text = farmer_id
            AND EXISTS (
                SELECT 1
                FROM public.buyer_demands d
                WHERE d.id = demand_offers.demand_id
                  AND COALESCE(d.status, 'open') = 'open'
                  AND COALESCE(d.procurement_mode, 'direct_offers') <> 'reverse_auction'
                  AND d.buyer_id IS DISTINCT FROM auth.uid()::text
            )
        )
        OR public.is_admin()
    );

-- Farmers cannot mutate price/quantity on submitted offers while buyers review them;
-- only admins (or SECURITY DEFINER RPC accept_demand_offer_atomic) may update rows.
CREATE POLICY "demand_offers_update_policy" ON public.demand_offers
    FOR UPDATE TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

CREATE POLICY "demand_offers_delete_policy" ON public.demand_offers
    FOR DELETE TO authenticated
    USING (
        (auth.uid()::text = farmer_id AND COALESCE(status, 'submitted') = 'submitted')
        OR public.is_admin()
    );

-- 3. Bulk Weight Unit Normalization Helper (kg = 1, Quintal/Qtl = 100, MT = 1000)
CREATE OR REPLACE FUNCTION public._agrolnk_unit_kg_factor(p_unit TEXT)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE lower(trim(COALESCE(p_unit, '')))
        WHEN 'kg' THEN 1::NUMERIC
        WHEN 'quintal' THEN 100::NUMERIC
        WHEN 'qtl' THEN 100::NUMERIC
        WHEN 'mt' THEN 1000::NUMERIC
        ELSE NULL::NUMERIC
    END;
$$;

-- 4. Atomic Direct Offer Submission RPC
CREATE OR REPLACE FUNCTION public.submit_demand_offer_atomic(
    p_demand_id TEXT,
    p_offer_id TEXT,
    p_offer_price NUMERIC,
    p_quantity_offered NUMERIC,
    p_unit TEXT DEFAULT 'kg',
    p_price_unit TEXT DEFAULT NULL,
    p_message TEXT DEFAULT '',
    p_farmer_name TEXT DEFAULT NULL,
    p_farmer_phone TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id TEXT := auth.uid()::TEXT;
    v_is_privileged BOOLEAN := false;
    v_farmer_id TEXT;
    v_demand RECORD;
    v_existing RECORD;
    v_farmer RECORD;
    v_now TIMESTAMP WITH TIME ZONE := NOW();
    v_clean_offer_id TEXT;
    v_resolved_unit TEXT;
    v_resolved_price_unit TEXT;
    v_resolved_name TEXT;
    v_resolved_phone TEXT;
    v_inserted RECORD;
BEGIN
    v_is_privileged := public.is_admin()
        OR (auth.jwt() ->> 'role') = 'service_role'
        OR auth.role() = 'service_role';

    IF v_caller_id IS NULL THEN
        IF v_is_privileged THEN
            RAISE EXCEPTION 'Forbidden: service_role must invoke submit_demand_offer_atomic with an authenticated user context (auth.uid) so farmer_id is non-null.';
        END IF;
        RAISE EXCEPTION 'Unauthorized: Authentication required to submit a supply offer.';
    END IF;

    v_farmer_id := v_caller_id;

    -- Lock target buyer demand row
    SELECT * INTO v_demand
    FROM public.buyer_demands
    WHERE id = p_demand_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requirement % not found.', p_demand_id;
    END IF;

    IF COALESCE(v_demand.status, 'open') <> 'open' THEN
        RAISE EXCEPTION 'Requirement % is already % and no longer accepts offers.',
            COALESCE(v_demand.demand_number, p_demand_id), v_demand.status;
    END IF;

    IF COALESCE(v_demand.procurement_mode, 'direct_offers') = 'reverse_auction' THEN
        RAISE EXCEPTION 'This requirement is a live reverse auction. Submit a reverse bid instead.';
    END IF;

    IF v_demand.ends_at IS NOT NULL AND v_demand.ends_at <= v_now THEN
        RAISE EXCEPTION 'This requirement has expired.';
    END IF;

    IF NOT v_is_privileged AND v_demand.buyer_id IS NOT NULL AND v_farmer_id = v_demand.buyer_id THEN
        RAISE EXCEPTION 'Security Policy Violation: You cannot submit an offer on your own demand.';
    END IF;

    IF p_offer_price IS NULL OR p_offer_price <= 0 THEN
        RAISE EXCEPTION 'Offer price must be greater than zero.';
    END IF;

    IF p_quantity_offered IS NULL OR p_quantity_offered <= 0 THEN
        RAISE EXCEPTION 'Quantity offered must be greater than zero.';
    END IF;

    v_clean_offer_id := NULLIF(trim(COALESCE(p_offer_id, '')), '');
    IF v_clean_offer_id IS NULL THEN
        v_clean_offer_id := 'off_' || extract(epoch from clock_timestamp())::bigint || '_' || substr(md5(random()::text), 1, 6);
    END IF;

    -- Idempotency check by offer ID
    SELECT * INTO v_existing
    FROM public.demand_offers
    WHERE id = v_clean_offer_id;

    IF FOUND THEN
        IF v_existing.demand_id IS DISTINCT FROM p_demand_id
           OR (NOT v_is_privileged AND v_existing.farmer_id IS DISTINCT FROM v_farmer_id) THEN
            RAISE EXCEPTION 'Conflict: Offer ID % already belongs to another submission.', v_clean_offer_id;
        END IF;
        RETURN to_jsonb(v_existing);
    END IF;

    -- Duplicate-submission guard (prevents rapid double-click with new client IDs)
    SELECT * INTO v_existing
    FROM public.demand_offers
    WHERE demand_id = p_demand_id
      AND farmer_id = v_farmer_id
      AND COALESCE(status, 'submitted') = 'submitted'
      AND offer_price = p_offer_price
      AND quantity_offered = p_quantity_offered
      AND created_at >= v_now - INTERVAL '15 seconds'
    ORDER BY created_at DESC
    LIMIT 1;

    IF FOUND THEN
        RETURN to_jsonb(v_existing);
    END IF;

    SELECT full_name, name, phone INTO v_farmer
    FROM public.profiles
    WHERE id = v_farmer_id;

    v_resolved_unit := COALESCE(NULLIF(trim(p_unit), ''), NULLIF(trim(v_demand.unit), ''), 'kg');
    v_resolved_price_unit := COALESCE(NULLIF(trim(p_price_unit), ''), NULLIF(trim(v_demand.price_unit), ''), v_resolved_unit);
    v_resolved_name := COALESCE(NULLIF(trim(p_farmer_name), ''), NULLIF(trim(v_farmer.full_name), ''), NULLIF(trim(v_farmer.name), ''), 'Farmer Partner');
    v_resolved_phone := COALESCE(NULLIF(trim(p_farmer_phone), ''), NULLIF(trim(v_farmer.phone), ''), '');

    INSERT INTO public.demand_offers (
        id, demand_id, farmer_id, farmer_name, farmer_phone,
        offer_price, quantity_offered, unit, price_unit, message, status, created_at
    ) VALUES (
        v_clean_offer_id, p_demand_id, v_farmer_id, v_resolved_name, v_resolved_phone,
        p_offer_price, p_quantity_offered, v_resolved_unit, v_resolved_price_unit,
        COALESCE(p_message, ''), 'submitted', v_now
    )
    RETURNING * INTO v_inserted;

    UPDATE public.buyer_demands SET
        total_offers = COALESCE(total_offers, 0) + 1,
        updated_at = v_now
    WHERE id = p_demand_id;

    RETURN to_jsonb(v_inserted);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.submit_demand_offer_atomic(TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_demand_offer_atomic(TEXT, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- 5. Atomic Reverse Bid RPC (Serializes concurrent bids with FOR UPDATE)
CREATE OR REPLACE FUNCTION public.place_demand_bid_atomic(
    p_demand_id TEXT,
    p_bid_amount NUMERIC,
    p_offer_id TEXT DEFAULT NULL,
    p_farmer_name TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id TEXT := auth.uid()::TEXT;
    v_is_privileged BOOLEAN := false;
    v_demand RECORD;
    v_existing RECORD;
    v_farmer RECORD;
    v_updated_demand RECORD;
    v_now TIMESTAMP WITH TIME ZONE := NOW();
    v_current_low NUMERIC;
    v_step NUMERIC;
    v_dec NUMERIC;
    v_rem_paise BIGINT;
    v_step_paise BIGINT;
    v_clean_offer_id TEXT;
    v_price_unit TEXT;
    v_resolved_name TEXT;
BEGIN
    v_is_privileged := public.is_admin()
        OR (auth.jwt() ->> 'role') = 'service_role'
        OR auth.role() = 'service_role';

    IF v_caller_id IS NULL THEN
        IF v_is_privileged THEN
            RAISE EXCEPTION 'Forbidden: service_role must invoke place_demand_bid_atomic with an authenticated user context (auth.uid) so leading_bidder_id is non-null.';
        END IF;
        RAISE EXCEPTION 'Unauthorized: Authentication required to place a reverse bid.';
    END IF;

    -- Lock buyer_demands row to prevent concurrent reverse-bid race conditions
    SELECT * INTO v_demand
    FROM public.buyer_demands
    WHERE id = p_demand_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Auction demand % not found.', p_demand_id;
    END IF;

    IF COALESCE(v_demand.status, 'open') <> 'open' THEN
        RAISE EXCEPTION 'This procurement tender is no longer accepting bids.';
    END IF;

    IF COALESCE(v_demand.procurement_mode, 'direct_offers') <> 'reverse_auction' THEN
        RAISE EXCEPTION 'This requirement is not a live reverse auction.';
    END IF;

    IF v_demand.ends_at IS NOT NULL AND v_demand.ends_at <= v_now THEN
        RAISE EXCEPTION 'This procurement tender has ended.';
    END IF;

    IF NOT v_is_privileged AND v_demand.buyer_id IS NOT NULL AND v_caller_id = v_demand.buyer_id THEN
        RAISE EXCEPTION 'Security Policy Violation: You cannot bid on your own demand.';
    END IF;

    v_clean_offer_id := NULLIF(trim(COALESCE(p_offer_id, '')), '');
    IF v_clean_offer_id IS NOT NULL THEN
        SELECT * INTO v_existing
        FROM public.demand_offers
        WHERE id = v_clean_offer_id;

        IF FOUND THEN
            IF v_existing.demand_id IS DISTINCT FROM p_demand_id
               OR (NOT v_is_privileged AND v_existing.farmer_id IS DISTINCT FROM v_caller_id) THEN
                RAISE EXCEPTION 'Conflict: Bid ID % already belongs to another submission.', v_clean_offer_id;
            END IF;
            RETURN to_jsonb(v_demand);
        END IF;
    ELSE
        v_clean_offer_id := 'off_' || extract(epoch from clock_timestamp())::bigint || '_' || substr(md5(random()::text), 1, 6);
    END IF;

    v_price_unit := COALESCE(NULLIF(trim(v_demand.price_unit), ''), NULLIF(trim(v_demand.unit), ''), 'Quintal');
    v_current_low := COALESCE(v_demand.current_lowest_bid, v_demand.target_price);
    v_step := COALESCE(NULLIF(v_demand.bid_step, 0), 25);

    IF p_bid_amount IS NULL OR p_bid_amount <= 0 THEN
        RAISE EXCEPTION 'Bid amount must be greater than zero.';
    END IF;

    IF v_current_low IS NOT NULL AND p_bid_amount >= v_current_low THEN
        RAISE EXCEPTION 'Your quote must be lower than the current leading offer of ₹%/%', v_current_low, v_price_unit;
    END IF;

    IF v_current_low IS NOT NULL THEN
        v_dec := v_current_low - p_bid_amount;
        IF v_dec < v_step THEN
            RAISE EXCEPTION 'Your quote must be lower by at least the required step of ₹%/%', v_step, v_price_unit;
        END IF;

        v_step_paise := ROUND(v_step * 100)::BIGINT;
        v_rem_paise := ABS(MOD(ROUND(v_dec * 100)::BIGINT, v_step_paise));
        IF v_rem_paise > 1 AND (v_step_paise - v_rem_paise) > 1 THEN
            RAISE EXCEPTION 'Quotes must be in exact step decrements of ₹%/%', v_step, v_price_unit;
        END IF;
    END IF;

    SELECT full_name, name INTO v_farmer
    FROM public.profiles
    WHERE id = v_caller_id;

    v_resolved_name := COALESCE(NULLIF(trim(p_farmer_name), ''), NULLIF(trim(v_farmer.full_name), ''), NULLIF(trim(v_farmer.name), ''), 'Farmer Partner');

    INSERT INTO public.demand_offers (
        id, demand_id, farmer_id, farmer_name, farmer_phone,
        offer_price, quantity_offered, unit, price_unit, message, status, created_at
    ) VALUES (
        v_clean_offer_id, p_demand_id, v_caller_id, v_resolved_name, '',
        p_bid_amount, COALESCE(v_demand.quantity, 0), COALESCE(NULLIF(trim(v_demand.unit), ''), 'kg'),
        v_price_unit, 'Submitted reverse quote of ₹' || p_bid_amount || '/' || v_price_unit,
        'submitted', v_now
    );

    UPDATE public.buyer_demands SET
        current_lowest_bid = p_bid_amount,
        leading_bidder_id = v_caller_id,
        leading_bidder_name = v_resolved_name,
        total_offers = COALESCE(total_offers, 0) + 1,
        updated_at = v_now
    WHERE id = p_demand_id
    RETURNING * INTO v_updated_demand;

    RETURN to_jsonb(v_updated_demand);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.place_demand_bid_atomic(TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_demand_bid_atomic(TEXT, NUMERIC, TEXT, TEXT) TO authenticated, service_role;

-- 6. Fix Unit Conversion in accept_demand_offer_atomic(p_demand_id, p_offer_id)
CREATE OR REPLACE FUNCTION public.accept_demand_offer_atomic(
    p_demand_id TEXT,
    p_offer_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_demand RECORD;
    v_offer RECORD;
    v_farmer RECORD;
    v_transporter RECORD;
    v_now TIMESTAMP WITH TIME ZONE := NOW();
    v_rfq_expiry TIMESTAMP WITH TIME ZONE := NOW() + INTERVAL '30 minutes';
    v_caller_id TEXT := auth.uid()::TEXT;
    v_is_privileged BOOLEAN := false;
    v_qty NUMERIC;
    v_raw_offer_price NUMERIC;
    v_unit_price NUMERIC;
    v_unit TEXT;
    v_price_unit TEXT;
    v_qty_factor NUMERIC;
    v_price_factor NUMERIC;
    v_total_amt NUMERIC;
    v_buyer_fee NUMERIC;
    v_seller_fee NUMERIC;
    v_platform_fee NUMERIC;
    v_net_seller NUMERIC;
    v_grand_total NUMERIC;
    v_order_id TEXT;
    v_order_num TEXT;
    v_delivery_id TEXT;
    v_delivery_num TEXT;
    v_pickup_location JSONB;
    v_delivery_location JSONB;
BEGIN
    v_is_privileged := public.is_admin()
        OR (auth.jwt() ->> 'role') = 'service_role'
        OR auth.role() = 'service_role';

    IF NOT v_is_privileged AND v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required to accept a demand offer.';
    END IF;

    -- 1. Lock target buyer demand row
    SELECT * INTO v_demand
    FROM public.buyer_demands
    WHERE id = p_demand_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Requirement % not found.', p_demand_id;
    END IF;

    IF NOT v_is_privileged AND v_caller_id IS DISTINCT FROM v_demand.buyer_id THEN
        RAISE EXCEPTION 'Forbidden: Only the buyer who posted this demand or an administrator can accept an offer.';
    END IF;

    IF COALESCE(v_demand.status, 'open') <> 'open' THEN
        RAISE EXCEPTION 'Demand % is already % and can no longer accept offers.',
            COALESCE(v_demand.demand_number, p_demand_id), v_demand.status;
    END IF;

    -- 2. Lock target supplier offer row
    SELECT * INTO v_offer
    FROM public.demand_offers
    WHERE id = p_offer_id AND demand_id = p_demand_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Offer % not found for demand %.', p_offer_id, p_demand_id;
    END IF;

    IF COALESCE(v_offer.status, 'submitted') <> 'submitted' THEN
        RAISE EXCEPTION 'Offer % is already % and cannot be accepted.', p_offer_id, v_offer.status;
    END IF;

    IF v_offer.farmer_id IS NOT NULL AND v_demand.buyer_id IS NOT NULL AND v_offer.farmer_id = v_demand.buyer_id THEN
        RAISE EXCEPTION 'Security Policy Violation: You cannot accept your own supply offer.';
    END IF;

    -- 3. Authoritative quantity, unit-normalized price & 0.25% + 0.25% platform commission math
    v_qty := COALESCE(v_offer.quantity_offered, v_demand.quantity, 0);
    v_raw_offer_price := COALESCE(v_offer.offer_price, 0);

    IF v_qty <= 0 OR v_raw_offer_price <= 0 THEN
        RAISE EXCEPTION 'Invalid offer quantity (%) or unit price (%).', v_qty, v_raw_offer_price;
    END IF;

    v_unit := COALESCE(NULLIF(trim(v_offer.unit), ''), NULLIF(trim(v_demand.unit), ''), 'kg');
    v_price_unit := COALESCE(NULLIF(trim(v_offer.price_unit), ''), NULLIF(trim(v_demand.price_unit), ''), v_unit);

    v_qty_factor := public._agrolnk_unit_kg_factor(v_unit);
    v_price_factor := public._agrolnk_unit_kg_factor(v_price_unit);

    IF v_qty_factor IS NOT NULL AND v_price_factor IS NOT NULL THEN
        -- Normalize both volume and quoted rate via kg so e.g. 500 kg @ ₹2,500/Quintal = ₹12,500 (₹25/kg)
        v_total_amt := ROUND((v_qty * v_qty_factor) * (v_raw_offer_price / v_price_factor), 2);
        v_unit_price := ROUND((v_raw_offer_price / v_price_factor) * v_qty_factor, 2);
    ELSE
        v_unit_price := ROUND(v_raw_offer_price, 2);
        v_total_amt := ROUND(v_qty * v_unit_price, 2);
    END IF;

    v_buyer_fee := ROUND(v_total_amt * 0.0025, 2);
    v_seller_fee := ROUND(v_total_amt * 0.0025, 2);
    v_platform_fee := v_buyer_fee + v_seller_fee;
    v_net_seller := ROUND(v_total_amt - v_seller_fee, 2);
    v_grand_total := ROUND(v_total_amt + v_buyer_fee, 2);

    -- 4. Resolve farmer origin profile for accurate 30-min freight RFQ pickup address
    SELECT * INTO v_farmer
    FROM public.profiles
    WHERE id = v_offer.farmer_id;

    v_pickup_location := jsonb_build_object(
        'state', COALESCE(NULLIF(trim(v_farmer.state), ''), COALESCE(v_demand.delivery_state, '')),
        'district', COALESCE(NULLIF(trim(v_farmer.district), ''), COALESCE(v_demand.delivery_district, '')),
        'address', COALESCE(NULLIF(trim(v_farmer.location), ''), 'Verified Producer Farmgate Hub')
    );

    v_delivery_location := jsonb_build_object(
        'state', COALESCE(v_demand.delivery_state, ''),
        'district', COALESCE(v_demand.delivery_district, ''),
        'pincode', COALESCE(v_demand.delivery_pincode, ''),
        'address', COALESCE(NULLIF(trim(v_demand.delivery_address), ''), NULLIF(trim(v_demand.delivery_district), ''), 'Buyer Delivery Hub')
    );

    -- 5. Generate identifiers
    v_order_id := 'ord_' || extract(epoch from clock_timestamp())::bigint || '_' || substr(md5(random()::text), 1, 8);
    v_order_num := '#AGM-' || floor(1000 + random() * 9000)::int;
    v_delivery_id := 'del_' || extract(epoch from clock_timestamp())::bigint || '_' || substr(md5(random()::text), 1, 8);
    v_delivery_num := '#DLV-' || floor(10000 + random() * 90000)::int;

    -- Enable trusted RPC bypass flag for financial & escrow protection triggers
    PERFORM set_config('agrolnk.trusted_rpc', 'true', true);

    -- 6. Insert Order in awaiting_freight_quote (never pre-placed with pending escrow)
    INSERT INTO public.orders (
        id, order_number, listing_id, auction_id,
        buyer_id, buyer_name, farmer_id, farmer_name,
        commodity, variety, grade, quantity, unit,
        price_per_unit, total_amount,
        buyer_fee_amount, seller_fee_amount, platform_commission_amount, net_seller_amount,
        freight_amount, freight_fee_amount, grand_total_amount, rfq_expires_at,
        delivery_location, state, district,
        escrow_status, settlement_status, status, created_at, updated_at
    ) VALUES (
        v_order_id, v_order_num, NULL, NULL,
        v_demand.buyer_id, COALESCE(NULLIF(trim(v_demand.buyer_name), ''), 'Buyer Partner'),
        v_offer.farmer_id, COALESCE(NULLIF(trim(v_offer.farmer_name), ''), NULLIF(trim(v_farmer.full_name), ''), NULLIF(trim(v_farmer.name), ''), 'Farmer Partner'),
        v_demand.commodity, COALESCE(v_demand.variety, 'None'), COALESCE(v_demand.grade, 'A'),
        v_qty, v_unit, v_unit_price, v_total_amt,
        v_buyer_fee, v_seller_fee, v_platform_fee, v_net_seller,
        0, 0, v_grand_total, v_rfq_expiry,
        v_delivery_location, COALESCE(v_demand.delivery_state, ''), COALESCE(v_demand.delivery_district, ''),
        'awaiting_freight_quote', 'pending_deposit', 'awaiting_freight_quote', v_now, v_now
    );

    -- 7. Insert linked 30-Minute Competitive Freight RFQ in public.deliveries
    INSERT INTO public.deliveries (
        id, delivery_number, order_id, order_number,
        farmer_id, farmer_name, buyer_id, buyer_name,
        commodity, grade, variety, quantity, unit,
        pickup_location, delivery_location, estimated_distance_km, freight_amount,
        status, freight_escrow_status, rfq_expires_at, freight_quotes,
        freight_payer_id, freight_payer_role,
        pickup_otp, delivery_otp, created_at, updated_at
    ) VALUES (
        v_delivery_id, v_delivery_num, v_order_id, v_order_num,
        v_offer.farmer_id, COALESCE(NULLIF(trim(v_offer.farmer_name), ''), 'Farmer Partner'),
        v_demand.buyer_id, COALESCE(NULLIF(trim(v_demand.buyer_name), ''), 'Buyer Partner'),
        v_demand.commodity, COALESCE(v_demand.grade, 'A'), COALESCE(v_demand.variety, 'None'),
        v_qty, v_unit,
        v_pickup_location, v_delivery_location, NULL, NULL,
        'transport_requested', 'unfunded', v_rfq_expiry, '[]'::jsonb,
        v_demand.buyer_id, 'buyer',
        floor(1000 + random() * 9000)::text,
        floor(1000 + random() * 9000)::text,
        v_now, v_now
    );

    -- 8. Atomically accept winning offer, close competing offers, and mark demand awarded
    UPDATE public.demand_offers SET
        status = 'accepted'
    WHERE id = v_offer.id;

    UPDATE public.demand_offers SET
        status = 'rejected'
    WHERE demand_id = p_demand_id
      AND id <> v_offer.id
      AND COALESCE(status, 'submitted') = 'submitted';

    UPDATE public.buyer_demands SET
        status = 'awarded',
        updated_at = v_now
    WHERE id = p_demand_id;

    PERFORM set_config('agrolnk.trusted_rpc', 'false', true);

    -- 9. Broadcast 30-Minute Freight RFQ notifications to all verified transporters
    FOR v_transporter IN
        SELECT id FROM public.profiles WHERE role = 'transporter'
    LOOP
        INSERT INTO public.notifications (
            id, recipient_id, recipient_role, title, message, type, link, is_read, created_at
        ) VALUES (
            'notif_' || extract(epoch from clock_timestamp())::bigint || '_' || substr(md5(random()::text || v_transporter.id), 1, 8),
            v_transporter.id,
            'transporter',
            'New 30-Min Freight RFQ: ' || v_demand.commodity,
            'Quote requested for ' || v_qty || ' ' || v_unit || ' from ' || COALESCE(NULLIF(trim(v_pickup_location->>'district'), ''), 'Origin') || ', ' || COALESCE(v_pickup_location->>'state', '') || ' to ' || COALESCE(NULLIF(trim(v_demand.delivery_district), ''), 'Destination') || ', ' || COALESCE(v_demand.delivery_state, '') || '. Lowest bid wins!',
            'delivery',
            '/transporter-dashboard',
            false,
            v_now
        );
    END LOOP;

    -- 10. Notify winning Farmer that supply quote was accepted & freight RFQ is live
    IF v_offer.farmer_id IS NOT NULL THEN
        INSERT INTO public.notifications (
            id, recipient_id, recipient_role, title, message, type, link, is_read, created_at
        ) VALUES (
            'notif_' || extract(epoch from clock_timestamp())::bigint || '_' || substr(md5(random()::text || v_offer.farmer_id), 1, 8),
            v_offer.farmer_id,
            'farmer',
            'Demand Offer Accepted (' || v_order_num || ')',
            'Your offer of ₹' || v_unit_price || '/' || v_unit || ' for ' || v_qty || ' ' || v_unit || ' ' || v_demand.commodity || ' was accepted! Freight quotes are being collected before buyer escrow funding.',
            'order',
            '/farmer-orders',
            false,
            v_now
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'id', v_order_id,
        'order_id', v_order_id,
        'order_number', v_order_num,
        'delivery_id', v_delivery_id,
        'delivery_number', v_delivery_num,
        'demand_id', p_demand_id,
        'offer_id', v_offer.id,
        'buyer_id', v_demand.buyer_id,
        'buyer_name', COALESCE(NULLIF(trim(v_demand.buyer_name), ''), 'Buyer Partner'),
        'farmer_id', v_offer.farmer_id,
        'farmer_name', COALESCE(NULLIF(trim(v_offer.farmer_name), ''), 'Farmer Partner'),
        'commodity', v_demand.commodity,
        'variety', COALESCE(v_demand.variety, 'None'),
        'grade', COALESCE(v_demand.grade, 'A'),
        'quantity', v_qty,
        'unit', v_unit,
        'price_unit', v_price_unit,
        'price_per_unit', v_unit_price,
        'total_amount', v_total_amt,
        'buyer_fee_amount', v_buyer_fee,
        'seller_fee_amount', v_seller_fee,
        'platform_commission_amount', v_platform_fee,
        'net_seller_amount', v_net_seller,
        'freight_amount', 0,
        'freight_fee_amount', 0,
        'grand_total_amount', v_grand_total,
        'rfq_expires_at', v_rfq_expiry,
        'state', COALESCE(v_demand.delivery_state, ''),
        'district', COALESCE(v_demand.delivery_district, ''),
        'escrow_status', 'awaiting_freight_quote',
        'status', 'awaiting_freight_quote',
        'created_at', v_now,
        'updated_at', v_now
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_demand_offer_atomic(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_demand_offer_atomic(TEXT, TEXT) TO authenticated, service_role;
