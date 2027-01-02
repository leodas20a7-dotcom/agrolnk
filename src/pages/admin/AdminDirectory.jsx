import React, { useState, useEffect, useRef } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Pagination from '../../components/ui/Pagination';
import SearchableSelect from '../../components/ui/SearchableSelect';
import DirectoryBulkUploadModal from '../../components/admin/DirectoryBulkUploadModal';
import DirectoryDetailModal from '../../components/admin/DirectoryDetailModal';
import CreateLeadLoginModal from '../../components/admin/CreateLeadLoginModal';
import LeadProductsModal from '../../components/admin/LeadProductsModal';
import { Building2, Users, Warehouse, Handshake, Search, Phone, Mail, Upload, Download, Landmark, Truck, AlertTriangle, Layers, KeyRound, ChevronDown, Package } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toast } from '../../context/ToastContext';

const INDIAN_STATES = [
  'All India', 'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam',
  'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Multi-state', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

export default function AdminDirectory({ currentUser, onNavigate }) {
  const [activeTab, setActiveTab] = useState('Seller'); // 'Seller' | 'Buyer' | 'Financier' | 'Transporter' | 'Partner' | 'Warehouse'
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [counts, setCounts] = useState({
    Seller: 0,
    Buyer: 0,
    Financier: 0,
    Transporter: 0,
    Partner: 0,
    Warehouse: 0,
    Excluded: 0,
    ExcludedMalformed: 0,
    ExcludedNoContact: 0,
    ExcludedPartners: 0,
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [excludedSubTab, setExcludedSubTab] = useState('malformed'); // 'malformed' | 'no_contact' | 'partners'
  const [loginModalLead, setLoginModalLead] = useState(null);
  const [productsModalLead, setProductsModalLead] = useState(null);
  const [productCounts, setProductCounts] = useState({});
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('Tamil Nadu');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [contactFilter, setContactFilter] = useState('all'); // 'all' | 'phone_and_email' | 'phone' | 'email'
  const [currentPage, setCurrentPage] = useState(1);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [exporting, setExporting] = useState(false);
  const pageSize = 10;
  const loadRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const sanitizeSearch = (raw) =>
    String(raw || '')
      .replace(/[(),]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const getExcludedTable = (subTab) =>
    subTab === 'no_contact'
      ? 'directory_leads_no_contact_backup'
      : subTab === 'partners'
        ? 'directory_leads_partners_backup'
        : 'excluded_directory_leads';

  const loadCounts = async () => {
    try {
      const roles = ['Seller', 'Buyer', 'Financier', 'Transporter', 'Partner'];
      const results = await Promise.all([
        ...roles.map((r) =>
          supabase.from('directory_leads').select('id', { count: 'exact', head: true }).eq('agrowlink_role', r)
        ),
        supabase.from('warehouses').select('id', { count: 'exact', head: true }),
        supabase.from('excluded_directory_leads').select('id', { count: 'exact', head: true }),
        supabase.from('directory_leads_no_contact_backup').select('id', { count: 'estimated', head: true }),
        supabase.from('directory_leads_partners_backup').select('id', { count: 'exact', head: true }),
      ]);
      if (!isMountedRef.current) return;
      const malformedCount = results[6]?.count || 0;
      const noContactCount = results[7]?.count || 0;
      const partnersExcludedCount = results[8]?.count || 0;
      setCounts({
        Seller: results[0].count || 0,
        Buyer: results[1].count || 0,
        Financier: results[2].count || 0,
        Transporter: results[3].count || 0,
        Partner: results[4].count || 0,
        Warehouse: results[5].count || 0,
        Excluded: malformedCount + noContactCount + partnersExcludedCount,
        ExcludedMalformed: malformedCount,
        ExcludedNoContact: noContactCount,
        ExcludedPartners: partnersExcludedCount,
      });
    } catch (err) {
      console.error('Failed to load directory counts:', err);
    }
  };

  const applyContactFilter = (query) => {
    if (contactFilter === 'phone_and_email') {
      return query
        .not('phone', 'is', null)
        .neq('phone', '')
        .neq('phone', 'Not Available')
        .neq('phone', 'Not provided')
        .neq('phone', 'N/A')
        .ilike('email', '%@%');
    }
    if (contactFilter === 'phone') {
      return query
        .not('phone', 'is', null)
        .neq('phone', '')
        .neq('phone', 'Not Available')
        .neq('phone', 'Not provided')
        .neq('phone', 'N/A');
    }
    if (contactFilter === 'email') {
      return query.ilike('email', '%@%');
    }
    return query;
  };

  const loadDirectory = async () => {
    const reqId = ++loadRequestIdRef.current;
    setLoading(true);
    try {
      const from = (currentPage - 1) * pageSize;
      const to = from + pageSize - 1;
      const q = sanitizeSearch(debouncedSearch);

      if (activeTab === 'Warehouse') {
        let query = supabase
          .from('warehouses')
          .select('id, name, operator_name, state, district, address, capacity_total, unit, is_cold_storage, remarks', { count: 'exact' });
        if (stateFilter !== 'all') query = query.eq('state', stateFilter);
        if (q) {
          query = query.or(`name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,operator_name.ilike.%${q}%`);
        }
        const { data, count, error } = await query
          .order('state', { ascending: true })
          .order('name', { ascending: true })
          .range(from, to);
        if (error) throw error;
        if (reqId !== loadRequestIdRef.current || !isMountedRef.current) return;
        const safeCount = count || 0;
        if (safeCount > 0 && from >= safeCount && currentPage > 1) {
          setCurrentPage(1);
          return;
        }
        setItems(Array.isArray(data) ? data : []);
        setTotalCount(safeCount);
      } else if (activeTab === 'Excluded') {
        const isNoContact = excludedSubTab === 'no_contact';
        const isPartners = excludedSubTab === 'partners';
        const excludedTable = getExcludedTable(excludedSubTab);
        const countMode = isNoContact && !q ? 'estimated' : 'exact';
        let query = supabase
          .from(excludedTable)
          .select('*', { count: countMode });
        if (stateFilter !== 'all') query = query.eq('state', stateFilter);
        if (priorityFilter !== 'all') query = query.ilike('priority', priorityFilter);
        if (statusFilter !== 'all') query = query.eq('onboarding_status', statusFilter);
        if (!isNoContact) query = applyContactFilter(query);
        if (q) {
          query = query.or(
            isNoContact
              ? `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%`
              : isPartners
                ? `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`
                : `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%,fail_reasons.ilike.%${q}%`
          );
        }
        const { data, count, error } = await query
          .order('organisation_name', { ascending: true })
          .range(from, to);
        if (error) throw error;
        if (reqId !== loadRequestIdRef.current || !isMountedRef.current) return;
        const safeCount = count || 0;
        if (safeCount > 0 && from >= safeCount && currentPage > 1) {
          setCurrentPage(1);
          return;
        }
        setItems(Array.isArray(data) ? data : []);
        setTotalCount(safeCount);
      } else {
        let query = supabase
          .from('directory_leads')
          .select('*', { count: 'exact' });
        if (activeTab !== 'All') query = query.eq('agrowlink_role', activeTab);
        if (stateFilter !== 'all') query = query.eq('state', stateFilter);
        if (priorityFilter !== 'all') query = query.ilike('priority', priorityFilter);
        if (statusFilter !== 'all') query = query.eq('onboarding_status', statusFilter);
        query = applyContactFilter(query);
        if (q) {
          query = query.or(
            `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`
          );
        }
        const { data, count, error } = await query
          .order('state', { ascending: true })
          .order('organisation_name', { ascending: true })
          .range(from, to);
        if (error) throw error;
        if (reqId !== loadRequestIdRef.current || !isMountedRef.current) return;
        const safeCount = count || 0;
        if (safeCount > 0 && from >= safeCount && currentPage > 1) {
          setCurrentPage(1);
          return;
        }
        setItems(Array.isArray(data) ? data : []);
        setTotalCount(safeCount);
      }
    } catch (err) {
      if (reqId !== loadRequestIdRef.current || !isMountedRef.current) return;
      console.error('Failed to load directory:', err);
      toast.error('Could not load directory records. Please try again.');
    } finally {
      if (reqId === loadRequestIdRef.current && isMountedRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    loadCounts();
  }, []);

  useEffect(() => {
    loadDirectory();
  }, [activeTab, excludedSubTab, stateFilter, priorityFilter, statusFilter, contactFilter, debouncedSearch, currentPage]);

  // Batch-load onboarding draft product counts only when visible lead IDs change
  const visibleLeadIdsKey = activeTab === 'Warehouse' || !Array.isArray(items)
    ? ''
    : items.map((r) => r.id).filter(Boolean).join(',');

  useEffect(() => {
    if (!visibleLeadIdsKey) return;
    let active = true;
    const ids = visibleLeadIdsKey.split(',');
    (async () => {
      try {
        const { data, error } = await supabase
          .from('directory_lead_products')
          .select('lead_id')
          .in('lead_id', ids);
        if (!active || error || !Array.isArray(data)) return;
        const map = {};
        for (const id of ids) map[id] = 0;
        for (const row of data) {
          map[row.lead_id] = (map[row.lead_id] || 0) + 1;
        }
        setProductCounts((prev) => ({ ...prev, ...map }));
      } catch {
        // Table not created yet — fail silently
      }
    })();
    return () => {
      active = false;
    };
  }, [visibleLeadIdsKey]);

  const availableStates = INDIAN_STATES;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedItems = items;

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const q = sanitizeSearch(searchQuery);
      const CHUNK_SIZE = 1000;
      const MAX_EXPORT_ROWS = 5000;
      const fetchAllChunks = async (buildQuery) => {
        const collected = [];
        for (let offset = 0; offset < MAX_EXPORT_ROWS; offset += CHUNK_SIZE) {
          const { data, error } = await buildQuery().range(offset, offset + CHUNK_SIZE - 1);
          if (error) throw error;
          const batch = Array.isArray(data) ? data : [];
          collected.push(...batch);
          if (batch.length < CHUNK_SIZE) break;
        }
        return collected;
      };

      let rows = [];
      let exportLabel = activeTab;
      if (activeTab === 'Warehouse') {
        const data = await fetchAllChunks(() => {
          let query = supabase
            .from('warehouses')
            .select('id, name, operator_name, state, district, address, capacity_total, unit, is_cold_storage');
          if (stateFilter !== 'all') query = query.eq('state', stateFilter);
          if (q) query = query.or(`name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,operator_name.ilike.%${q}%`);
          return query.order('state', { ascending: true }).order('name', { ascending: true }).order('id', { ascending: true });
        });
        rows = data.map((w) => ({
          ID: w.id,
          'Facility Name': w.name,
          Operator: w.operator_name || '',
          State: w.state || '',
          District: w.district || '',
          Address: w.address || '',
          Capacity: `${w.capacity_total || 0} ${w.unit || 'MT'}`,
          Type: w.is_cold_storage ? 'Cold Storage' : 'Dry Storage',
        }));
      } else if (activeTab === 'Excluded') {
        const isNoContact = excludedSubTab === 'no_contact';
        const isPartners = excludedSubTab === 'partners';
        const excludedTable = getExcludedTable(excludedSubTab);
        exportLabel = `Excluded_${excludedSubTab}`;
        const selectCols = isNoContact || isPartners
          ? 'id, organisation_name, agrowlink_role, category, state, district, address, commodities, registration_number, contact_name, phone, email, priority, onboarding_status'
          : 'id, organisation_name, agrowlink_role, category, state, district, address, commodities, registration_number, contact_name, phone, email, priority, onboarding_status, fail_reasons';
        const data = await fetchAllChunks(() => {
          let query = supabase.from(excludedTable).select(selectCols);
          if (stateFilter !== 'all') query = query.eq('state', stateFilter);
          if (priorityFilter !== 'all') query = query.ilike('priority', priorityFilter);
          if (statusFilter !== 'all') query = query.eq('onboarding_status', statusFilter);
          if (!isNoContact) query = applyContactFilter(query);
          if (q) {
            query = query.or(
              isNoContact
                ? `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%`
                : isPartners
                  ? `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`
                  : `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%,fail_reasons.ilike.%${q}%`
            );
          }
          return query.order('organisation_name', { ascending: true }).order('id', { ascending: true });
        });
        rows = data.map((l) => {
          const base = {
            ID: l.id,
            'Organisation Name': l.organisation_name,
            Role: l.agrowlink_role || '',
            Category: l.category || '',
            State: l.state || '',
            District: l.district || '',
            Address: l.address || '',
            Commodities: l.commodities || '',
            'Registration No': l.registration_number || '',
            'Contact Name': l.contact_name || '',
            Phone: l.phone || '',
            Email: l.email || '',
            Priority: l.priority || '',
            Status: l.onboarding_status || 'directory',
          };
          if (!isNoContact && !isPartners) {
            base['Excluded Reason'] = l.fail_reasons || '';
          }
          return base;
        });
      } else {
        const data = await fetchAllChunks(() => {
          let query = supabase
            .from('directory_leads')
            .select('id, organisation_name, agrowlink_role, category, state, district, address, commodities, registration_number, contact_name, phone, email, priority, onboarding_status');
          if (activeTab !== 'All') query = query.eq('agrowlink_role', activeTab);
          if (stateFilter !== 'all') query = query.eq('state', stateFilter);
          if (priorityFilter !== 'all') query = query.ilike('priority', priorityFilter);
          if (statusFilter !== 'all') query = query.eq('onboarding_status', statusFilter);
          query = applyContactFilter(query);
          if (q) {
            query = query.or(
              `organisation_name.ilike.%${q}%,district.ilike.%${q}%,state.ilike.%${q}%,commodities.ilike.%${q}%,contact_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`
            );
          }
          return query.order('state', { ascending: true }).order('organisation_name', { ascending: true }).order('id', { ascending: true });
        });
        rows = data.map((l) => ({
          ID: l.id,
          'Organisation Name': l.organisation_name,
          Role: l.agrowlink_role,
          Category: l.category || '',
          State: l.state || '',
          District: l.district || '',
          Address: l.address || '',
          Commodities: l.commodities || '',
          'Registration No': l.registration_number || '',
          'Contact Name': l.contact_name || '',
          Phone: l.phone || '',
          Email: l.email || '',
          Priority: l.priority || '',
          Status: l.onboarding_status || 'directory',
        }));
      }

      if (rows.length === 0) {
        toast.error('No records to export for current filters.');
        return;
      }

      const headers = Object.keys(rows[0]);
      const csvLines = [
        headers.join(','),
        ...rows.map((r) =>
          headers
            .map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`)
            .join(',')
        ),
      ];
      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeState = stateFilter === 'all' ? 'AllStates' : stateFilter.replace(/\s+/g, '_');
      a.href = url;
      a.download = `AgrowLink_${exportLabel}_${safeState}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (rows.length >= MAX_EXPORT_ROWS) {
        toast.success(`Exported first ${rows.length} ${exportLabel} records (max cap). Narrow filters to export more.`);
      } else {
        toast.success(`Exported ${rows.length} ${exportLabel} records to Excel (CSV).`);
      }
    } catch (err) {
      console.error('Export failed:', err);
      toast.error(err?.message || 'Failed to export Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleUpdateOnboardingStatus = async (leadId, nextStatus) => {
    try {
      const table = activeTab === 'Excluded' ? getExcludedTable(excludedSubTab) : 'directory_leads';
      const { error } = await supabase
        .from(table)
        .update({ onboarding_status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', leadId);
      if (error) throw error;
      setItems((prev) => prev.map((l) => (l.id === leadId ? { ...l, onboarding_status: nextStatus } : l)));
      toast.success(`Lead marked as ${nextStatus}.`);
    } catch (err) {
      toast.error(err?.message || 'Failed to update lead status.');
    }
  };

  return (
    <DashboardLayout currentUser={currentUser} onNavigate={onNavigate}>
      <div className="space-y-6 pb-24 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#0B3326] font-heading">
              All-India Ecosystem Directory
            </h1>
            <p className="text-sm text-[#566861] mt-1">
              Manage outreach, contact details, and credential onboarding for {counts.Seller + counts.Buyer + counts.Financier + counts.Transporter + counts.Partner} leads + {counts.Warehouse} warehouses ({counts.Seller + counts.Buyer + counts.Financier + counts.Transporter + counts.Partner + counts.Warehouse} total organisations).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Button
              variant={activeTab === 'Excluded' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => {
                if (activeTab === 'Excluded') {
                  setActiveTab('Seller');
                  setStateFilter('Tamil Nadu');
                } else {
                  setActiveTab('Excluded');
                  setStateFilter('all');
                }
                setCurrentPage(1);
              }}
              icon={AlertTriangle}
              iconPosition="left"
              className={`text-xs font-bold cursor-pointer ${
                activeTab === 'Excluded'
                  ? 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
                  : 'border-amber-500 text-amber-700 hover:bg-amber-50'
              }`}
            >
              Excluded{counts.Excluded > 0 ? ` (${counts.Excluded})` : ''}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              disabled={exporting}
              icon={Download}
              iconPosition="left"
              className="text-xs font-bold border-[#0B3326] text-[#0B3326] hover:bg-[#F2FBF6] cursor-pointer"
            >
              {exporting ? 'Exporting...' : 'Download Excel'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsBulkModalOpen(true)}
              icon={Upload}
              iconPosition="left"
              className="text-xs font-bold bg-[#0B3326] hover:bg-[#144B3A] text-white cursor-pointer"
            >
              Bulk Import Excel
            </Button>
          </div>
        </div>

        {/* 7 Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'Seller', label: `Sellers / FPOs (${counts.Seller})`, icon: Users },
            { id: 'Buyer', label: `Buyers / Traders (${counts.Buyer})`, icon: Building2 },
            { id: 'Financier', label: `Financiers (${counts.Financier})`, icon: Landmark },
            { id: 'Transporter', label: `Transporters (${counts.Transporter})`, icon: Truck },
            { id: 'Warehouse', label: `Warehouses & Cold (${counts.Warehouse})`, icon: Warehouse },
            { id: 'All', label: `All Leads (${counts.Seller + counts.Buyer + counts.Financier + counts.Transporter + counts.Partner})`, icon: Layers },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => { setActiveTab(tab.id); setCurrentPage(1); }}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
                  active ? 'bg-[#0B3326] text-white shadow-xs' : 'bg-white border border-[#E5EDE8] text-[#566861] hover:bg-[#F2FBF6]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Excluded Sub-Tabs */}
        {activeTab === 'Excluded' && (
          <div className="flex flex-wrap gap-2 bg-amber-50/70 border border-amber-200 rounded-2xl p-2">
            {[
              { id: 'malformed', label: `Malformed / Duplicate / Missing Name (${counts.ExcludedMalformed})` },
              { id: 'no_contact', label: `Missing Phone & Email (${counts.ExcludedNoContact})` },
              { id: 'partners', label: `Partners / Referrers (${counts.ExcludedPartners})` },
            ].map((sub) => (
              <button
                key={sub.id}
                onClick={() => { setExcludedSubTab(sub.id); setCurrentPage(1); }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                  excludedSubTab === sub.id
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-white border border-amber-200 text-amber-800 hover:bg-amber-100'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        {/* Filters */}
        <Card className="p-4 bg-white border border-[#E5EDE8] flex flex-col sm:flex-row flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#566861] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, district, commodity, email, phone..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E5EDE8] text-xs"
            />
          </div>
          <div className="w-full sm:w-52">
            <SearchableSelect
              options={[
                { value: 'all', label: `All States (${availableStates.length})` },
                ...availableStates.map((st) => ({ value: st, label: st })),
              ]}
              value={stateFilter}
              onChange={(val) => { setStateFilter(val); setCurrentPage(1); }}
              placeholder="Select State"
              searchPlaceholder="Search state..."
              buttonClassName="bg-[#F8FAF8] py-2 text-xs"
            />
          </div>
          {activeTab !== 'Warehouse' && (
            <>
              <div className="w-full sm:w-40">
                <SearchableSelect
                  options={[
                    { value: 'all', label: 'All Priorities' },
                    { value: 'High', label: 'High Priority' },
                    { value: 'Medium', label: 'Medium Priority' },
                    { value: 'Low', label: 'Low Priority' },
                  ]}
                  value={priorityFilter}
                  onChange={(val) => { setPriorityFilter(val); setCurrentPage(1); }}
                  placeholder="Priority"
                  searchPlaceholder="Search priority..."
                  buttonClassName="bg-[#F8FAF8] py-2 text-xs"
                />
              </div>
              <div className="w-full sm:w-48">
                <SearchableSelect
                  options={[
                    { value: 'all', label: 'All Outreach Status' },
                    { value: 'directory', label: 'Directory (Not Contacted)' },
                    { value: 'contacted', label: 'Contacted' },
                    { value: 'onboarded', label: 'Onboarded' },
                  ]}
                  value={statusFilter}
                  onChange={(val) => { setStatusFilter(val); setCurrentPage(1); }}
                  placeholder="Outreach Status"
                  searchPlaceholder="Search status..."
                  buttonClassName="bg-[#F8FAF8] py-2 text-xs"
                />
              </div>
              <div className="w-full sm:w-48">
                <SearchableSelect
                  options={[
                    { value: 'all', label: 'All Contacts' },
                    { value: 'phone_and_email', label: 'Has Phone & Email' },
                    { value: 'phone', label: 'Has Phone Only+' },
                    { value: 'email', label: 'Has Email Only+' },
                  ]}
                  value={contactFilter}
                  onChange={(val) => { setContactFilter(val); setCurrentPage(1); }}
                  placeholder="Contact Info"
                  searchPlaceholder="Filter contacts..."
                  buttonClassName="bg-[#F8FAF8] py-2 text-xs"
                />
              </div>
            </>
          )}
        </Card>

        {/* Top Pagination Bar */}
        {!loading && totalCount > 0 && (
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalCount}
            itemsPerPage={pageSize}
            onPageChange={setCurrentPage}
          />
        )}

        {/* Table */}
        <Card className="bg-white border border-[#E5EDE8] overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-[#566861]">Loading directory...</div>
          ) : paginatedItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#566861]">No matching records found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#0B3326] text-white">
                  <tr>
                    <th className="py-3 px-4">Organisation / Facility</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-4">{activeTab === 'Warehouse' ? 'Capacity & Type' : 'Commodities & Reg'}</th>
                    <th className="py-3 px-4">{activeTab === 'Warehouse' ? 'Category' : 'Contact (Admin Only)'}</th>
                    <th className="py-3 px-4 w-[176px] whitespace-nowrap text-left">{activeTab === 'Warehouse' ? 'Status' : 'Outreach'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EDE8]">
                  {paginatedItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F8FAF8]">
                      <td className="py-3 px-4 font-bold text-[#0B3326]">
                        <div className="flex items-center gap-2.5">
                          {activeTab !== 'Warehouse' && item.logo_url ? (
                            <img
                              src={item.logo_url}
                              alt={item.organisation_name}
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              className="w-8 h-8 rounded-lg object-contain bg-white border border-[#E5EDE8] p-0.5 shrink-0"
                            />
                          ) : null}
                          <div>
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className="text-left font-bold text-[#0B3326] hover:text-emerald-700 hover:underline cursor-pointer"
                            >
                              {activeTab === 'Warehouse' ? item.name : item.organisation_name}
                            </button>
                            <span className="block text-[10px] font-normal text-[#566861] mt-0.5">
                              {activeTab === 'Warehouse' ? item.id : `${item.id}${activeTab === 'All' && item.agrowlink_role ? ` • ${item.agrowlink_role}` : ''} • ${item.category || ''}`}
                            </span>
                            {activeTab === 'Excluded' && item.fail_reasons && (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium">
                                {item.fail_reasons}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#14211D]">
                        {[item.district, item.state].filter(Boolean).join(', ')}
                        {item.address && (
                          <span className="block text-[10px] text-[#566861] mt-0.5 line-clamp-1" title={item.address}>
                            {item.address}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#566861]">
                        {activeTab === 'Warehouse'
                          ? `${Number(item.capacity_total || 0).toLocaleString('en-IN')} ${item.unit || 'MT'} (${item.is_cold_storage ? 'Cold' : 'Dry'})`
                          : (
                            <div>
                              <span className="text-[#14211D] block">{item.commodities || '—'}</span>
                              {item.registration_number && <span className="font-mono text-[10px]">{item.registration_number}</span>}
                            </div>
                          )}
                      </td>
                      <td className="py-3 px-4">
                        {activeTab === 'Warehouse' ? (
                          <span className="text-[#566861]">{item.operator_name || 'Directory'}</span>
                        ) : (
                          <div className="space-y-0.5">
                            {item.contact_name && <div className="font-semibold text-[#14211D]">{item.contact_name}</div>}
                            {item.phone && <div className="flex items-center gap-1 text-[#566861]"><Phone className="w-3 h-3" /> {item.phone}</div>}
                            {item.email && <div className="flex items-center gap-1 text-[#566861]"><Mail className="w-3 h-3" /> {item.email}</div>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        {activeTab === 'Warehouse' ? (
                          <Badge variant="emerald" size="xs">Directory</Badge>
                        ) : (() => {
                          const currentStatus = item.onboarding_status || 'directory';
                          const statusClasses =
                            currentStatus === 'onboarded'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                              : currentStatus === 'contacted'
                                ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100';
                          const isOnboarded = currentStatus === 'onboarded';
                          return (
                            <div className="flex flex-col gap-2 w-[152px]">
                              <div className="relative">
                                <select
                                  aria-label={`Outreach status for ${item.organisation_name}`}
                                  value={currentStatus}
                                  onChange={(e) => handleUpdateOnboardingStatus(item.id, e.target.value)}
                                  className={`w-full appearance-none rounded-lg border pl-2.5 pr-7 py-1.5 text-[11px] font-bold cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-[#0B3326]/20 ${statusClasses}`}
                                >
                                  <option value="directory">Directory</option>
                                  <option value="contacted">Contacted</option>
                                  <option value="onboarded">Onboarded</option>
                                </select>
                                <ChevronDown className="w-3.5 h-3.5 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 opacity-70" />
                              </div>
                              <button
                                type="button"
                                onClick={() => setLoginModalLead(item)}
                                title={
                                  isOnboarded
                                    ? 'View saved login credentials, copy/share, or reset password'
                                    : 'Create login credentials directly (no email verification)'
                                }
                                className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                                  isOnboarded
                                    ? 'bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                                    : 'bg-[#0B3326] border border-[#0B3326] text-white hover:bg-[#144B3A]'
                                }`}
                              >
                                <KeyRound className="w-3 h-3 shrink-0" />
                                <span>{isOnboarded ? 'Login / Share' : 'Create Login'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setProductsModalLead(item)}
                                title="Save onboarding draft products (name, price, photo, optional volume)"
                                className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold border cursor-pointer transition-colors ${
                                  (productCounts[item.id] || 0) > 0
                                    ? 'bg-[#EBF5F0] border-[#10B981]/50 text-[#0B3326] hover:bg-[#DCEFE5]'
                                    : 'bg-white border-[#DCE5DF] text-[#566861] hover:bg-[#F8FAF8] hover:text-[#0B3326]'
                                }`}
                              >
                                <Package className="w-3 h-3 shrink-0" />
                                <span>
                                  {(productCounts[item.id] || 0) > 0
                                    ? `Products (${productCounts[item.id]})`
                                    : 'Products'}
                                </span>
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalCount}
          itemsPerPage={pageSize}
          onPageChange={setCurrentPage}
        />

        <DirectoryBulkUploadModal
          isOpen={isBulkModalOpen}
          onClose={() => setIsBulkModalOpen(false)}
          onImported={() => { loadCounts(); loadDirectory(); }}
        />

        <DirectoryDetailModal
          isOpen={Boolean(selectedItem)}
          onClose={() => setSelectedItem(null)}
          item={selectedItem}
          isWarehouse={activeTab === 'Warehouse'}
          tableName={activeTab === 'Excluded' ? getExcludedTable(excludedSubTab) : 'directory_leads'}
          onUpdated={(updated, wasWarehouse) => {
            setSelectedItem(updated);
            if (!wasWarehouse && activeTab !== 'All' && activeTab !== 'Excluded' && updated.agrowlink_role !== activeTab) {
              setSelectedItem(null);
              setItems((prev) => prev.filter((row) => row.id !== updated.id));
              setTotalCount((prev) => Math.max(0, prev - 1));
              loadCounts();
              return;
            }
            setItems((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
          }}
        />

        <CreateLeadLoginModal
          isOpen={Boolean(loginModalLead)}
          lead={loginModalLead}
          onClose={() => setLoginModalLead(null)}
          onCreated={(leadId, newEmail, wasReset, newPhone) => {
            const hasRealNewEmail = newEmail && !/^\d{10}@phone\.agrowlink\.in$/i.test(newEmail);
            setItems((prev) =>
              prev.map((row) =>
                row.id === leadId
                  ? {
                      ...row,
                      onboarding_status: 'onboarded',
                      ...(hasRealNewEmail ? { email: newEmail } : {}),
                      ...(newPhone ? { phone: newPhone } : {}),
                    }
                  : row
              )
            );
            toast.success(
              wasReset
                ? 'Password updated & saved for quick sharing!'
                : 'Direct login created! Ready to copy & share.'
            );
          }}
        />

        <LeadProductsModal
          isOpen={Boolean(productsModalLead)}
          lead={productsModalLead}
          currentUser={currentUser}
          onClose={() => setProductsModalLead(null)}
          onCountChange={(leadId, nextCount) => {
            setProductCounts((prev) => ({ ...prev, [leadId]: nextCount }));
          }}
        />
      </div>
    </DashboardLayout>
  );
}
