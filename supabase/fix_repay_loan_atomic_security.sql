-- ============================================================================
-- AGROWLINK SECURITY REMEDIATION MIGRATION (P0 Issue #3)
-- Issue: repay_loan_atomic() RPC trusted unverified client amounts & txn IDs
--        and was callable directly by authenticated borrowers.
-- Fixes:
--   1. Restricts EXECUTE on public.repay_loan_atomic() strictly to service_role
--      (invoked exclusively by the razorpay-route Edge Function after gateway
--      signature, capture, order, and amount verification).
--   2. Enforces service_role authorization inside the function body.
--   3. Validates active repayable loan state and blocks duplicate / replayed
--      repayment_transaction_id values.
--   4. Computes principal, interest, and financier liquidity pool replenishment
--      authoritatively from public.financing_requests on the server.
--   5. Preserves existing e-NWR collateral lien release triggers.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.repay_loan_atomic(
    p_request_id TEXT,
    p_amount NUMERIC,
    p_principal NUMERIC,
    p_interest NUMERIC,
    p_txn_id TEXT,
    p_method TEXT DEFAULT 'razorpay',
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
    v_req RECORD;
    v_fin RECORD;
    v_pool JSONB;
    v_avail NUMERIC;
    v_deployed NUMERIC;
    v_committed NUMERIC;
    v_principal NUMERIC;
    v_tenure_days NUMERIC;
    v_monthly_rate NUMERIC;
    v_interest NUMERIC;
    v_expected_total NUMERIC;
    v_clean_txn_id TEXT := TRIM(COALESCE(p_txn_id, ''));
    v_now TIMESTAMP WITH TIME ZONE := NOW();
BEGIN
    IF NOT v_is_service_role THEN
        RAISE EXCEPTION 'Forbidden: Loan repayment settlement can only be executed by the verified server payment gateway.';
    END IF;

    IF v_clean_txn_id = '' THEN
        RAISE EXCEPTION 'A verified payment transaction reference is required to record loan repayment.';
    END IF;

    SELECT * INTO v_req
    FROM public.financing_requests
    WHERE id::TEXT = p_request_id OR request_number = p_request_id OR request_number = '#' || REPLACE(p_request_id, '#', '')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financing request % not found.', p_request_id;
    END IF;

    -- Prevent duplicate settlement or replay on terminal/invalid loan states
    IF COALESCE(v_req.status, '') IN ('repaid', 'settled', 'closed') THEN
        RAISE EXCEPTION 'Duplicate Repayment Blocked: Loan % is already in % status.', COALESCE(v_req.request_number, v_req.id), v_req.status;
    END IF;

    IF COALESCE(v_req.status, '') NOT IN ('approved', 'disbursed', 'escrow_secured', 'active') THEN
        RAISE EXCEPTION 'Invalid Loan State: Loan % cannot be repaid while status is %.', COALESCE(v_req.request_number, v_req.id), COALESCE(v_req.status, 'unknown');
    END IF;

    -- Prevent transaction ID replay across different loans
    IF EXISTS (
        SELECT 1
        FROM public.financing_requests
        WHERE repayment_transaction_id = v_clean_txn_id
          AND id <> v_req.id
    ) THEN
        RAISE EXCEPTION 'Duplicate Transaction ID: Payment reference % has already been applied to another loan.', v_clean_txn_id;
    END IF;

    -- Server-authoritative principal, interest, and total due calculation (matches Edge Function & UI)
    v_principal := COALESCE(NULLIF(v_req.approved_amount, 0), NULLIF(v_req.offered_amount, 0), v_req.requested_amount, 0);
    IF COALESCE(v_principal, 0) <= 0 THEN
        RAISE EXCEPTION 'Invalid loan principal amount on record.';
    END IF;

    v_tenure_days := COALESCE(
        NULLIF(v_req.tenor_days, 0),
        CASE WHEN v_req.repayment_option = '60_day_extended' THEN 60 ELSE 30 END
    );
    v_monthly_rate := CASE
        WHEN COALESCE(v_req.interest_rate, 0) > 0 THEN (v_req.interest_rate / 100.0)
        ELSE 0.012
    END;
    v_interest := ROUND(v_principal * v_monthly_rate * (v_tenure_days / 30.0));
    v_expected_total := v_principal + v_interest;

    IF COALESCE(p_amount, 0) < (v_expected_total - 2) THEN
        RAISE EXCEPTION 'Insufficient Repayment Amount: Expected at least ₹%, received ₹%.', v_expected_total, COALESCE(p_amount, 0);
    END IF;

    PERFORM set_config('agrolnk.trusted_rpc', 'true', true);

    UPDATE public.financing_requests SET
        status = 'repaid',
        repaid_at = v_now,
        repayment_method = COALESCE(NULLIF(TRIM(p_method), ''), 'razorpay'),
        repayment_transaction_id = v_clean_txn_id,
        repayment_amount = p_amount,
        repayment_principal = v_principal,
        repayment_interest = v_interest,
        repayment_notes = COALESCE(NULLIF(TRIM(p_notes), ''), 'Verified Razorpay loan settlement.'),
        updated_at = v_now
    WHERE id = v_req.id;

    IF v_req.financier_id IS NOT NULL THEN
        SELECT * INTO v_fin
        FROM public.profiles
        WHERE id = v_req.financier_id
        FOR UPDATE;

        IF FOUND THEN
            v_pool := COALESCE(v_fin.meta -> 'liquidity_pool', '{}'::jsonb);
            v_avail := COALESCE((v_pool ->> 'availableLiquidity')::NUMERIC, 0) + v_principal;
            v_deployed := GREATEST(0, COALESCE((v_pool ->> 'deployedLiquidity')::NUMERIC, 0) - v_principal);
            v_committed := COALESCE((v_pool ->> 'totalCommitted')::NUMERIC, 0);

            v_pool := v_pool || jsonb_build_object(
                'availableLiquidity', v_avail,
                'deployedLiquidity', v_deployed,
                'utilizationRate', CASE WHEN v_committed > 0 THEN ROUND((v_deployed / v_committed) * 100) ELSE 0 END
            );

            UPDATE public.profiles SET
                meta = COALESCE(v_fin.meta, '{}'::jsonb) || jsonb_build_object('liquidity_pool', v_pool),
                updated_at = v_now
            WHERE id = v_fin.id;
        END IF;
    END IF;

    PERFORM set_config('agrolnk.trusted_rpc', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'id', v_req.id,
        'request_number', v_req.request_number,
        'status', 'repaid',
        'repayment_transaction_id', v_clean_txn_id,
        'repayment_principal', v_principal,
        'repayment_interest', v_interest,
        'repayment_amount', p_amount
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.repay_loan_atomic(TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repay_loan_atomic(TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO service_role;
