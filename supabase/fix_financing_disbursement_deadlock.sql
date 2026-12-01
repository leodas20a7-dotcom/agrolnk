-- ============================================================================
-- AGROWLINK WORKFLOW & SECURITY REMEDIATION MIGRATION (P1 Disbursement Deadlock)
-- Issue: accept_financier_offer_atomic() set status = 'approved' instead of
--        'borrower_accepted', deadlocking Step 3 disbursement in Financier UI
--        and making undisbursed 'approved' loans appear active/repayable.
-- Fixes:
--   1. accept_financier_offer_atomic() now transitions strictly from
--      'offer_received' (with an assigned financier_id) to 'borrower_accepted'.
--   2. disburse_loan_atomic() preserves P0 #5 applicant & financier KYC checks,
--      enforces status IN ('borrower_accepted', 'approved'), and blocks duplicate
--      disbursement (disbursed_at IS NOT NULL / escrow_funded = true / duplicate payment_id).
--   3. repay_loan_atomic() preserves P0 #3 service_role hardening and rejects
--      undisbursed 'approved' loans (disbursed_at IS NULL AND escrow_funded = false).
-- ============================================================================

-- Optional Read-Only Inspection Query (Run manually BEFORE any backfill):
-- SELECT id, request_number, status, financier_id, borrower_accepted_at,
--        disbursed_at, escrow_funded, margin_paid, payment_id
-- FROM public.financing_requests
-- WHERE status = 'approved';

