import React, { useState, useEffect, useRef } from 'react';
import { Building2, Users, Warehouse, Handshake, MapPin, Package, ArrowRight, Landmark, Truck } from 'lucide-react';
import { supabase } from '../lib/supabase';

const FALLBACK_TOP_10 = [
  { id: 'f1', organisation_name: 'Nahar Cold Storage, Thadagam Road', agrowlink_role: 'Warehouse', category: 'Cold Storage', district: 'Coimbatore', state: 'Tamil Nadu', commodities: '1,500 MT Multi-Commodity Cold' },
  { id: 'f2', organisation_name: 'ASA Cold Storage, Krishnagiri', agrowlink_role: 'Warehouse', category: 'Cold Storage', district: 'Krishnagiri', state: 'Tamil Nadu', commodities: '5,000 MT Multi-Commodity Cold' },
  { id: 'f3', organisation_name: 'Raja Cold Storage', agrowlink_role: 'Warehouse', category: 'NHB Subsidized', district: 'Ariyalur', state: 'Tamil Nadu', commodities: '4,111.28 MT Cold Storage' },
  { id: 'f4', organisation_name: 'Alangulam Farmers Producer Company Limited', agrowlink_role: 'Seller', category: 'FPO / FPC', district: 'Tenkasi', state: 'Tamil Nadu', commodities: 'Grains, Pulses & Spices' },
  { id: 'f5', organisation_name: 'Trichy Cold Storage Pvt Ltd', agrowlink_role: 'Warehouse', category: 'NHB Subsidized', district: 'Tiruchirappalli', state: 'Tamil Nadu', commodities: '4,869.50 MT Cold Storage' },
  { id: 'f6', organisation_name: 'Sri Krishna Cold Storage, Paranattamangalam', agrowlink_role: 'Warehouse', category: 'Cold Storage', district: 'Salem', state: 'Tamil Nadu', commodities: '5,300 MT Multi-Commodity Cold' },
  { id: 'f7', organisation_name: 'New Vennila Cold Storage', agrowlink_role: 'Warehouse', category: 'Cold Storage', district: 'Krishnagiri', state: 'Tamil Nadu', commodities: '3,200 MT Multi-Commodity Cold' },
  { id: 'f8', organisation_name: 'Annapoorani Cold Storage Pvt Ltd', agrowlink_role: 'Warehouse', category: 'NHB Subsidized', district: 'Thanjavur', state: 'Tamil Nadu', commodities: '3,077 MT Cold Storage' },
  { id: 'f9', organisation_name: 'ADR Cold Storage, SIDCO Estate, Kappalur', agrowlink_role: 'Warehouse', category: 'Cold Storage', district: 'Madurai', state: 'Tamil Nadu', commodities: '2,327 MT Multi-Commodity Cold' },
  { id: 'f10', organisation_name: 'Raj Vignesh Cold Storage Pvt Ltd', agrowlink_role: 'Warehouse', category: 'Cold Storage', district: 'Salem', state: 'Tamil Nadu', commodities: '2,500 MT Multi-Commodity Cold' },
];

