-- ============================================================================
-- AGROWLINK: IMPORT 41 TAMIL NADU COLD STORAGES (PRIVATE & CO-OP AAVIN)
-- Source: TN_Cold_Storages_Final_41.xlsx (41 deduplicated records)
--   Capacity conflicts resolved per MD confirmation:
--     - New Vennila Cold Storage: 3,200 MT (TNAU Table 5)
--     - Raj Vignesh Cold Storage Pvt Ltd: 2,500 MT (TNAU Table 5)
--     - Raja Cold Storage: 4,111.28 MT (NHB Table 2)
-- ============================================================================

ALTER TABLE IF EXISTS public.warehouses ADD COLUMN IF NOT EXISTS remarks TEXT;
ALTER TABLE IF EXISTS public.warehouses ADD COLUMN IF NOT EXISTS operator_id TEXT;
ALTER TABLE IF EXISTS public.warehouses ENABLE ROW LEVEL SECURITY;

INSERT INTO public.warehouses (
    id, name, operator_name, state, district, address,
    capacity_total, capacity_available, unit, is_cold_storage,
    temperature_range, storage_fee_per_mt_monthly, chambers, remarks
) VALUES
    ('wh_tn_cold_001', 'Nahar Cold Storage, Thadagam Road', 'Private - Multipurpose', 'Tamil Nadu', 'Coimbatore', 'Thadagam Road, Coimbatore, Tamil Nadu', 1500, 1500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 5; Verified (exact match in both tables)'),
    ('wh_tn_cold_002', 'ASA Cold Storage, Krishnagiri', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri', 'Krishnagiri / Dharmapuri region, Tamil Nadu', 5000, 5000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 5; Verified (exact match in both tables)'),
    ('wh_tn_cold_003', 'Ebenezar Cold Storage, Odanchatram', 'Private - Multipurpose', 'Tamil Nadu', 'Dindigul', 'Odanchatram, Dindigul, Tamil Nadu', 1200, 1200, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 5; Verified (exact match in both tables)'),
    ('wh_tn_cold_004', 'M.M. Hi-Tech Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Madurai', 'Madurai, Tamil Nadu', 2000, 2000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 5; Verified (exact match in both tables)'),
    ('wh_tn_cold_005', 'ADR Cold Storage, SIDCO Estate, Kappalur', 'Private - Multipurpose', 'Tamil Nadu', 'Madurai', 'SIDCO Estate, Kappalur, Madurai, Tamil Nadu', 2327, 2327, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 5; Verified (exact match in both tables)'),
    ('wh_tn_cold_006', 'K.P.S Cold Storage & Ice Plant', 'Private - NHB Subsidized', 'Tamil Nadu', 'Coimbatore', 'Mettupalayam, Coimbatore, Tamil Nadu', 1348, 1348, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 2 (NHB); Verify if separate from KPS Abdul Majeed & Co (row 7)'),
    ('wh_tn_cold_007', 'KPS Abdul Majeed & Co, Mettupalayam', 'Private - Multipurpose', 'Tamil Nadu', 'Coimbatore', 'Mettupalayam, Coimbatore, Tamil Nadu', 2500, 2500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verify if same/expansion of K.P.S Cold Storage (row 6)'),
    ('wh_tn_cold_008', 'Nilgiris Cold Storage', 'Private - NHB Subsidized', 'Tamil Nadu', 'Coimbatore', 'Mettupalayam, Coimbatore, Tamil Nadu', 2678.61, 2678.61, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 2 (NHB); NHB subsidized unit'),
    ('wh_tn_cold_009', 'New Vennila Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri / Dharmapuri', 'Dharmapuri (Krishnagiri), Tamil Nadu', 3200, 3200, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Confirmed by MD: TNAU Table 5 (3,200 MT)'),
    ('wh_tn_cold_010', 'Raj Vignesh Cold Storage Pvt Ltd', 'Private - Multipurpose', 'Tamil Nadu', 'Salem', 'Salem District, Tamil Nadu', 2500, 2500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Confirmed by MD: TNAU Table 5 (2,500 MT)'),
    ('wh_tn_cold_011', 'Raja Cold Storage', 'Private - NHB Subsidized', 'Tamil Nadu', 'Ariyalur', 'Ariyalur, Tamil Nadu', 4111.28, 4111.28, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 2 (NHB); Confirmed by MD: NHB Table 2 (4,111.28 MT)'),
    ('wh_tn_cold_012', 'Trichy Cold Storage Pvt Ltd', 'Private - NHB Subsidized', 'Tamil Nadu', 'Tiruchirappalli', 'Thuvakudi, Tiruchirappalli, Tamil Nadu', 4869.5, 4869.5, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 2 (NHB); NHB subsidized unit'),
    ('wh_tn_cold_013', 'Annapoorani Cold Storage Pvt Ltd', 'Private - NHB Subsidized', 'Tamil Nadu', 'Thanjavur', 'Kumbakonam, Thanjavur, Tamil Nadu', 3077, 3077, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 2 (NHB); NHB subsidized unit'),
    ('wh_tn_cold_014', 'Kolar Cold Storage, Mettupalayam', 'Private - Multipurpose', 'Tamil Nadu', 'Coimbatore', 'Mettupalayam, Coimbatore, Tamil Nadu', 4500, 4500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_015', 'Palamudir Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Coimbatore', 'Coimbatore, Tamil Nadu', 500, 500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_016', 'R.R. Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri', 'Dharmapuri / Krishnagiri region, Tamil Nadu', 5000, 5000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_017', 'Vennila Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri', 'Dharmapuri / Krishnagiri region, Tamil Nadu', 2500, 2500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_018', 'Brothers Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri', 'Dharmapuri / Krishnagiri region, Tamil Nadu', 2000, 2000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_019', 'Brothers Cold Storage (expansion)', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri', 'Dharmapuri / Krishnagiri region, Tamil Nadu', 1400, 1400, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verify if kept separate or merged into Brothers Cold Storage (3,400 MT)'),
    ('wh_tn_cold_020', 'Jayalakshmi Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Krishnagiri', 'Dharmapuri / Krishnagiri region, Tamil Nadu', 750, 750, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_021', 'Avanam Pillayar Cold Storage Pvt Ltd', 'Private - Multipurpose', 'Tamil Nadu', 'Dindigul', 'Dindigul, Tamil Nadu', 2000, 2000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_022', 'Farmer Brothers & Co', 'Private - Multipurpose', 'Tamil Nadu', 'Madurai', 'Madurai, Tamil Nadu', 3500, 3500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_023', 'Garden Fresh Cold Storage, Thirumangalam', 'Private - Multipurpose', 'Tamil Nadu', 'Madurai', 'Thirumangalam, Madurai, Tamil Nadu', 2500, 2500, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_024', 'Kaveri Cold Storage, Paravai', 'Private - Multipurpose', 'Tamil Nadu', 'Madurai', 'Paravai, Madurai, Tamil Nadu', 2000, 2000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_025', 'Expansion unit, NH Road, Ayyankottai', 'Private - Multipurpose', 'Tamil Nadu', 'Madurai', 'NH Road, Ayyankottai, Madurai, Tamil Nadu', 3200, 3200, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Address listed without company name'),
    ('wh_tn_cold_026', 'Sri Krishna Cold Storage, Paranattamangalam', 'Private - Multipurpose', 'Tamil Nadu', 'Salem', 'Paranattamangalam, Salem, Tamil Nadu', 5300, 5300, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_027', 'Ranga Lalitha Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Salem', 'Salem, Tamil Nadu', 2000, 2000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_028', 'Indus Cold Storage', 'Private - Multipurpose', 'Tamil Nadu', 'Vellore', 'Vellore, Tamil Nadu', 1000, 1000, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 5 (TNAU); Verified'),
    ('wh_tn_cold_029', 'Western Farm Fresh Pvt Ltd, Virugambakkam', 'Private - Directory (Napanta)', 'Tamil Nadu', 'Chennai', 'Virugambakkam, Chennai, Tamil Nadu', 2400, 2400, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 6 (Napanta); Directory listing'),
    ('wh_tn_cold_030', 'Kem Agro Pvt Ltd, Adyar', 'Private - Directory (Napanta)', 'Tamil Nadu', 'Chennai', 'Adyar, Chennai, Tamil Nadu', 1068, 1068, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 6 (Napanta); Directory listing'),
    ('wh_tn_cold_031', 'Western Farm Fresh, Poonamallee', 'Private - Directory (Napanta)', 'Tamil Nadu', 'Chennai', 'Poonamallee, Chennai, Tamil Nadu', 100, 100, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 6 (Napanta); Directory listing'),
    ('wh_tn_cold_032', 'Smt Ramalaxmi SR, Kallapalayam', 'Private - Directory (Napanta)', 'Tamil Nadu', 'Coimbatore', 'Kallapalayam, Coimbatore, Tamil Nadu', 4164, 4164, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 6 (Napanta); Directory listing'),
    ('wh_tn_cold_033', 'Smt Nagarathinam SN, Irugur', 'Private - Directory (Napanta)', 'Tamil Nadu', 'Coimbatore', 'Irugur, Coimbatore, Tamil Nadu', 2624, 2624, 'MT', true, '0°C to +15°C (Multi-Commodity Cold)', 350, ARRAY['Cold Chamber 1']::TEXT[], 'Source: Table 6 (Napanta); Directory listing'),
    ('wh_tn_cold_034', 'TN Coop Milk Marketing Federation, Madurai Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Madurai', 'Madurai Dairy, Madurai, Tamil Nadu', 735, 735, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_035', 'TN Coop Milk Marketing Federation, Salem Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Salem', 'Salem Dairy, Salem, Tamil Nadu', 543, 543, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_036', 'TN Coop Milk Marketing Federation, Krishnagiri Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Krishnagiri', 'Krishnagiri Dairy, Dharmapuri/Krishnagiri, Tamil Nadu', 490, 490, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_037', 'TN Coop Milk Marketing Federation, Ooty Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'The Nilgiris', 'Ooty Dairy, The Nilgiris, Tamil Nadu', 470, 470, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_038', 'TN Coop Milk Marketing Federation, Coimbatore Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Coimbatore', 'Coimbatore Dairy, Coimbatore, Tamil Nadu', 280, 280, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_039', 'TN Coop Milk Marketing Federation, Thiruvallur Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Tiruvallur', 'Thiruvallur Dairy, Tiruvallur, Tamil Nadu', 175, 175, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_040', 'TN Coop Milk Marketing Federation, Ramanathapuram Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Ramanathapuram', 'Ramanathapuram Dairy, Ramanathapuram, Tamil Nadu', 40, 40, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 7; Dairy co-op — confirm if included'),
    ('wh_tn_cold_041', 'TN Coop Milk Marketing Federation, Dindigul Dairy', 'Co-op (Aavin) - Milk Products', 'Tamil Nadu', 'Dindigul', 'Dindigul Dairy, Dindigul, Tamil Nadu', 38, 38, 'MT', true, '0°C to 4°C (Dairy Chilled)', 350, ARRAY['Dairy Cold Chamber 1']::TEXT[], 'Source: Table 1 & Table 7; Dairy co-op — confirm if included')
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    operator_name = EXCLUDED.operator_name,
    state = EXCLUDED.state,
    district = EXCLUDED.district,
    address = EXCLUDED.address,
    capacity_total = EXCLUDED.capacity_total,
    capacity_available = EXCLUDED.capacity_available,
    unit = EXCLUDED.unit,
    is_cold_storage = EXCLUDED.is_cold_storage,
    temperature_range = EXCLUDED.temperature_range,
    chambers = EXCLUDED.chambers,
    remarks = EXCLUDED.remarks;

-- Link the 41 cold storages to hello@lordsandkings.com if the manager user exists
DO $$
DECLARE
    v_manager_id TEXT;
    v_assigned_cnt INT;
BEGIN
    SELECT id::text INTO v_manager_id
    FROM auth.users
    WHERE LOWER(email) = 'hello@lordsandkings.com'
    LIMIT 1;

    IF v_manager_id IS NOT NULL THEN
        UPDATE public.warehouses
        SET operator_id = v_manager_id
        WHERE id LIKE 'wh_tn_cold_%';
        GET DIAGNOSTICS v_assigned_cnt = ROW_COUNT;
        RAISE NOTICE 'Assigned % Tamil Nadu cold storages to hello@lordsandkings.com (id=%)', v_assigned_cnt, v_manager_id;
    ELSE
        RAISE NOTICE 'Manager hello@lordsandkings.com not found in auth.users; skipped operator_id assignment.';
    END IF;
END $$;
