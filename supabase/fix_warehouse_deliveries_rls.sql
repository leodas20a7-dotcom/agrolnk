-- ============================================================================
-- AGROWLINK: ALLOW WAREHOUSE OPERATORS TO VIEW OUTBOUND DELIVERIES & CONFIRM RTO
-- Idempotent RLS policy update for public.deliveries.
-- ============================================================================

ALTER TABLE IF EXISTS public.deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deliveries_select_policy" ON public.deliveries;
CREATE POLICY "deliveries_select_policy" ON public.deliveries
    FOR SELECT USING (
        auth.uid()::text = buyer_id OR
        auth.uid()::text = farmer_id OR
        auth.uid()::text = transporter_id OR
        EXISTS (
            SELECT 1 FROM public.warehouses w
            WHERE w.id = (pickup_location->>'warehouseId')
              AND w.operator_id = auth.uid()::text
        ) OR
        (status = 'transport_requested' AND (
            EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid()::text AND role = 'transporter') OR
            (auth.jwt() -> 'app_metadata' ->> 'role') = 'transporter' OR
            public.is_admin()
        )) OR
        public.is_admin()
    );

DROP POLICY IF EXISTS "deliveries_update_policy" ON public.deliveries;
CREATE POLICY "deliveries_update_policy" ON public.deliveries
    FOR UPDATE USING (
        auth.uid()::text = transporter_id OR
        auth.uid()::text = farmer_id OR
        auth.uid()::text = buyer_id OR
        (status = 'returning_to_origin' AND EXISTS (
            SELECT 1 FROM public.warehouses w
            WHERE w.id = (pickup_location->>'warehouseId')
              AND w.operator_id = auth.uid()::text
        )) OR
        (transporter_id IS NULL AND status = 'transport_requested' AND (
            EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid()::text AND role = 'transporter') OR
            public.is_admin()
        )) OR
        public.is_admin()
    ) WITH CHECK (
        auth.uid()::text = transporter_id OR
        auth.uid()::text = farmer_id OR
        auth.uid()::text = buyer_id OR
        (status = 'completed' AND EXISTS (
            SELECT 1 FROM public.warehouses w
            WHERE w.id = (pickup_location->>'warehouseId')
              AND w.operator_id = auth.uid()::text
        )) OR
        (transporter_id = auth.uid()::text AND status IN ('assigned', 'transport_requested')) OR
        public.is_admin()
    );
