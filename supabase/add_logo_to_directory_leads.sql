-- ============================================================================
-- AGROWLINK: ADD & BACKFILL logo_url ON public.directory_leads + UPDATE RPC
-- ============================================================================

ALTER TABLE IF EXISTS public.directory_leads
    ADD COLUMN IF NOT EXISTS logo_url TEXT;

UPDATE public.directory_leads AS dl
SET logo_url = v.logo_url, updated_at = NOW()
FROM (VALUES
    ('AL-TRD-CG-0010', 'https://zofffoods.com/cdn/shop/files/zh-logo.webp?v=1790760802&width=240'),
    ('AL-TRD-CG-0017', 'https://balajirice.com/wp-content/uploads/2025/07/logo-4-e1782900782597.png'),
    ('AL-TRD-CG-0021', 'https://www.google.com/s2/favicons?domain=bhagwaticommodities.com&sz=256'),
    ('AL-TRD-CH-0003', 'http://westernagroimpex.com/wp-content/uploads/2025/10/w-1-1.png'),
    ('AL-TRD-DL-0002', 'https://bvegfoods.com/wp-content/uploads/2024/06/fda-logo.png'),
    ('AL-TRD-DL-0003', 'https://www.almahafoods.com/assets/images/favicon.png'),
    ('AL-TRD-DL-0009', 'https://www.dsgroup.com/front/img/logo.png'),
    ('AL-TRD-DL-0011', 'https://dlzdf4953lgwd.cloudfront.net/assets/img/logo.png'),
    ('AL-TRD-DL-0019', 'https://eurofoods.co.in/wp-content/uploads/2024/12/valarogna-logo-1024x1024-1.png'),
    ('AL-TRD-DL-0022', 'https://healthfields.in/cdn/shop/files/logo_1_1.webp?v=1753275283&width=600'),
    ('AL-TRD-HP-0003', 'https://bagrrys.com/cdn/shop/files/Bagrrys_logo_7f85c40a-9d02-4dc1-9bae-cdf2df43d5bf.webp?height=44&v=1697694820'),
    ('AL-TRD-JH-0010', 'https://aofpl.com/wp-content/themes/alija/assets/img/logo.svg'),
    ('AL-TRD-JH-0013', 'https://www.babaagrofood.com/assets/images/Baba-logo.png'),
    ('AL-TRD-JK-0009', 'https://namhyafoods.com/cdn/shop/files/logo.png?v=1703046240'),
    ('AL-TRD-JK-0013', 'http://www.fruitmaster.in/wp-content/uploads/2020/09/fm-white.png'),
    ('AL-TRD-JK-0015', 'https://cdn.shopify.com/s/files/1/0587/1409/5650/files/Group_251_1705d446-ca75-4c82-be47-1bb3c5c40984.png?v=1686295882'),
    ('AL-TRD-JK-0025', 'https://www.filindustries.com/images/logo-fil-industries.png'),
    ('AL-TRD-KL-0025', 'https://hic-abf.com/wp-content/themes/tasty/images/tasty-nibbles-logo.png'),
    ('AL-TRD-MH-0011', 'https://hm.imimg.com/template-mdc/imLogo1.png'),
    ('AL-TRD-OD-0019', 'https://catalog.wlimg.com/1/14475739/other-images/12585-comp-image.png'),
    ('AL-TRD-OD-0022', 'https://bharatmasala.in/public/uploads/website-images/xlogo-2024-10-22-08-47-58-5425.png.pagespeed.ic.0xJ7eqNwm2.png'),
    ('AL-TRD-PB-0005', 'https://static.wixstatic.com/media/854d7d_24c943aff26744cbbedda35ebe5ae610%7Emv2.jpg/v1/fill/w_180%2Ch_180%2Clg_1%2Cusm_0.66_1.00_0.01/854d7d_24c943aff26744cbbedda35ebe5ae610%7Emv2.jpg'),
    ('AL-TRD-PB-0007', 'https://lh7-us.googleusercontent.com/sitesv-images-rt/APXyLQfKpQ1T5rAGoTe9WrtUUqSFgk93luJO291YxjQAlcAbzezrSGrrK8OU0KoMBNu9MheWVG_s5yNRQFadkL1FC1ZJt7fLqWcbM-7Ewg4OQhvReaOrtP2ZmlbIgljfkAnrY8N7-F72ildkdWGhFTTV48iKuey3femhXx52wUijTr-EhZoGfkDc3ULtnvuGqCQEgoPcPf1px8Wiqtspoiit0qvADg'),
    ('AL-TRD-PB-0010', 'https://www.bcl.ind.in/img/logo.svg'),
    ('AL-TRD-UK-0010', 'http://patanjaliayurved.org/wp-content/uploads/2024/09/Patanjali-Logo-Hindi-pdf-pdf-1.png'),
    ('AL-TRD-UK-0020', 'https://himsattva.com/images/himsattva-logo.png'),
    ('AL-TRD-WB-0005', 'https://bkagro.in/wp-content/uploads/2024/07/cropped-web-logo-01.png'),
    ('AL-FPO-DL-0001', 'https://static.wixstatic.com/media/3207cb_89df6467023443d88f2d96289ee0779f~mv2.png/v1/fill/w_161,h_81,al_c,q_85,usm_0.66_1.00_0.01,enc_avif,quality_auto/topgrow%20new%20logo.png'),
    ('AL-FPO-DL-0002', 'https://sunliteagrofoods.com/assets/img/logo.png'),
    ('AL-FPO-HR-0023', 'https://kvssmscs.com/wp-content/uploads/2025/09/logo.png'),
    ('AL-S8-DL-0002', 'https://www.icfa.org.in/assets/img/logo.png'),
    ('AL-S8-DL-0005', 'https://iref.net/optimized/images/newLogo.webp'),
    ('AL-S8-GA-0001', 'https://i0.wp.com/fiire.org.in/wp-content/uploads/2024/11/Frame-6.jpg?fit=100%2C100&ssl=1'),
    ('AL-S8-HP-0001', 'https://www.iitmandicatalyst.in/images/logo-white.png'),
    ('AL-S8-HP-0003', 'https://parvagrowelfare.org/storage/brand/PY3x9zBIljrWjxG7vcTKeFyfGQtNg3xrTTDSgiCz.png'),
    ('AL-S8-JK-0001', 'https://skiie.co.in/images/skuast-logo.webp'),
    ('AL-S8-JK-0003', 'https://i3c-iitjammu.in/wp-content/uploads/2026/11/I3C-IIT-Jammu-Colored-Logo-2.png'),
    ('AL-S8-KA-0003', 'https://cdn.shopify.com/s/files/1/0865/4005/8946/files/OM_Logo_2.png?v=1722237302'),
    ('AL-S8-KL-0001', 'https://www.vfpck.org/favicon.ico'),
    ('AL-S8-KL-0002', 'http://cashewindia.org/images/kaju-india-logo.png'),
    ('AL-S8-KL-0003', 'http://ipstaindia.com/favicon.ico'),
    ('AL-S8-KL-0005', 'https://organicfoundation.in/assets/images/resources/about-v2-logo.png'),
    ('AL-S8-ML-0001', 'https://www.google.com/s2/favicons?domain=iimshillong.ac.in&sz=256'),
    ('AL-S8-OD-0001', 'https://kiitincubator.in/wp-content/uploads/2023/07/cropped-KIIT-TBI-Logo--163x74.png'),
    ('AL-S8-TN-0004', 'https://www.tnapex.tn.gov.in/assets/tn_govt_logo-DFEMxhX9.png'),
    ('AL-S8-TR-0001', 'https://www.google.com/s2/favicons?domain=nita.ac.in&sz=256'),
    ('AL-S8-TS-0002', 'https://ikpknowledgepark.com/wp-content/uploads/2023/11/ikp-logo.svg'),
    ('AL-S8-TS-0006', 'https://egvf.org/wp-content/uploads/elementor/thumbs/logo-small-qoflrq7cw4ypq41djlq6laui1aahdiyxx60p0gljba.png'),
    ('AL-TRD-BR-0001', 'https://adyaorganics.com/cdn/shop/files/image_16_c0429b03-948c-4496-ae4f-9349f099d73f.png?v=1745044735&width=600'),
    ('AL-TRD-BR-0013', 'https://bhimseriagroup.com/wp-content/uploads/2021/07/cropped-Bhimseria_Flex__new__-_Copy-removebg-preview-1-150x42.png'),
    ('AL-TRD-CH-0001', 'https://punjabagro.gov.in/wp-content/uploads/2022/09/Pun-Agro-logo-1.svg'),
    ('AL-TRD-CH-0002', 'https://regalkitchenfoods.com/wp-content/uploads/2026/07/Regal-Kitchen-Foods-Logo.webp'),
    ('AL-TRD-CH-0004', 'https://beehivefarms.com/wp-content/uploads/2022/08/beehive-logo.png'),
    ('AL-TRD-CH-0005', 'https://static.wixstatic.com/media/f06a03_eafbd74e63f2466abc18a908a8865f1a~mv2.png/v1/fill/w_198,h_105,al_c,q_85,usm_0.66_1.00_0.01,enc_avif,quality_auto/Chandigarh%20Sweets%20Latest%20Logo%20%20v17%20-%20Red.png'),
    ('AL-TRD-DL-0013', 'http://www.ambagrains.com/wp-content/uploads/2018/01/logo.png'),
    ('AL-TRD-DL-0025', 'https://delifroimpex.com/wp-content/uploads/2026/02/cropped-png-Delifro-01-scaled-1-150x150.png'),
    ('AL-TRD-GJ-00385', 'https://amosenterprise.com/images/topnav-logos-grp.png'),
    ('AL-TRD-GJ-02630', 'https://jabsons.com/cdn/shop/files/JABSONS_LOGO_PNG1_1_1.webp?v=1770656105'),
    ('AL-TRD-GJ-04644', 'http://rainbowexports.com/Rassets/images/resources/logo.png'),
    ('AL-TRD-GJ-04718', 'https://santoshlimited.com/wp-content/uploads/2020/04/Santosh-Limited-e1588334288507.png'),
    ('AL-TRD-HP-0006', 'https://shimlahills.com/wp-content/uploads/shlogo.png'),
    ('AL-TRD-HR-0017', 'https://www.google.com/s2/favicons?domain=earthorganicfoods.in&sz=256'),
    ('AL-TRD-HR-0020', 'https://www.bharatcereals.com/public/web/images/logo.png'),
    ('AL-TRD-HR-0022', 'https://kohinoorfoods.in/wp-content/uploads/2026/06/Main-Logo-03-1.png'),
    ('AL-TRD-HR-0023', 'https://chakkipeesing.com/cdn/shop/files/Chakki-Peesing-Final-Logo_c0c1d3ae-24fa-4cbe-9c94-f58f1cf796e1.png?v=1713431064&width=600'),
    ('AL-TRD-JH-0006', 'https://www.realcrunch.in/wp-content/uploads/2021/11/agro_logo-1.png'),
    ('AL-TRD-JK-0010', 'https://sarveshwarfoods.com/assets/img/logo/sarveshwar-logo.png'),
    ('AL-TRD-KA-00137', 'https://arstravelworld.com/wp-content/uploads/2023/11/ars-travel-logo.jpg'),
    ('AL-TRD-KA-01062', 'https://khanalfoods.com/wp-content/themes/khanalfoods/assets/img/khanalfoods/logo/Group.svg'),
    ('AL-TRD-KA-01268', 'https://cdn.shopify.com/s/files/1/0865/4005/8946/files/OM_Logo_2.png?v=1722237302'),
    ('AL-TRD-KA-01908', 'https://sblfoods.com/Content/images/Logo.png'),
    ('AL-TRD-KA-02182', 'https://www.tolshiorganics.com/cdn/shop/files/Tolshi_Organics_logo_1.svg?v=1794989911&width=600'),
    ('AL-TRD-KL-0002', 'https://www.vittalcashew.com/img/Vittal_casew_logo.png'),
    ('AL-TRD-KL-0005', 'https://www.nellari.in/images/home-pr/logo.png'),
    ('AL-TRD-KL-0008', 'https://bascofoods.in/images/logo.png'),
    ('AL-TRD-KL-0011', 'https://2.wlimg.com/company_logo/11321486.jpg'),
    ('AL-TRD-KL-0016', 'https://malabarhoney.com/cdn/shop/files/Logo_Malabar_Honey.png?v=1692032557'),
    ('AL-TRD-MH-0002', 'https://omsomgroup.com/wp-content/themes/twentysixteen/images/Omsom-Logo.png'),
    ('AL-TRD-MH-0022', 'https://www.magicmillets.com/images/Magic-Millets-Logo.png'),
    ('AL-TRD-MH-0024', 'https://static.exportersindia.com/ei_images/svg_icon/ei-logo.svg'),
    ('AL-TRD-MP-0005', 'https://www.shivmillsgroup.com/wp-content/uploads/2022/09/logo1.jpg'),
    ('AL-TRD-MP-0013', 'https://www.fairfood.in/assets/logo/fairy-logo.svg'),
    ('AL-TRD-MP-0023', 'https://hm.imimg.com/template-mdc/imLogo1.png'),
    ('AL-TRD-NL-0001', 'https://galho.in/wp-content/uploads/2026/03/Galho-New-Logo-Web@2x.svg'),
    ('AL-TRD-NL-0003', 'https://gopifoods.com/img/logo.png'),
    ('AL-TRD-OD-0003', 'https://www.bisweswarfoods.com/images/logo.png'),
    ('AL-TRD-PB-0013', 'https://thenaturikco.com/cdn/shop/files/logo_1.png?v=1758607670'),
    ('AL-TRD-RJ-00051', 'https://agronicfood.com/wp-content/uploads/2024/12/Untitled-design-66.png'),
    ('AL-TRD-RJ-00128', 'https://www.google.com/s2/favicons?domain=banyanroots.in&sz=256'),
    ('AL-TRD-RJ-00260', 'https://flavicaspices.com/img/flavica.png'),
    ('AL-TRD-RJ-00697', 'https://rdgagro.com/wp-content/uploads/2021/08/RDG-Logo.png'),
    ('AL-TRD-RJ-00759', 'https://sonawatagrofoods.com/wp-content/uploads/2025/01/logo-01-2-130x130.png'),
    ('AL-TRD-TN-00461', 'https://www.manimark.com/favicon.png'),
    ('AL-TRD-TS-00176', 'https://www.airice.in/images/logo/airice-logo.png'),
    ('AL-TRD-TS-00645', 'https://hytechseed.in/wp-content/uploads/2023/06/hytech-logo.png'),
    ('AL-TRD-TS-01237', 'https://www.roxyflour.com/assets/img/roxy-flour-touch-icon.png'),
    ('AL-TRD-UK-0006', 'https://www.starvalley.in/assets/images/logo/starvalley_logo.png'),
    ('AL-TRD-UK-0008', 'https://www.metrofoodsindia.com/img/logo.svg'),
    ('AL-TRD-UP-0007', 'https://evaanaturals.com/cdn/shop/files/OPTIMIZE_BACKUP_PRODUCT_evaa_naurals_logo_2.png?crop=center&height=1&v=1757417519&width=1'),
    ('AL-TRD-UP-0017', 'https://www.kanhaiyahoney.com/assets/images/favicon.ico'),
    ('AL-TRD-WB-0008', 'https://www.google.com/s2/favicons?domain=benganigroup.net&sz=256'),
    ('AL-TRD-WB-0016', 'https://agriveagro.in/img/bg/logo_white.png'),
    ('AL-TRD-WB-0020', 'https://excellencegrains.com/wp-content/uploads/2022/04/Logo-1.1.png'),
    ('AL-TRD-WB-0023', 'https://static.wixstatic.com/media/1a2cf2_83e8131416174c73864c847c14356750~mv2.png/v1/fill/w_125,h_125,al_c,q_85,usm_0.66_1.00_0.01,blur_2,enc_avif,quality_auto/1a2cf2_83e8131416174c73864c847c14356750~mv2.png'),
    ('AL-S8-MH-0001', 'https://www.syngentagroup.com/themes/custom/themekit/logo.svg'),
    ('AL-TRD-PB-0004', 'https://2026.smriceland.com/owner_logo/86693403.jpg'),
    ('AL-TRD-UK-0018', 'https://plarice.com/img/logo-dadu777.png'),
    ('AL-S8-AS-0003', 'https://bambootechnologypark.com/wp-content/uploads/2016/12/logo-web.png'),
    ('AL-S8-DL-0003', 'https://www.trif.in/wp-content/uploads/2023/06/TRI-logo.png'),
    ('AL-S8-KA-0002', 'https://krishikalpa.com/assets/images/resources/krishikalpalogo.png'),
    ('AL-S8-MH-0003', 'https://bvgindia.com/wp-content/uploads/2023/12/cropped-BVG-logo-72x72.webp'),
    ('AL-S8-MP-0002', 'https://www.google.com/s2/favicons?domain=caie.info&sz=256'),
    ('AL-S8-MP-0003', 'https://igsindia.org.in/images/igs-logo.jpg'),
    ('AL-S8-PB-0001', 'https://ihub-awadh.in/wp-content/uploads/2023/08/AWaDH-Logo-1-1.png'),
    ('AL-S8-TS-0007', 'https://isapindia.org/logo.png'),
    ('AL-S8-UP-0001', 'https://siicincubator.com/SIIC_icon.webp'),
    ('AL-TRD-MH-0007', 'https://assets.zyrosite.com/cdn-cgi/image/format=auto,w=428,fit=crop,q=95/AR0lvJrj6LH3yjx6/logo-A3QEqRkEVjFDyr52.png'),
    ('AL-TRD-MH-0014', 'https://dobiee.com/wp-content/uploads/2024/09/f19f0a4f3fc5f2192bf410e0f28997ba.png'),
    ('AL-TRD-UK-0001', 'https://catalog.wlimg.com/1/304027/other-images/12577-comp-image.png'),
    ('AL-TRD-UK-0022', 'https://pahadisource.com/cdn/shop/files/Logo_Transparent_d42c3c5a-40c0-4fb3-8fb2-5d194fe6f389.png?height=92&v=1748763369'),
    ('AL-TRD-MH-0020', 'https://lokmangal.com/assets/img/logo/LokmangalLogo.png'),
    ('AL-S8-DL-0001', 'https://www.fifaindia.in/images/FifaLogo.png'),
    ('AL-S8-GJ-0003', 'https://precisiondev.org/wp-content/uploads/2026/01/cropped-PxD_@_10-logo-1.png'),
    ('AL-S8-WB-0001', 'https://abif.iitkgp.ac.in/logos/logo.png'),
    ('AL-TRD-AP-00193', 'https://choicespice.com/_astro/choice-spice-logo.DiOfNAnY_3mJb1.webp'),
    ('AL-TRD-CG-0022', 'https://geetalakshmirice.com/wp-content/uploads/2025/01/Geetalakshmi-Logo.webp'),
    ('AL-TRD-KA-02276', 'https://cdn.prod.website-files.com/655ee83490ee606011d69523/658d456ecd9d5a68c7e4041c_Group.svg'),
    ('AL-TRD-MH-0010', 'https://www.bluesapphiregroup.in/images/blue-sapphire-logo.svg'),
    ('AL-TRD-MN-0001', 'https://thangjamagro.com/wp-content/uploads/2021/05/NewLogo.png'),
    ('AL-TRD-UK-0002', 'https://jivamrit.com/cdn/shop/files/logo2.png?v=1735024161&width=600'),
    ('AL-TRD-UK-0015', 'https://him-shakti.com/cdn/shop/files/himshakti_logo.png?v=1750181903&width=600'),
    ('AL-SOC-DL-0001', 'https://www.nafed-india.com/public/landing-nafed/logo.jpg'),
    ('AL-SOC-DL-0004', 'https://ncel.coop/wp-content/uploads/2023/08/logo_full.png#220'),
    ('AL-SOC-DL-0005', 'https://ncol.coop/img/logo.png'),
    ('AL-SOC-DL-0006', 'https://bbssl.coop/favicon.ico'),
    ('AL-SOC-DL-0007', 'http://iffco-public-assets.s3.ap-south-1.amazonaws.com/s3fs-public/2020-05/iffco-footerlogo.png'),
    ('AL-SOC-DL-0008', 'https://www.kribhco.net/assets/img/logo.png'),
    ('AL-SOC-DL-0009', 'https://trifed.tribal.gov.in/sites/default/files/logo2_0.png'),
    ('AL-SOC-GA-0002', 'http://www.goadairy.com/wp-content/uploads/logo-3-1.png'),
    ('AL-SOC-GJ-0001', 'https://gujcomasol.com/images/logo/gujcomasol-logo.png'),
    ('AL-SOC-HR-0003', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0008', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0009', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0010', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0011', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0012', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0013', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0014', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0015', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-HR-0016', 'https://haryanasugarfed.org.in/images/logo.png'),
    ('AL-SOC-KA-0001', 'https://kscmfltd.com/wp-content/themes/storefront-child/assets/images/logo_main.png'),
    ('AL-SOC-KA-0003', 'https://campco.org/wp-content/uploads/2022/03/campco_org-logo.png'),
    ('AL-SOC-PB-0003', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0004', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0005', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0006', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0007', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0008', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0009', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0010', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0011', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PB-0012', 'https://punjabsugarfed.in/wp-content/uploads/elementor/thumbs/FSSAI-Logo-1-r9r5f2lzojz4e8x4hav91tv8nqqp5cr2fjehhgmvpk.png'),
    ('AL-SOC-PY-0001', 'https://ponlait.coop/images/ponlait_header_02.jpg'),
    ('AL-S8-AP-0001', 'https://apcnf.in/wp-content/uploads/2026/04/logo-ap.png'),
    ('AL-TRD-HR-0004', 'https://www.jindalbasmati.com/assets/LogooBrand-6AGinNxw.png'),
    ('AL-S8-AS-0001', 'https://neatehub.org/neatehub-logo.jpg'),
    ('AL-S8-OD-0003', 'https://kalingadesiagro.org/assets/media/KDF_logo1.png'),
    ('AL-SOC-AP-0001', 'https://apmarkfed.ap.gov.in/assets/img/mymarimgs/favicon.png'),
    ('AL-SOC-BR-0003', 'https://comfed.bihar.gov.in/comfedlogo2-removebg-preview.png'),
    ('AL-SOC-BR-0004', 'https://tarkaari.in/assets/img/logo-veg.png'),
    ('AL-SOC-CG-0002', 'https://www.google.com/s2/favicons?domain=cgcoop.in&sz=256'),
    ('AL-SOC-CG-0003', 'https://www.cgmfpfed.org/new/img/logo_cgherbal_new.png'),
    ('AL-SOC-CG-0004', 'https://cgcoopdairyfed.in/wp-content/uploads/2024/03/CGCDF-Logo-2.png'),
    ('AL-SOC-DL-0002', 'https://nccfindia.com/o/FrontEndTheme/assets/image/NCCF_Logo.jpg'),
    ('AL-SOC-DL-0003', 'https://ncui.coop/assets/img/sitelogo.jpg'),
    ('AL-SOC-GA-0001', 'https://goabagayatdar.com/wp-content/uploads/2020/07/Bagayatdar-Bazar-scaled.jpg'),
    ('AL-SOC-GJ-0003', 'https://gujsugarfed.com/wp-content/uploads/2024/06/logo.png'),
    ('AL-SOC-GJ-0010', 'https://narmadasugar.com/assets/image/logo.png'),
    ('AL-SOC-GJ-0011', 'http://bardolisugar.com/img/theme/ba1.jpg'),
    ('AL-SOC-HP-0001', 'https://www.himfed.com/assets/images/logo.png'),
    ('AL-SOC-HP-0002', 'https://himcofed.com/static/images/logo.png'),
    ('AL-SOC-JH-0002', 'https://jascolampf.com/wp-content/uploads/2023/10/logo.png'),
    ('AL-SOC-JH-0003', 'https://jmf.coop/wp-content/uploads/2018/06/logo.png-113x60.png'),
    ('AL-SOC-KA-0002', 'https://kof.co.in/wp-content/uploads/2026/10/KOF-new-logo-1-1.png'),
    ('AL-SOC-KL-0001', 'https://marketfed.com/wp-content/uploads/2025/12/Marketfed_horizontal_logo.png'),
    ('AL-SOC-KL-0002', 'https://scu.kerala.gov.in/images/logo.png'),
    ('AL-SOC-KL-0003', 'https://milma.com/newsite/milma_icon.ico'),
    ('AL-SOC-KL-0004', 'http://www.rubbermark.com/images/rubbermark-logo.png'),
    ('AL-SOC-KL-0005', 'https://coirfed.in/assets/favico-834LNMSn.png'),
    ('AL-SOC-KL-0008', 'https://bamcoltd.in/wp-content/uploads/elementor/thumbs/Bamco_Logo__3_-removebg-preview-r64s4ehoduzhj4422xuel09zsjw0r4t841iss5zz0w.png'),
    ('AL-SOC-MH-0001', 'https://www.google.com/s2/favicons?domain=mahamarkfed.org&sz=256'),
    ('AL-SOC-NL-0001', 'https://nagabazaar.com/cdn/shop/files/NAGABAZAAR-marcofed.png?height=50&v=1768849350'),
    ('AL-SOC-OD-0003', 'https://omfed.com/wp-content/themes/omfed-new-website/assets/images/en-omfed-logo.png'),
    ('AL-SOC-OD-0004', 'http://tdccodisha.org/image/logo-n.png'),
    ('AL-SOC-PB-0001', 'https://www.google.com/s2/favicons?domain=markfedpunjab.com&sz=256'),
    ('AL-SOC-RJ-0001', 'https://www.google.com/s2/favicons?domain=rajfed.in&sz=256'),
    ('AL-SOC-SK-0001', 'https://simfed.in/images/logo.png'),
    ('AL-SOC-SK-0002', 'https://www.google.com/s2/favicons?domain=sicun.org&sz=256'),
    ('AL-SOC-TS-0001', 'https://markfed.telangana.gov.in/assets/images/logo.png'),
    ('AL-SOC-UK-0001', 'https://ucf.org.in/assets/img/logomain.png'),
    ('AL-SOC-UK-0002', 'https://www.google.com/s2/favicons?domain=ukpcu.org.in&sz=256'),
    ('AL-SOC-UK-0003', 'https://ucdfaanchal.com/wp-content/uploads/2026/04/cropped-Untitled-design-3-scaled-1-180x180.png'),
    ('AL-SOC-UP-0003', 'https://www.google.com/s2/favicons?domain=paragmilkup.in&sz=256'),
    ('AL-SOC-UP-0005', 'https://upcsff.org/static/images/logo.png'),
    ('AL-SOC-WB-0003', 'https://www.google.com/s2/favicons?domain=benmilk.com&sz=256'),
    ('AL-TRD-GJ-02685', 'https://janus-services.com/wp-content/uploads/elementor/thumbs/JANUS-GOLD-LOGO-r6tgkym395q5iaqjs77qvf5gfwvnuzysk17dhfqmom.png'),
    ('AL-TRD-HP-0025', 'https://shuddhkrishi.in/wp-content/uploads/2026/05/cropped-IMG_3777-scaled-2-400x283.png'),
    ('AL-S8-PB-0004', 'https://www.cup.edu.in/sites/default/files/top_big2_0.png'),
    ('AL-TRD-MH-0018', 'https://hm.imimg.com/template-mdc/imLogo1.png'),
    ('AL-SOC-BR-0001', 'https://www.biscomaun.co.in/images/logo1.png'),
    ('AL-SOC-BR-0002', 'https://www.bcofederation.com/images/logo%20fed.png'),
    ('AL-SOC-GJ-0004', 'https://gujaratscu.com/wp-content/uploads/2024/05/Client-logo-01.png'),
    ('AL-SOC-HR-0001', 'https://hafed.gov.in/wp-content/themes/dbim-theme/images/s3waas-logo2.svg'),
    ('AL-SOC-HR-0004', 'http://iffdc.in/img/logonew.jpg'),
    ('AL-SOC-OD-0001', 'https://markfedodisha.in/wp-content/uploads/2024/07/logo.jpg'),
    ('AL-SOC-OD-0002', 'https://oscunion.com/public/img/oscu-logo.png'),
    ('AL-SOC-TN-0001', 'https://www.google.com/s2/favicons?domain=tanfed.tn.gov.in&sz=256'),
    ('AL-SOC-UP-0002', 'https://upcdc.in/frontend/img/logo_upcdc.png'),
    ('AL-SOC-WB-0001', 'https://benfed.org/logo192.png'),
    ('AL-SOC-WB-0002', 'https://www.wbscu.org/images/logos/wbscu-logo.png'),
    ('AL-SOC-JK-0002', 'https://jkmpcl.com/wp-content/uploads/2025/09/JKMPCL-1.png'),
    ('AL-TRD-MP-0017', 'https://agroriver.in/wp-content/uploads/2025/03/site-logo.svg'),
    ('AL-SOC-MZ-0001', 'https://mizofed.mizoram.gov.in/apple-touch-icon.png')
) AS v(id, logo_url)
WHERE dl.id = v.id;

-- Update public RPC to also return logo_url
DROP FUNCTION IF EXISTS public.get_public_network_directory(TEXT, TEXT, TEXT, INT, INT);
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
    logo_url TEXT,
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
            COALESCE(dl.commodities, '') AS commodities,
            dl.logo_url
        FROM public.directory_leads dl
        UNION ALL
        SELECT
            w.id,
            w.name AS organisation_name,
            'Warehouse'::TEXT AS agrowlink_role,
            CASE WHEN w.is_cold_storage THEN 'Cold Storage' ELSE 'Warehouse / Godown' END AS category,
            COALESCE(w.state, '') AS state,
            COALESCE(w.district, '') AS district,
            COALESCE(w.capacity_total::TEXT || ' ' || w.unit, '') AS commodities,
            NULL::TEXT AS logo_url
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
        f.logo_url,
        COUNT(*) OVER() AS total_count
    FROM filtered f
    ORDER BY (CASE WHEN f.logo_url IS NOT NULL THEN 0 ELSE 1 END), f.state ASC, f.organisation_name ASC
    LIMIT GREATEST(1, LEAST(p_limit, 50))
    OFFSET GREATEST(0, p_offset);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_network_directory(TEXT, TEXT, TEXT, INT, INT) TO anon, authenticated;
