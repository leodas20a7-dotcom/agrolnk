import React, { useState, useEffect, useMemo } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Pagination from '../../components/ui/Pagination';
import SearchableSelect from '../../components/ui/SearchableSelect';
import DirectoryBulkUploadModal from '../../components/admin/DirectoryBulkUploadModal';
import DirectoryDetailModal from '../../components/admin/DirectoryDetailModal';
import { Building2, Users, Warehouse, Handshake, Search, Phone, Mail, CheckCircle2, Clock, Upload, Landmark, Truck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toast } from '../../context/ToastContext';

export default function AdminDirectory({ currentUser, onNavigate }) {
  const [activeTab, setActiveTab] = useState('Seller'); // 'Seller' | 'Buyer' | 'Partner' | 'Warehouse'
  const [leads, setLeads] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('Tamil Nadu');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const pageSize = 10;

  const loadDirectory = async () => {
    setLoading(true);
    try {
      const [{ data: leadBatch1 }, { data: leadBatch2 }, { data: leadBatch3 }, { data: whRows }] = await Promise.all([
        supabase.from('directory_leads').select('*').order('state', { ascending: true }).order('organisation_name', { ascending: true }).range(0, 999),
        supabase.from('directory_leads').select('*').order('state', { ascending: true }).order('organisation_name', { ascending: true }).range(1000, 1999),
        supabase.from('directory_leads').select('*').order('state', { ascending: true }).order('organisation_name', { ascending: true }).range(2000, 2999),
        supabase.from('warehouses').select('id, name, operator_name, state, district, address, capacity_total, unit, is_cold_storage, remarks').order('state', { ascending: true }).order('name', { ascending: true }).range(0, 999),
      ]);
      const allLeads = [
        ...(Array.isArray(leadBatch1) ? leadBatch1 : []),
        ...(Array.isArray(leadBatch2) ? leadBatch2 : []),
        ...(Array.isArray(leadBatch3) ? leadBatch3 : []),
      ];
      setLeads(allLeads);
      setWarehouses(Array.isArray(whRows) ? whRows : []);
    } catch (err) {
      console.error('Failed to load directory:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDirectory();
  }, []);

  const normalizedLeads = useMemo(() => (
    leads.map((r) => {
      const roleRaw = String(r.agrowlink_role || '').toLowerCase();
      const normRole = roleRaw.includes('seller')
        ? 'Seller'
        : roleRaw.includes('buyer')
        ? 'Buyer'
        : roleRaw.includes('financier')
        ? 'Financier'
        : roleRaw.includes('transporter')
        ? 'Transporter'
        : 'Partner';
      return { ...r, normRole };
    })
  ), [leads]);

  const counts = useMemo(() => ({
    Seller: normalizedLeads.filter((l) => l.normRole === 'Seller').length,
    Buyer: normalizedLeads.filter((l) => l.normRole === 'Buyer').length,
    Financier: normalizedLeads.filter((l) => l.normRole === 'Financier').length,
    Transporter: normalizedLeads.filter((l) => l.normRole === 'Transporter').length,
    Partner: normalizedLeads.filter((l) => l.normRole === 'Partner').length,
    Warehouse: warehouses.length,
  }), [normalizedLeads, warehouses]);

  const availableStates = useMemo(() => {
    const set = new Set();
    if (activeTab === 'Warehouse') {
      warehouses.forEach((w) => { if (w.state) set.add(w.state); });
    } else {
      normalizedLeads.filter((l) => l.normRole === activeTab).forEach((l) => { if (l.state) set.add(l.state); });
    }
    return Array.from(set).sort();
  }, [activeTab, normalizedLeads, warehouses]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (activeTab === 'Warehouse') {
      return warehouses.filter((w) => {
        if (stateFilter !== 'all' && w.state !== stateFilter) return false;
        if (q) {
          const hay = `${w.name || ''} ${w.district || ''} ${w.state || ''} ${w.operator_name || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }
    return normalizedLeads.filter((l) => {
      if (l.normRole !== activeTab) return false;
      if (stateFilter !== 'all' && l.state !== stateFilter) return false;
      if (priorityFilter !== 'all' && String(l.priority || '').toLowerCase() !== priorityFilter.toLowerCase()) return false;
      if (statusFilter !== 'all' && (l.onboarding_status || 'directory') !== statusFilter) return false;
      if (q) {
        const hay = `${l.organisation_name || ''} ${l.district || ''} ${l.state || ''} ${l.commodities || ''} ${l.contact_name || ''} ${l.email || ''} ${l.phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeTab, warehouses, normalizedLeads, stateFilter, priorityFilter, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const paginatedItems = filteredItems.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleUpdateOnboardingStatus = async (leadId, nextStatus) => {
    try {
      const { error } = await supabase
        .from('directory_leads')
        .update({ onboarding_status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', leadId);
      if (error) throw error;
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, onboarding_status: nextStatus } : l)));
      toast.success(`Lead marked as ${nextStatus}.`);
    } catch (err) {
      toast.error(err?.message || 'Failed to update lead status.');
    }
  };

  return (
    <DashboardLayout currentUser={currentUser} onNavigate={onNavigate}>
      <div className="space-y-6 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#0B3326] font-heading">
              All-India Ecosystem Directory
            </h1>
            <p className="text-sm text-[#566861] mt-1">
              Manage outreach, contact details, and credential onboarding for {counts.Seller + counts.Buyer + counts.Financier + counts.Transporter + counts.Partner + counts.Warehouse} organisations.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsBulkModalOpen(true)}
            icon={Upload}
            iconPosition="left"
            className="text-xs font-bold bg-[#0B3326] hover:bg-[#144B3A] text-white shrink-0 cursor-pointer"
          >
            Bulk Import Excel
          </Button>
        </div>

        {/* 6 Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'Seller', label: `Sellers / FPOs (${counts.Seller})`, icon: Users },
            { id: 'Buyer', label: `Buyers / Traders (${counts.Buyer})`, icon: Building2 },
            { id: 'Financier', label: `Financiers (${counts.Financier})`, icon: Landmark },
            { id: 'Transporter', label: `Transporters (${counts.Transporter})`, icon: Truck },
            { id: 'Partner', label: `Partners (${counts.Partner})`, icon: Handshake },
            { id: 'Warehouse', label: `Warehouses & Cold (${counts.Warehouse})`, icon: Warehouse },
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

        {/* Filters */}
        <Card className="p-4 bg-white border border-[#E5EDE8] flex flex-col sm:flex-row flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#566861] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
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
            </>
          )}
        </Card>

        {/* Top Pagination Bar */}
        {!loading && filteredItems.length > 0 && (
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredItems.length}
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
                    <th className="py-3 px-4 text-center">{activeTab === 'Warehouse' ? 'Status' : 'Outreach'}</th>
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
                              {activeTab === 'Warehouse' ? item.id : `${item.id} • ${item.category || ''}`}
                            </span>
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
                      <td className="py-3 px-4 text-center">
                        {activeTab === 'Warehouse' ? (
                          <Badge variant="emerald" size="xs">Directory</Badge>
                        ) : (
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            <Badge
                              variant={item.onboarding_status === 'onboarded' ? 'emerald' : item.onboarding_status === 'contacted' ? 'amber' : 'secondary'}
                              size="xs"
                            >
                              {item.onboarding_status || 'directory'}
                            </Badge>
                            {item.onboarding_status !== 'contacted' && item.onboarding_status !== 'onboarded' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleUpdateOnboardingStatus(item.id, 'contacted')}
                                className="text-[10px] py-1 px-2 cursor-pointer"
                              >
                                <Clock className="w-3 h-3 mr-1" /> Contacted
                              </Button>
                            )}
                            {item.onboarding_status !== 'onboarded' && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => handleUpdateOnboardingStatus(item.id, 'onboarded')}
                                className="text-[10px] py-1 px-2 bg-emerald-700 text-white cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3 mr-1" /> Onboarded
                              </Button>
                            )}
                            {(item.onboarding_status === 'contacted' || item.onboarding_status === 'onboarded') && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleUpdateOnboardingStatus(item.id, 'directory')}
                                className="text-[10px] py-1 px-2 border-[#CBD7D0] text-[#566861] hover:bg-[#F8FAF8] cursor-pointer"
                                title="Reset back to directory"
                              >
                                Reset
                              </Button>
                            )}
                          </div>
                        )}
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
          totalItems={filteredItems.length}
          itemsPerPage={pageSize}
          onPageChange={setCurrentPage}
        />

        <DirectoryBulkUploadModal
          isOpen={isBulkModalOpen}
          onClose={() => setIsBulkModalOpen(false)}
          onImported={loadDirectory}
        />

        <DirectoryDetailModal
          isOpen={Boolean(selectedItem)}
          onClose={() => setSelectedItem(null)}
          item={selectedItem}
          isWarehouse={activeTab === 'Warehouse'}
          onUpdated={(updated, isWh) => {
            setSelectedItem(updated);
            if (isWh) {
              setWarehouses((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
            } else {
              setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
            }
          }}
        />
      </div>
    </DashboardLayout>
  );
}
