-- ============================================================================
-- AGROWLINK SECURITY & ATOMICITY REMEDIATION MIGRATION (P1 Buyer 20% Margin Deposit)
-- Issue: Buyer 20% margin deposit updated financing_requests and orders from the
--        client after Razorpay capture, crashing against PostgreSQL triggers and
--        leaving captured payments unrecorded.
-- Fixes:
--   1. Adds public.record_buyer_margin_deposit_atomic() restricted strictly to
--      service_role (called by razorpay-route verify_payment after signature,
--      capture, order binding, buyer ownership, and margin amount verification).
--   2. Atomically updates public.financing_requests (margin_paid, margin_paid_at,
--      payment_id) AND any linked public.orders row (escrow_status = 'funded')
--      inside a single PostgreSQL transaction, without altering loan lifecycle
--      status or unrelated financial/liquidity fields.
--   3. Guarantees idempotent replay for the same payment_id and rejects
--      conflicting payment IDs or mismatched order ownership.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_buyer_margin_deposit_atomic(
    p_loan_id TEXT,
    p_payment_id TEXT,
    p_paid_amount NUMERIC DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_is_service_role BOOLEAN := (
        (auth.jwt() ->> 'role') = 'service_role'
        OR auth.role() = 'service_role'
    );
    v_loan RECORD;
    v_order RECORD;
    v_sanctioned NUMERIC;
    v_expected_margin NUMERIC;
    v_clean_payment_id TEXT := TRIM(COALESCE(p_payment_id, ''));
    v_now TIMESTAMP WITH TIME ZONE := NOW();
    v_order_updated BOOLEAN := FALSE;
BEGIN
    IF NOT v_is_service_role THEN
        RAISE EXCEPTION 'Forbidden: Margin deposit settlement can only be recorded by the verified server payment gateway.';
    END IF;

    IF v_clean_payment_id = '' THEN
        RAISE EXCEPTION 'A verified Razorpay payment ID is required to record margin deposit.';
    END IF;

    SELECT * INTO v_loan
    FROM public.financing_requests
    WHERE id::TEXT = p_loan_id OR request_number = p_loan_id OR request_number = '#' || REPLACE(p_loan_id, '#', '')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financing request % not found.', p_loan_id;
    END IF;

    -- Prevent cross-loan payment_id replay
    IF EXISTS (
        SELECT 1
        FROM public.financing_requests
        WHERE payment_id = v_clean_payment_id
          AND id <> v_loan.id
    ) THEN
        RAISE EXCEPTION 'Duplicate Payment ID: % has already been applied to another financing request.', v_clean_payment_id;
    END IF;

    -- Idempotent replay for the exact same payment_id
    IF COALESCE(v_loan.margin_paid, false) = true AND v_loan.payment_id = v_clean_payment_id THEN
        RETURN jsonb_build_object(
            'success', true,
            'idempotent', true,
            'marginUpdated', true,
            'loan_id', v_loan.id,
            'order_id', v_loan.order_id,
            'payment_id', v_clean_payment_id
        );
    END IF;

    -- Reject a different payment_id after margin was already paid
    IF COALESCE(v_loan.margin_paid, false) = true THEN
        RAISE EXCEPTION 'Duplicate Margin Deposit: Loan % already has a verified margin payment.', COALESCE(v_loan.request_number, v_loan.id);
    END IF;

    -- Verify server-authoritative margin calculation
    v_sanctioned := COALESCE(NULLIF(v_loan.approved_amount, 0), NULLIF(v_loan.offered_amount, 0), v_loan.requested_amount, 0);
    v_expected_margin := GREATEST(0, ROUND((COALESCE(v_loan.transaction_value, 0) - v_sanctioned)::NUMERIC, 2));
    IF v_expected_margin <= 0 THEN
        RAISE EXCEPTION 'Invalid margin deposit configuration on financing request %.', COALESCE(v_loan.request_number, v_loan.id);
    END IF;

    IF p_paid_amount IS NOT NULL AND p_paid_amount < (v_expected_margin - 0.02) THEN
        RAISE EXCEPTION 'Insufficient Margin Deposit: Expected ₹%, received ₹%.', v_expected_margin, p_paid_amount;
    END IF;

    PERFORM set_config('agrolnk.trusted_rpc', 'true', true);

    -- Preserve loan lifecycle status and unrelated financial fields
    UPDATE public.financing_requests SET
        margin_paid = true,
        margin_paid_at = COALESCE(margin_paid_at, v_now),
        payment_id = v_clean_payment_id,
        review_notes = COALESCE(NULLIF(TRIM(p_notes), ''), review_notes, 'Buyer 20% margin deposit verified (Payment ID: ' || v_clean_payment_id || ').'),
        updated_at = v_now
    WHERE id = v_loan.id;

    -- Atomically fund linked order if associated and buyer-verified
    IF (v_loan.order_id IS NOT NULL AND TRIM(v_loan.order_id) <> '')
       OR (v_loan.order_number IS NOT NULL AND TRIM(v_loan.order_number) <> '') THEN
        SELECT * INTO v_order
        FROM public.orders
        WHERE (v_loan.order_id IS NOT NULL AND id = v_loan.order_id)
           OR (v_loan.order_number IS NOT NULL AND order_number = v_loan.order_number)
        LIMIT 1
        FOR UPDATE;

        IF FOUND THEN
            IF v_order.buyer_id IS NOT NULL
               AND v_loan.applicant_id IS NOT NULL
               AND v_order.buyer_id <> v_loan.applicant_id THEN
                RAISE EXCEPTION 'Order Ownership Mismatch: Linked order % does not belong to financing applicant.', COALESCE(v_order.order_number, v_order.id);
            END IF;

            UPDATE public.orders SET
                escrow_status = CASE
                    WHEN COALESCE(escrow_status, '') IN ('released', 'refunded') THEN escrow_status
                    ELSE 'funded'
                END,
                payment_id = COALESCE(payment_id, v_clean_payment_id),
                payment_mode = COALESCE(payment_mode, 'trade_credit'),
                status = CASE
                    WHEN COALESCE(status, '') IN ('', 'pending') THEN 'order_placed'
                    ELSE status
                END,
                updated_at = v_now
            WHERE id = v_order.id;

            v_order_updated := TRUE;
        END IF;
    END IF;

    PERFORM set_config('agrolnk.trusted_rpc', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'idempotent', false,
        'marginUpdated', true,
        'orderUpdated', v_order_updated,
        'loan_id', v_loan.id,
        'order_id', COALESCE(v_order.id, v_loan.order_id),
        'payment_id', v_clean_payment_id,
        'margin_amount', v_expected_margin
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_buyer_margin_deposit_atomic(TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_buyer_margin_deposit_atomic(TEXT, TEXT, NUMERIC, TEXT) TO service_role;
