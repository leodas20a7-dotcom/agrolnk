-- ============================================================================
-- AGROWLINK: PUBLIC READ-ONLY NETWORK PORTFOLIO RPCs (NO PII EXPOSED)
-- Exposes only organisation_name, role, category, state, district, commodities.
-- Never exposes phone, email, contact_name, or registration_number to public.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_public_network_stats()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_sellers INT := 0;
    v_buyers INT := 0;
    v_partners INT := 0;
    v_warehouses INT := 0;
    v_states INT := 0;
BEGIN
    SELECT
        COUNT(*) FILTER (WHERE agrowlink_role ILIKE '%seller%'),
        COUNT(*) FILTER (WHERE agrowlink_role ILIKE '%buyer%'),
        COUNT(*) FILTER (WHERE agrowlink_role NOT ILIKE '%seller%' AND agrowlink_role NOT ILIKE '%buyer%')
    INTO v_sellers, v_buyers, v_partners
    FROM public.directory_leads;

    SELECT COUNT(*) INTO v_warehouses FROM public.warehouses;

    SELECT COUNT(DISTINCT state) INTO v_states
    FROM (
        SELECT state FROM public.directory_leads WHERE state IS NOT NULL AND state <> ''
        UNION
        SELECT state FROM public.warehouses WHERE state IS NOT NULL AND state <> ''
    ) s;

    RETURN jsonb_build_object(
        'sellers', COALESCE(v_sellers, 0),
        'buyers', COALESCE(v_buyers, 0),
        'partners', COALESCE(v_partners, 0),
        'warehouses', COALESCE(v_warehouses, 0),
        'total', COALESCE(v_sellers, 0) + COALESCE(v_buyers, 0) + COALESCE(v_partners, 0) + COALESCE(v_warehouses, 0),
        'states_count', COALESCE(v_states, 0)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_network_stats() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_network_directory(
    p_role TEXT DEFAULT 'all',
    p_state TEXT DEFAULT 'all',
    p_search TEXT DEFAULT '',
    p_limit INT DEFAULT 12,
    p_offset INT DEFAULT 0
)
RETURNS TABLE (
    id TEXT,
    organisation_name TEXT,
    agrowlink_role TEXT,
    category TEXT,
    state TEXT,
    district TEXT,
    commodities TEXT,
    total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_q TEXT := NULLIF(TRIM(COALESCE(p_search, '')), '');
BEGIN
    RETURN QUERY
    WITH combined AS (
        SELECT
            dl.id,
            dl.organisation_name,
            CASE
                WHEN dl.agrowlink_role ILIKE '%seller%' THEN 'Seller'
                WHEN dl.agrowlink_role ILIKE '%buyer%' THEN 'Buyer'
                ELSE 'Partner'
            END AS agrowlink_role,
            COALESCE(dl.category, 'Agri Organisation') AS category,
            COALESCE(dl.state, '') AS state,
            COALESCE(dl.district, '') AS district,
            COALESCE(dl.commodities, '') AS commodities
        FROM public.directory_leads dl
        UNION ALL
        SELECT
            w.id,
            w.name AS organisation_name,
            'Warehouse'::TEXT AS agrowlink_role,
            CASE WHEN w.is_cold_storage THEN 'Cold Storage' ELSE 'Warehouse / Godown' END AS category,
            COALESCE(w.state, '') AS state,
            COALESCE(w.district, '') AS district,
            COALESCE(w.capacity_total::TEXT || ' ' || w.unit, '') AS commodities
        FROM public.warehouses w
    ),
    filtered AS (
        SELECT c.*
        FROM combined c
        WHERE (p_role = 'all' OR LOWER(c.agrowlink_role) = LOWER(p_role))
          AND (p_state = 'all' OR LOWER(c.state) = LOWER(p_state))
          AND (
              v_q IS NULL OR
              c.organisation_name ILIKE '%' || v_q || '%' OR
              c.district ILIKE '%' || v_q || '%' OR
              c.state ILIKE '%' || v_q || '%' OR
              c.commodities ILIKE '%' || v_q || '%'
          )
    )
    SELECT
        f.id,
        f.organisation_name,
        f.agrowlink_role,
        f.category,
        f.state,
        f.district,
        f.commodities,
        COUNT(*) OVER() AS total_count
    FROM filtered f
    ORDER BY f.state ASC, f.organisation_name ASC
    LIMIT GREATEST(1, LEAST(p_limit, 50))
    OFFSET GREATEST(0, p_offset);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_network_directory(TEXT, TEXT, TEXT, INT, INT) TO anon, authenticated;
