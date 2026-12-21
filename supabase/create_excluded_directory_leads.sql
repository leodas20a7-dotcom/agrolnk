-- Separate table for rejected/excluded directory leads (kept out of live directory & landing page)
CREATE TABLE IF NOT EXISTS public.excluded_directory_leads (
  id TEXT PRIMARY KEY,
  organisation_name TEXT,
  agrowlink_role TEXT,
  category TEXT,
  registration_number TEXT,
  state TEXT,
  district TEXT,
  city_village TEXT,
  commodities TEXT,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  priority TEXT,
  manager_id TEXT,
  claimed_user_id TEXT,
  onboarding_status TEXT DEFAULT 'directory',
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  address TEXT,
  logo_url TEXT,
  fail_reasons TEXT
);

-- Index for fast search & filtering
CREATE INDEX IF NOT EXISTS idx_excluded_leads_role_state
  ON public.excluded_directory_leads (agrowlink_role, state);

-- Enable RLS (Admin / authenticated read & update)
ALTER TABLE public.excluded_directory_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated full access on excluded_directory_leads" ON public.excluded_directory_leads;
CREATE POLICY "Allow authenticated full access on excluded_directory_leads"
  ON public.excluded_directory_leads
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- After running this SQL:
-- Go to Supabase Table Editor -> excluded_directory_leads -> Insert -> Import Data from CSV
-- Upload: c:\Users\DELL\Downloads\rejected_directory_leads.csv
