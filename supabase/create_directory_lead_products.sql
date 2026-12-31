-- ============================================================================
-- AgrowLink: Directory Lead Onboarding Draft Products Table
-- Lets marketing/admin store seller product names, prices, photos, and
-- optional volume (NULL when unknown) BEFORE KYC verification.
-- Completely separate from live `listings` so escrow math and CSV exports
-- are never affected.
-- Uses auth.uid()::text because profiles.id is text.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.directory_lead_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  variety TEXT,
  price NUMERIC(14, 2),
  price_unit TEXT NOT NULL DEFAULT 'Quintal',
  volume NUMERIC(14, 2),
  volume_unit TEXT NOT NULL DEFAULT 'Quintal',
  image_urls TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_listing_id TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_directory_lead_products_lead_id
  ON public.directory_lead_products (lead_id);

CREATE INDEX IF NOT EXISTS idx_directory_lead_products_status
  ON public.directory_lead_products (status);

ALTER TABLE public.directory_lead_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin only read lead products" ON public.directory_lead_products;
CREATE POLICY "Admin only read lead products"
  ON public.directory_lead_products FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()::text
        AND LOWER(profiles.role) = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admin only manage lead products" ON public.directory_lead_products;
CREATE POLICY "Admin only manage lead products"
  ON public.directory_lead_products FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()::text
        AND LOWER(profiles.role) = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()::text
        AND LOWER(profiles.role) = 'admin'
    )
  );
