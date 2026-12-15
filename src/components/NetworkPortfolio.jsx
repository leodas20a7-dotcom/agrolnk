import React, { useState, useEffect } from 'react';
import { Building2, Users, Warehouse, Handshake, Search, MapPin, Package, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase } from '../lib/supabase';

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

export default function NetworkPortfolio({ onJoin }) {
  const [stats, setStats] = useState({ sellers: 747, buyers: 880, partners: 147, warehouses: 444, total: 2218, states_count: 35 });
  const [roleFilter, setRoleFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const pageSize = 12;

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    supabase.rpc('get_public_network_stats').then(({ data }) => {
      if (data && typeof data === 'object') {
        setStats(data);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    supabase
      .rpc('get_public_network_directory', {
        p_role: roleFilter,
        p_state: stateFilter,
        p_search: debouncedSearch,
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
      })
      .then(({ data, error }) => {
        if (!active) return;
        if (!error && Array.isArray(data)) {
          setItems(data);
          setTotalCount(Number(data[0]?.total_count || 0));
        } else {
          setItems([]);
          setTotalCount(0);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [roleFilter, stateFilter, debouncedSearch, page]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const roleBadgeClass = (role) => {
    if (role === 'Seller') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (role === 'Buyer') return 'bg-blue-50 text-blue-800 border-blue-200';
    if (role === 'Warehouse') return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-purple-50 text-purple-800 border-purple-200';
  };

  return (
    <section id="network-portfolio" className="py-16 sm:py-20 bg-white border-t border-[#E5EDE8]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold uppercase tracking-wider">
            All-India Ecosystem Network
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading">
            {Number(stats.total || 0).toLocaleString('en-IN')}+ Verified Agri-Organisations Across {stats.states_count || 35} States &amp; UTs
          </h2>
          <p className="text-sm text-[#566861]">
            Explore our pan-India network of FPOs, APMC/e-NAM Traders, Onboarding Partners, and Warehouses &amp; Cold Storages.
          </p>
        </div>

        {/* Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { id: 'Seller', label: 'Sellers (FPOs / FPCs)', count: stats.sellers, icon: Users, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
            { id: 'Buyer', label: 'Buyers (Traders)', count: stats.buyers, icon: Building2, color: 'text-blue-700 bg-blue-50 border-blue-200' },
            { id: 'Warehouse', label: 'Warehouses & Cold', count: stats.warehouses, icon: Warehouse, color: 'text-amber-700 bg-amber-50 border-amber-200' },
            { id: 'Partner', label: 'Partners (Section 8)', count: stats.partners, icon: Handshake, color: 'text-purple-700 bg-purple-50 border-purple-200' },
          ].map((card) => {
            const Icon = card.icon;
            const isSelected = roleFilter === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => { setRoleFilter(isSelected ? 'all' : card.id); setPage(1); }}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  isSelected ? 'border-[#0B3326] bg-[#F2FBF6] shadow-xs' : 'border-[#E5EDE8] bg-[#F8FAF8] hover:border-[#10B981]/50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className={`p-2 rounded-xl border ${card.color}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="text-xl sm:text-2xl font-extrabold text-[#0B3326]">
                    {Number(card.count || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="text-xs font-bold text-[#14211D]">{card.label}</div>
              </button>
            );
          })}
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-[#F8FAF8] p-3 rounded-2xl border border-[#E5EDE8]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#566861] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search organisation, district, or commodity..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#E5EDE8] text-xs text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded-xl bg-white border border-[#E5EDE8] text-xs font-semibold text-[#14211D]"
          >
            <option value="all">All Roles</option>
            <option value="Seller">Sellers (FPOs)</option>
            <option value="Buyer">Buyers (Traders)</option>
            <option value="Warehouse">Warehouses &amp; Cold</option>
            <option value="Partner">Partners (Section 8)</option>
          </select>
          <select
            value={stateFilter}
            onChange={(e) => { setStateFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded-xl bg-white border border-[#E5EDE8] text-xs font-semibold text-[#14211D]"
          >
            <option value="all">All States &amp; UTs</option>
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>

        {/* Directory Grid */}
        {loading ? (
          <div className="py-12 text-center text-sm text-[#566861]">Loading network directory...</div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#566861] bg-[#F8FAF8] rounded-2xl border border-[#E5EDE8]">
            No organisations matched your filter. Try clearing the search or selecting All States.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] hover:border-[#10B981]/50 transition-all space-y-2.5 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${roleBadgeClass(item.agrowlink_role)}`}>
                    {item.agrowlink_role}
                  </span>
                  <span className="text-[11px] font-medium text-[#566861] truncate max-w-[160px]">
                    {item.category}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-[#0B3326] line-clamp-2">
                  {item.organisation_name}
                </h3>
                <div className="text-xs text-[#566861] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <span className="truncate">
                    {[item.district, item.state].filter(Boolean).join(', ') || 'India'}
                  </span>
                </div>
                {item.commodities && (
                  <div className="text-[11px] text-[#566861] flex items-center gap-1.5 pt-1 border-t border-[#E5EDE8]">
                    <Package className="w-3.5 h-3.5 text-[#566861] shrink-0" />
                    <span className="truncate">{item.commodities}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Pagination & Join CTA */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
          <div className="flex items-center gap-2 text-xs text-[#566861]">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-2 rounded-xl border border-[#E5EDE8] bg-white disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-semibold">
              Page {page} of {totalPages} ({totalCount.toLocaleString('en-IN')} records)
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-2 rounded-xl border border-[#E5EDE8] bg-white disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {onJoin && (
            <button
              type="button"
              onClick={onJoin}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B3326] hover:bg-[#144B3A] text-white text-xs font-bold cursor-pointer shadow-xs"
            >
              <span>Claim Your Organisation / Join AgroLnk</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
