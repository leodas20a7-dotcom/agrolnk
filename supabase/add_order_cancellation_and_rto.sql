-- ============================================================================
-- AGROWLINK: MID-WAY ORDER CANCELLATION, RETURN-TO-ORIGIN (RTO) & REFUND AUDIT
-- Idempotent migration: safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

-- 1. Extend public.deliveries status check constraint to support 'cancelled' & 'returning_to_origin'
ALTER TABLE IF EXISTS public.deliveries
    DROP CONSTRAINT IF EXISTS deliveries_status_check;

ALTER TABLE IF EXISTS public.deliveries
    ADD CONSTRAINT deliveries_status_check
    CHECK (status IN (
        'transport_requested',
        'price_offered',
        'assigned',
        'picked_up',
        'dispatched',
        'in_transit',
        'returning_to_origin',
        'delivered',
        'completed',
        'cancelled'
    ));

-- Add cancellation & compensation metadata on public.deliveries
ALTER TABLE IF EXISTS public.deliveries
    ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
    ADD COLUMN IF NOT EXISTS cancelled_after_driver_assigned BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS driver_compensation_amount NUMERIC DEFAULT 0;

-- 2. Extend public.orders escrow_status check constraint to support 'refund_pending' & 'partial_refund'
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    SELECT c.conname INTO v_conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'orders'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%escrow_status%';

    IF v_conname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS %I', v_conname);
    END IF;
END $$;

ALTER TABLE IF EXISTS public.orders
    ADD CONSTRAINT orders_escrow_status_check
    CHECK (escrow_status IN (
        'pending',
        'awaiting_freight_quote',
        'funded',
        'escrow_secured',
        'escrow_locked',
        'locked',
        'held',
        'released',
        'refund_pending',
        'partial_refund',
        'refunded'
    ));

-- 3. Add cancellation, refund UTR, driver compensation & RTO columns on public.orders
ALTER TABLE IF EXISTS public.orders
    ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
    ADD COLUMN IF NOT EXISTS cancelled_by TEXT,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS refund_utr TEXT,
    ADD COLUMN IF NOT EXISTS refund_amount NUMERIC,
    ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS driver_compensation_amount NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS rto_requested BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS rto_reason TEXT,
    ADD COLUMN IF NOT EXISTS rto_approved_at TIMESTAMP WITH TIME ZONE;
