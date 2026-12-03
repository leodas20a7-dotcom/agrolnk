-- ============================================================================
-- AGROWLINK: LINK 403 TAMIL NADU WAREHOUSES TO SINGLE MANAGER ACCOUNT
-- Manager Email: hello@lordsandkings.com
-- Prerequisites:
--   Create user 'hello@lordsandkings.com' in Supabase Dashboard ->
--   Authentication -> Users -> Add User (with your chosen password) BEFORE
--   running this SQL script. (No plaintext passwords are stored in SQL.)
-- ============================================================================

-- 1. Add operator_id column & index to public.warehouses
ALTER TABLE IF EXISTS public.warehouses
    ADD COLUMN IF NOT EXISTS operator_id TEXT;

CREATE INDEX IF NOT EXISTS idx_warehouses_operator
    ON public.warehouses(operator_id);

-- 2. Resolve hello@lordsandkings.com from auth.users, provision verified warehouse profile,
--    and assign operator_id across all 403 Tamil Nadu directory warehouses (wh_tn_001..403)
DO $$
DECLARE
    v_manager_id TEXT;
    v_assigned_cnt INT;
BEGIN
    SELECT id::text INTO v_manager_id
    FROM auth.users
    WHERE LOWER(email) = 'hello@lordsandkings.com'
    LIMIT 1;

    IF v_manager_id IS NULL THEN
        RAISE EXCEPTION 'Auth user hello@lordsandkings.com not found in auth.users. Create it in Supabase Dashboard -> Authentication -> Users -> Add user first, then re-run this script.';
    END IF;

    -- Upsert verified warehouse operator profile
    INSERT INTO public.profiles (
        id, name, email, phone, role, company_name, state, district, address, kyc_status, meta
    ) VALUES (
        v_manager_id,
        'TN Warehouse Hub Manager',
        'hello@lordsandkings.com',
        '',
        'warehouse',
        'Tamil Nadu Warehouse Hub (Lords & Kings)',
        'Tamil Nadu',
        'Chennai',
        'Tamil Nadu Multi-District Storage Network',
        'verified',
        jsonb_build_object(
            'setupCompleted', true,
            'verificationStatus', 'verified',
            'companyName', 'Tamil Nadu Warehouse Hub (Lords & Kings)',
            'totalCapacityTonnes', 2000,
            'monthlyRatePerTonne', 350,
            'managesDirectoryWarehouses', true
        )
    )
    ON CONFLICT (id) DO UPDATE SET
        role = 'warehouse',
        kyc_status = 'verified',
        company_name = COALESCE(NULLIF(public.profiles.company_name, ''), EXCLUDED.company_name),
        state = COALESCE(NULLIF(public.profiles.state, ''), 'Tamil Nadu'),
        meta = COALESCE(public.profiles.meta, '{}'::jsonb) || jsonb_build_object(
            'setupCompleted', true,
            'verificationStatus', 'verified',
            'managesDirectoryWarehouses', true
        ),
        updated_at = NOW();

    -- Assign all 403 Tamil Nadu directory warehouses to this single manager account
    UPDATE public.warehouses
    SET operator_id = v_manager_id
    WHERE id LIKE 'wh_tn_%';

    GET DIAGNOSTICS v_assigned_cnt = ROW_COUNT;
    RAISE NOTICE 'Assigned % Tamil Nadu warehouses to hello@lordsandkings.com (id=%)', v_assigned_cnt, v_manager_id;
END $$;

-- 3. Update public.warehouses RLS so assigned operator_id can update their own facilities
ALTER TABLE IF EXISTS public.warehouses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "warehouses_select_policy" ON public.warehouses;
CREATE POLICY "warehouses_select_policy" ON public.warehouses
    FOR SELECT USING (true);

DROP POLICY IF EXISTS "warehouses_write_policy" ON public.warehouses;
CREATE POLICY "warehouses_write_policy" ON public.warehouses
    FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "warehouses_operator_update_policy" ON public.warehouses;
CREATE POLICY "warehouses_operator_update_policy" ON public.warehouses
    FOR UPDATE TO authenticated
    USING (auth.uid()::text = operator_id OR public.is_admin())
    WITH CHECK (auth.uid()::text = operator_id OR public.is_admin());

-- 4. Update public.warehouse_receipts RLS so operator_id can manage receipts for their assigned warehouses
ALTER TABLE IF EXISTS public.warehouse_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "warehouse_receipts_select_policy" ON public.warehouse_receipts;
CREATE POLICY "warehouse_receipts_select_policy" ON public.warehouse_receipts
    FOR SELECT TO authenticated
    USING (
        auth.uid()::text = farmer_id
        OR auth.uid()::text = warehouse_id
        OR EXISTS (
            SELECT 1 FROM public.warehouses w
            WHERE w.id = warehouse_receipts.warehouse_id
              AND w.operator_id = auth.uid()::text
        )
        OR public.is_verified_financier()
        OR public.is_admin()
    );

DROP POLICY IF EXISTS "warehouse_receipts_all_policy" ON public.warehouse_receipts;
CREATE POLICY "warehouse_receipts_all_policy" ON public.warehouse_receipts
    FOR ALL TO authenticated
    USING (
        auth.uid()::text = warehouse_id
        OR EXISTS (
            SELECT 1 FROM public.warehouses w
            WHERE w.id = warehouse_receipts.warehouse_id
              AND w.operator_id = auth.uid()::text
        )
        OR public.is_admin()
    )
    WITH CHECK (
        auth.uid()::text = warehouse_id
        OR EXISTS (
            SELECT 1 FROM public.warehouses w
            WHERE w.id = warehouse_receipts.warehouse_id
              AND w.operator_id = auth.uid()::text
        )
        OR public.is_admin()
    );