-- Step 2: Borrower accepts Term-Sheet Offer -> sets 'borrower_accepted'
CREATE OR REPLACE FUNCTION public.accept_financier_offer_atomic(
    p_request_id TEXT,
    p_notes TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id TEXT := auth.uid()::TEXT;
    v_req RECORD;
    v_now TIMESTAMP WITH TIME ZONE := NOW();
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_req
    FROM public.financing_requests
    WHERE id::TEXT = p_request_id OR request_number = p_request_id OR request_number = '#' || REPLACE(p_request_id, '#', '')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financing request % not found.', p_request_id;
    END IF;

    IF NOT (public.is_admin() OR v_caller_id = v_req.applicant_id) THEN
        RAISE EXCEPTION 'Forbidden: Only the borrowing applicant can accept this financing offer.';
    END IF;

    IF COALESCE(v_req.status, '') <> 'offer_received' AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Invalid State: Financing request % must have an active offer (offer_received) before acceptance (current status: %).',
            COALESCE(v_req.request_number, v_req.id), COALESCE(v_req.status, 'unknown');
    END IF;

    IF (v_req.financier_id IS NULL OR TRIM(v_req.financier_id) = '') AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Invalid State: No financial institution offer is assigned to request %.',
            COALESCE(v_req.request_number, v_req.id);
    END IF;

    PERFORM set_config('agrolnk.trusted_rpc', 'true', true);

    UPDATE public.financing_requests SET
        status = 'borrower_accepted',
        borrower_accepted_at = COALESCE(borrower_accepted_at, v_now),
        offer_notes = COALESCE(NULLIF(TRIM(p_notes), ''), 'Borrower accepted terms. Ready for escrow disbursement.'),
        updated_at = v_now
    WHERE id = v_req.id;

    PERFORM set_config('agrolnk.trusted_rpc', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'id', v_req.id,
        'request_number', v_req.request_number,
        'status', 'borrower_accepted'
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_financier_offer_atomic(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_financier_offer_atomic(TEXT, TEXT) TO authenticated, service_role;

-- Step 3: Accepted Financier disburses loan (preserves P0 #5 KYC checks + blocks duplicate disbursement)
CREATE OR REPLACE FUNCTION public.disburse_loan_atomic(
    p_request_id TEXT,
    p_approved_amount NUMERIC,
    p_payment_id TEXT DEFAULT NULL,
    p_bank_utr TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id TEXT := auth.uid()::TEXT;
    v_fin RECORD;
    v_req RECORD;
    v_applicant_kyc TEXT;
    v_pool JSONB;
    v_avail NUMERIC;
    v_deployed NUMERIC;
    v_committed NUMERIC;
    v_disb_amount NUMERIC;
    v_clean_payment_id TEXT := NULLIF(TRIM(COALESCE(p_payment_id, '')), '');
    v_now TIMESTAMP WITH TIME ZONE := NOW();
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_req
    FROM public.financing_requests
    WHERE id::TEXT = p_request_id OR request_number = p_request_id OR request_number = '#' || REPLACE(p_request_id, '#', '')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financing request % not found.', p_request_id;
    END IF;

    -- Prevent duplicate disbursement or disbursement from invalid/terminal states
    IF COALESCE(v_req.status, '') IN ('disbursed', 'repaid', 'settled', 'closed')
       OR v_req.disbursed_at IS NOT NULL
       OR COALESCE(v_req.escrow_funded, false) = true THEN
        RAISE EXCEPTION 'Duplicate Disbursement Blocked: Loan % has already been disbursed/funded.',
            COALESCE(v_req.request_number, v_req.id);
    END IF;

    IF COALESCE(v_req.status, '') NOT IN ('borrower_accepted', 'approved') AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Invalid State: Loan % must be accepted by the borrower before disbursement (current status: %).',
            COALESCE(v_req.request_number, v_req.id), COALESCE(v_req.status, 'unknown');
    END IF;

    IF v_clean_payment_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.financing_requests
        WHERE payment_id = v_clean_payment_id AND id <> v_req.id
    ) THEN
        RAISE EXCEPTION 'Duplicate Payment ID: % has already been applied to another financing request.', v_clean_payment_id;
    END IF;

    SELECT * INTO v_fin
    FROM public.profiles
    WHERE id = COALESCE(v_req.financier_id, v_caller_id)
    FOR UPDATE;

    IF NOT FOUND OR (v_fin.id <> v_caller_id AND NOT public.is_admin()) THEN
        RAISE EXCEPTION 'Forbidden: Only the assigned financial institution can disburse this loan.';
    END IF;

    IF COALESCE(LOWER(TRIM(v_fin.kyc_status)), 'pending') <> 'verified' AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden: Institutional KYC verification is required before disbursing capital.';
    END IF;

    IF NOT public.is_admin() THEN
        IF v_req.applicant_id IS NULL OR TRIM(v_req.applicant_id) = '' THEN
            RAISE EXCEPTION 'Forbidden: Financing request has no verified applicant profile.';
        END IF;

        SELECT kyc_status INTO v_applicant_kyc
        FROM public.profiles
        WHERE id = v_req.applicant_id;

        IF COALESCE(LOWER(TRIM(v_applicant_kyc)), 'pending') <> 'verified' THEN
            RAISE EXCEPTION 'Forbidden: Applicant KYC must be verified by Admin before disbursing loan capital.';
        END IF;
    END IF;

    v_disb_amount := COALESCE(NULLIF(p_approved_amount, 0), v_req.approved_amount, v_req.offered_amount, v_req.requested_amount, 0);
    IF COALESCE(v_disb_amount, 0) <= 0 THEN
        RAISE EXCEPTION 'Invalid disbursement amount.';
    END IF;

    v_pool := COALESCE(v_fin.meta -> 'liquidity_pool', '{}'::jsonb);
    v_avail := COALESCE((v_pool ->> 'availableLiquidity')::NUMERIC, 0);
    v_deployed := COALESCE((v_pool ->> 'deployedLiquidity')::NUMERIC, 0);
    v_committed := COALESCE((v_pool ->> 'totalCommitted')::NUMERIC, 0);

    IF v_avail < v_disb_amount AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Insufficient Lending Balance: Available ₹%, required ₹%.', v_avail, v_disb_amount;
    END IF;

    v_pool := v_pool || jsonb_build_object(
        'availableLiquidity', GREATEST(0, v_avail - v_disb_amount),
        'deployedLiquidity', v_deployed + v_disb_amount,
        'utilizationRate', CASE WHEN v_committed > 0 THEN ROUND(((v_deployed + v_disb_amount) / v_committed) * 100) ELSE 0 END
    );

    PERFORM set_config('agrolnk.trusted_rpc', 'true', true);

    UPDATE public.profiles SET
        meta = COALESCE(v_fin.meta, '{}'::jsonb) || jsonb_build_object('liquidity_pool', v_pool),
        updated_at = v_now
    WHERE id = v_fin.id;

    UPDATE public.financing_requests SET
        status = 'disbursed',
        approved_amount = v_disb_amount,
        escrow_funded = true,
        disbursed_at = v_now,
        payment_id = COALESCE(v_clean_payment_id, payment_id),
        bank_utr = COALESCE(NULLIF(TRIM(p_bank_utr), ''), bank_utr),
        financier_id = v_fin.id,
        financier_name = COALESCE(NULLIF(TRIM(v_fin.company_name), ''), v_fin.name, 'Financial Institution'),
        financier_email = v_fin.email,
        updated_at = v_now
    WHERE id = v_req.id
      AND disbursed_at IS NULL;

    PERFORM set_config('agrolnk.trusted_rpc', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'id', v_req.id,
        'request_number', v_req.request_number,
        'status', 'disbursed',
        'approved_amount', v_disb_amount,
        'liquidity_pool', v_pool
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.disburse_loan_atomic(TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disburse_loan_atomic(TEXT, NUMERIC, TEXT, TEXT) TO authenticated, service_role;

-- Step 4: Harden repay_loan_atomic so undisbursed 'approved' loans cannot be repaid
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

    IF COALESCE(v_req.status, '') IN ('repaid', 'settled', 'closed') THEN
        RAISE EXCEPTION 'Duplicate Repayment Blocked: Loan % is already in % status.', COALESCE(v_req.request_number, v_req.id), v_req.status;
    END IF;

    IF COALESCE(v_req.status, '') NOT IN ('approved', 'disbursed', 'escrow_secured', 'active') THEN
        RAISE EXCEPTION 'Invalid Loan State: Loan % cannot be repaid while status is %.', COALESCE(v_req.request_number, v_req.id), COALESCE(v_req.status, 'unknown');
    END IF;

    -- Reject unfunded/undisbursed 'approved' records (preserve historical 'approved' rows only when actually disbursed/funded)
    IF COALESCE(v_req.status, '') = 'approved'
       AND v_req.disbursed_at IS NULL
       AND COALESCE(v_req.escrow_funded, false) = false THEN
        RAISE EXCEPTION 'Invalid Loan State: Loan % has not been disbursed yet.', COALESCE(v_req.request_number, v_req.id);
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.financing_requests
        WHERE repayment_transaction_id = v_clean_txn_id
          AND id <> v_req.id
    ) THEN
        RAISE EXCEPTION 'Duplicate Transaction ID: Payment reference % has already been applied to another loan.', v_clean_txn_id;
    END IF;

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