export default function NetworkPortfolio({ onJoin }) {
  const [stats, setStats] = useState({ sellers: 1107, buyers: 864, financiers: 125, transporters: 23, warehouses: 444, total: 2563, states_count: 35 });
  const [selectedRole, setSelectedRole] = useState('all');
  const [topItems, setTopItems] = useState(FALLBACK_TOP_10);
  const [loadingRole, setLoadingRole] = useState(false);
  const roleCacheRef = useRef({});
  const requestIdRef = useRef(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase.rpc('get_public_network_stats');
        if (active && !error && data && typeof data === 'object' && Number(data.total || 0) > 0) {
          setStats(data);
        }
      } catch {
        // Keep initial fallback stats
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const reqId = ++requestIdRef.current;
    if (roleCacheRef.current[selectedRole]) {
      setTopItems(roleCacheRef.current[selectedRole]);
      setLoadingRole(false);
      return;
    }

    setLoadingRole(true);
    (async () => {
      try {
        const { data, error } = await supabase.rpc('get_public_network_directory', {
          p_role: selectedRole,
          p_state: selectedRole === 'Financier' || selectedRole === 'Transporter' ? 'all' : 'Tamil Nadu',
          p_search: '',
          p_limit: 10,
          p_offset: 0,
        });
        if (reqId !== requestIdRef.current) return;
        if (!error && Array.isArray(data)) {
          const filtered = data.filter((item) => item.agrowlink_role !== 'Partner');
          const nextItems = filtered.slice(0, 10);
          if (nextItems.length > 0) {
            roleCacheRef.current[selectedRole] = nextItems;
            setTopItems(nextItems);
          } else {
            const roleFallback = FALLBACK_TOP_10.filter(
              (item) => selectedRole === 'all' || item.agrowlink_role === selectedRole
            );
            setTopItems(roleFallback);
          }
        } else {
          const roleFallback = FALLBACK_TOP_10.filter(
            (item) => selectedRole === 'all' || item.agrowlink_role === selectedRole
          );
          setTopItems(roleFallback);
        }
      } catch {
        if (reqId !== requestIdRef.current) return;
        const roleFallback = FALLBACK_TOP_10.filter(
          (item) => selectedRole === 'all' || item.agrowlink_role === selectedRole
        );
        setTopItems(roleFallback);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoadingRole(false);
        }
      }
    })();

    return () => {
      requestIdRef.current += 1;
    };
  }, [selectedRole]);

  const roleBadgeClass = (role) => {
    if (role === 'Seller') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (role === 'Buyer') return 'bg-blue-50 text-blue-800 border-blue-200';
    if (role === 'Warehouse') return 'bg-amber-50 text-amber-800 border-amber-200';
    if (role === 'Financier') return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    if (role === 'Transporter') return 'bg-orange-50 text-orange-800 border-orange-200';
    return 'bg-purple-50 text-purple-800 border-purple-200';
  };

  const getInitials = (name = '') => {
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'AG';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  };

  const marqueeItems = [...topItems, ...topItems];

  return (
    <section id="network-portfolio" className="py-16 sm:py-20 bg-white border-t border-[#E5EDE8] overflow-hidden">
      <style>{`
        @keyframes agrolnk-marquee {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        .agrolnk-marquee-track {
          display: flex;
          width: max-content;
          animation: agrolnk-marquee 42s linear infinite;
        }
        .agrolnk-marquee-wrap:hover .agrolnk-marquee-track {
          animation-play-state: paused;
        }
      `}</style>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold uppercase tracking-wider">
            All-India Ecosystem Network
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading">
            {Number(stats.total || 0).toLocaleString('en-IN')}+ Verified Agri-Organisations Across {stats.states_count || 35} States &amp; UTs
          </h2>
          <p className="text-sm text-[#566861]">
            Trusted by leading FPOs, APMC/e-NAM Traders, Financial Institutions, Transporters, and Warehouses &amp; Cold Storages across India.
          </p>
        </div>

        {/* 5 Small Category Filter Buttons (No Counts, No Section 8 Partners on Landing) */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {[
            { id: 'Seller', label: 'Sellers (FPOs / FPCs)', icon: Users },
            { id: 'Buyer', label: 'Buyers (Traders)', icon: Building2 },
            { id: 'Financier', label: 'Financial Institutions', icon: Landmark },
            { id: 'Transporter', label: 'Transporters', icon: Truck },
            { id: 'Warehouse', label: 'Warehouses & Cold', icon: Warehouse },
          ].map((btn) => {
            const Icon = btn.icon;
            const isActive = selectedRole === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setSelectedRole(isActive ? 'all' : btn.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#0B3326] text-white border-[#0B3326] shadow-xs'
                    : 'bg-[#F8FAF8] text-[#14211D] border-[#E5EDE8] hover:border-[#10B981] hover:bg-[#F2FBF6]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-[#34D399]' : 'text-[#10B981]'}`} />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>

        {/* Smooth Animated Top 10 Marquee */}
        <div className="relative agrolnk-marquee-wrap">
          <div className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-white to-transparent z-10" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-white to-transparent z-10" />

          {loadingRole && topItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#566861]">Loading organisations...</div>
          ) : marqueeItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#566861]">No organisations found for this category yet.</div>
          ) : (
          <div className={`agrolnk-marquee-track gap-4 py-2 transition-opacity ${loadingRole ? 'opacity-60' : 'opacity-100'}`}>
            {marqueeItems.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="w-72 sm:w-80 shrink-0 p-5 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] hover:border-[#10B981] hover:shadow-md hover:-translate-y-1 transition-all duration-300 space-y-2.5 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold border ${roleBadgeClass(item.agrowlink_role)}`}>
                    {item.agrowlink_role}
                  </span>
                  <span className="text-[11px] font-medium text-[#566861] truncate max-w-[140px]">
                    {item.category}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {item.logo_url ? (
                    <img
                      src={item.logo_url}
                      alt={item.organisation_name}
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      className="w-10 h-10 rounded-xl object-contain bg-white border border-[#E5EDE8] p-1 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-[#EBF5F0] border border-[#CBD7D0] flex items-center justify-center text-xs font-extrabold text-[#0B3326] shrink-0">
                      {getInitials(item.organisation_name)}
                    </div>
                  )}
                  <h3 className="text-sm font-bold text-[#0B3326] line-clamp-2">
                    {item.organisation_name}
                  </h3>
                </div>
                <div className="text-xs text-[#566861] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <span className="truncate">
                    {[item.district, item.state].filter(Boolean).join(', ') || 'India'}
                  </span>
                </div>
                {item.commodities && (
                  <div className="text-[11px] text-[#566861] flex items-center gap-1.5 pt-1.5 border-t border-[#E5EDE8]">
                    <Package className="w-3.5 h-3.5 text-[#566861] shrink-0" />
                    <span className="truncate">{item.commodities}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
          )}
        </div>

        {/* Join CTA */}
        {onJoin && (
          <div className="text-center pt-2">
            <button
              type="button"
              onClick={onJoin}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0B3326] hover:bg-[#144B3A] text-white text-xs font-bold cursor-pointer shadow-sm transition-all hover:scale-[1.02]"
            >
              <span>Claim Your Organisation / Join AgroLnk</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
