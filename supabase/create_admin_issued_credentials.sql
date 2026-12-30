-- ============================================================================
-- AgrowLink: Admin-Only Issued Credentials Table
-- Stores temporary passwords set by Admins so they can be viewed/copied/shared
-- anytime without touching directory_leads or exposing passwords in CSV exports.
-- Uses auth.uid()::text because profiles.id is text.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_issued_credentials (
  lead_id TEXT PRIMARY KEY,
  user_id TEXT,
  email TEXT NOT NULL,
  temp_password TEXT NOT NULL,
  role TEXT,
  kyc_status TEXT,
  issued_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_issued_credentials_email
  ON public.admin_issued_credentials (LOWER(email));

ALTER TABLE public.admin_issued_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin only read issued credentials" ON public.admin_issued_credentials;
CREATE POLICY "Admin only read issued credentials"
  ON public.admin_issued_credentials FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid()::text
        AND LOWER(profiles.role) = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admin only write issued credentials" ON public.admin_issued_credentials;
CREATE POLICY "Admin only write issued credentials"
  ON public.admin_issued_credentials FOR ALL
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
