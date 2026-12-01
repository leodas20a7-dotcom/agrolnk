-- ============================================================================
-- AGROWLINK SECURITY REMEDIATION MIGRATION (P0 Issue #5)
-- Issue: financing.js hardcoded applicantKycStatus = 'verified' and backend
--        financing RPCs did not enforce applicant KYC verification.
-- Fixes:
--   1. Adds public.get_applicant_kyc_statuses(TEXT[]) returning ONLY (id, kyc_status)
--      with strict caller authorization (Admin, self, or Verified Financier for
--      applicants who actually have pending/assigned financing_requests) to
--      prevent arbitrary user-ID enumeration and avoid exposing profile PII.
--   2. Updates submit_financier_offer_atomic() and disburse_loan_atomic() to
--      fail closed unless the applicant's profiles.kyc_status = 'verified'
--      (unless executed by Admin).
--   3. Preserves unverified borrowers' ability to submit pending financing
--      requests (which remain gated until KYC is verified) and preserves all
--      historical records and existing RPC signatures/return shapes.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_applicant_kyc_statuses(
    p_applicant_ids TEXT[]
) RETURNS TABLE (
    id TEXT,
    kyc_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id TEXT := auth.uid()::TEXT;
    v_is_admin BOOLEAN := public.is_admin();
    v_is_verified_financier BOOLEAN := public.is_verified_financier();
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required.';
    END IF;

    IF p_applicant_ids IS NULL OR COALESCE(array_length(p_applicant_ids, 1), 0) = 0 THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        p.id::TEXT AS id,
        COALESCE(NULLIF(LOWER(TRIM(p.kyc_status)), ''), 'pending')::TEXT AS kyc_status
    FROM public.profiles p
    WHERE p.id = ANY(p_applicant_ids)
      AND (
          v_is_admin
          OR p.id = v_caller_id
          OR (
              v_is_verified_financier
              AND EXISTS (
                  SELECT 1
                  FROM public.financing_requests fr
                  WHERE fr.applicant_id = p.id
                    AND (
                        fr.financier_id = v_caller_id
                        OR fr.status IN ('pending', 'under_review')
                    )
              )
          )
      );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_applicant_kyc_statuses(TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_applicant_kyc_statuses(TEXT[]) TO authenticated, service_role;

-- Step 1: Verified Financier submits Term-Sheet Offer (enforces BOTH Financier & Applicant KYC)
CREATE OR REPLACE FUNCTION public.submit_financier_offer_atomic(
    p_request_id TEXT,
    p_offered_amount NUMERIC,
    p_interest_rate NUMERIC DEFAULT 0.85,
    p_tenor_days NUMERIC DEFAULT 30,
    p_notes TEXT DEFAULT NULL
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
    v_now TIMESTAMP WITH TIME ZONE := NOW();
    v_clean_notes TEXT;
    v_structured_json TEXT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required.';
    END IF;

    SELECT * INTO v_fin
    FROM public.profiles
    WHERE id = v_caller_id;

    IF NOT FOUND OR (v_fin.role <> 'financier' AND NOT public.is_admin()) THEN
        RAISE EXCEPTION 'Forbidden: Only financial institutions can submit underwriting offers.';
    END IF;

    IF COALESCE(LOWER(TRIM(v_fin.kyc_status)), 'pending') <> 'verified' AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Forbidden: Your financial institution must be KYC-verified by Admin before quoting loans.';
    END IF;

    SELECT * INTO v_req
    FROM public.financing_requests
    WHERE id::TEXT = p_request_id OR request_number = p_request_id OR request_number = '#' || REPLACE(p_request_id, '#', '')
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Financing request % not found.', p_request_id;
    END IF;

    IF NOT public.is_admin() THEN
        IF v_req.applicant_id IS NULL OR TRIM(v_req.applicant_id) = '' THEN
            RAISE EXCEPTION 'Forbidden: Financing request has no verified applicant profile.';
        END IF;

        SELECT kyc_status INTO v_applicant_kyc
        FROM public.profiles
        WHERE id = v_req.applicant_id;

        IF COALESCE(LOWER(TRIM(v_applicant_kyc)), 'pending') <> 'verified' THEN
            RAISE EXCEPTION 'Forbidden: Applicant KYC must be verified by Admin before a loan offer can be issued.';
        END IF;
    END IF;

    v_clean_notes := COALESCE(NULLIF(TRIM(p_notes), ''), 'Term-sheet offer sent by ' || COALESCE(v_fin.company_name, v_fin.name, 'Financial Institution'));
    v_structured_json := jsonb_build_object(
        'status', 'offer_received',
        'offeredAmount', p_offered_amount,
        'interestRate', p_interest_rate,
        'tenorDays', p_tenor_days,
        'financierId', v_fin.id,
        'financierName', COALESCE(NULLIF(TRIM(v_fin.company_name), ''), v_fin.name, 'Financial Institution'),
        'financierEmail', v_fin.email,
        'offerNotes', v_clean_notes,
        'offeredAt', v_now
    )::TEXT;

    PERFORM set_config('agrolnk.trusted_rpc', 'true', true);

    UPDATE public.financing_requests SET
        status = 'offer_received',
        offered_amount = p_offered_amount,
        approved_amount = p_offered_amount,
        interest_rate = p_interest_rate,
        tenor_days = p_tenor_days,
        financier_id = v_fin.id,
        financier_name = COALESCE(NULLIF(TRIM(v_fin.company_name), ''), v_fin.name, 'Financial Institution'),
        financier_email = v_fin.email,
        offer_notes = v_clean_notes,
        review_notes = v_structured_json,
        offered_at = v_now,
        updated_at = v_now
    WHERE id = v_req.id;

    PERFORM set_config('agrolnk.trusted_rpc', 'false', true);

    RETURN jsonb_build_object(
        'success', true,
        'id', v_req.id,
        'request_number', v_req.request_number,
        'status', 'offer_received',
        'offered_amount', p_offered_amount
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.submit_financier_offer_atomic(TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_financier_offer_atomic(TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT) TO authenticated, service_role;

-- Step 3: Financier disburses accepted loan (enforces BOTH Financier & Applicant KYC)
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
        payment_id = COALESCE(NULLIF(TRIM(p_payment_id), ''), payment_id),
        bank_utr = COALESCE(NULLIF(TRIM(p_bank_utr), ''), bank_utr),
        financier_id = v_fin.id,
        financier_name = COALESCE(NULLIF(TRIM(v_fin.company_name), ''), v_fin.name, 'Financial Institution'),
        financier_email = v_fin.email,
        updated_at = v_now
    WHERE id = v_req.id;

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
