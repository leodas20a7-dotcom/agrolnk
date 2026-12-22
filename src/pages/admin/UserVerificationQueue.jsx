import React, { useState, useEffect } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import {
  UserCheck,
  Search,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  User,
  Building2,
  Truck,
  Landmark,
  FileText,
  Eye,
  X,
  ExternalLink,
  Download,
  LayoutGrid,
  List,
  Phone,
  Mail,
  MapPin,
  Calendar,
  CalendarDays,
  Filter,
  Copy,
  Check,
  CreditCard,
  Edit3,
  Save,
  Building
} from 'lucide-react';
import { getAllKYCUsers, updateKYCStatus, extractUserDocuments, updateUserVANProvision } from '../../utils/admin';
import DocumentViewerModal from '../../components/admin/DocumentViewerModal';
import Pagination from '../../components/ui/Pagination';
import { showGlobalLoader, hideGlobalLoader } from '../../context/LoadingContext';
import { supabase } from '../../lib/supabase';
import { invalidateCache } from '../../utils/requestCache';

export default function UserVerificationQueue({ currentUser, onNavigate }) {
  const user = currentUser || {};

  const [kycUsers, setKycUsers] = useState([]);
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' | 'verified' | 'all'
  const [roleFilter, setRoleFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all'); // 'all' | 'today' | 'week' | 'month' | 'custom'
  const [customDate, setCustomDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 6;
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('agrolnk_admin_kyc_viewmode') || 'rows';
    } catch {
      return 'rows';
    }
  }); // default: 'rows'
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [selectedUserForDocs, setSelectedUserForDocs] = useState(null);
  const [inspectingDoc, setInspectingDoc] = useState(null); // { doc, user }

  // Virtual Account Number (VAN) Provision State
  const [isEditingVan, setIsEditingVan] = useState(false);
  const [vanFormData, setVanFormData] = useState({
    vanStatus: 'pending_bank_approval',
    virtualAccountNumber: '',
    virtualAccountIfsc: '',
    vanBankName: '',
    vanNotes: '',
  });
  const [vanSaving, setVanSaving] = useState(false);
  const [copiedVanField, setCopiedVanField] = useState(null);

  useEffect(() => {
    if (selectedUserForDocs) {
      setIsEditingVan(false);
      setVanFormData({
        vanStatus: selectedUserForDocs.vanStatus || 'pending_bank_approval',
        virtualAccountNumber: selectedUserForDocs.virtualAccountNumber || '',
        virtualAccountIfsc: selectedUserForDocs.virtualAccountIfsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || '',
        vanBankName: selectedUserForDocs.vanBankName || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'Escrow Nodal Bank',
        vanNotes: selectedUserForDocs.vanNotes || '',
      });
    }
  }, [selectedUserForDocs?.id]);

  const handleSaveVan = async () => {
    if (!selectedUserForDocs) return;
    setVanSaving(true);
    try {
      const updated = await updateUserVANProvision(selectedUserForDocs.id, vanFormData);
      setSelectedUserForDocs((prev) => ({ ...prev, ...updated }));
      setFeedbackMessage(`Virtual account provision saved for ${selectedUserForDocs.name}.`);
      setIsEditingVan(false);
      await loadKYC(false);
    } catch (err) {
      console.error('Failed to save VAN:', err);
      setFeedbackIsError(true);
      setFeedbackMessage(err?.message || 'Failed to save Virtual Account details. Please try again.');
    } finally {
      setVanSaving(false);
    }
  };

  const handleGenerateDefaultVan = () => {
    const prefix = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_VAN_PREFIX) || 'AGRO';
    const cleanId = (selectedUserForDocs?.id || 'USER').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const generatedVan = `${prefix}${cleanId}${randomSuffix}`;
    setVanFormData((prev) => ({
      ...prev,
      virtualAccountNumber: generatedVan,
      vanStatus: 'active',
      virtualAccountIfsc: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || '',
      vanBankName: (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'Escrow Nodal Bank',
    }));
  };

  const handleCopyVan = (text, fieldName) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedVanField(fieldName);
    setTimeout(() => setCopiedVanField(null), 2000);
  };

  const handleSetViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('agrolnk_admin_kyc_viewmode', mode);
    } catch {}
  };

  const loadKYC = async (showFlash = false) => {
    if (showFlash) {
      showGlobalLoader('Loading KYC Verification Queue...', 'Auditing identity documents & WDRA accreditations...');
    }
    try {
      const data = await getAllKYCUsers();
      setKycUsers(data || []);
      setSelectedUserForDocs((current) => {
        if (!current) return null;
        const fresh = (data || []).find((u) => u.id === current.id || u.email === current.email);
        return fresh ? { ...current, ...fresh } : current;
      });
    } catch (err) {
      console.error('Failed to load KYC users:', err);
    } finally {
      if (showFlash) {
        hideGlobalLoader();
      }
    }
  };

  useEffect(() => {
    loadKYC(true);

    let kycDebounce = null;
    const handleUpdate = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (kycDebounce) clearTimeout(kycDebounce);
      kycDebounce = setTimeout(() => {
        loadKYC(false);
      }, 600);
    };

    window.addEventListener('agrolnk_kyc_updated', handleUpdate);
    window.addEventListener('agrolnk_user_profile_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);

    // Supabase Realtime channel for live admin queue updates
    const channel = supabase
      .channel('admin_kyc_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        invalidateCache('admin:', 'profile:', 'warehouses:');
        handleUpdate();
      })
      .subscribe();

    return () => {
      if (kycDebounce) clearTimeout(kycDebounce);
      hideGlobalLoader();
      window.removeEventListener('agrolnk_kyc_updated', handleUpdate);
      window.removeEventListener('agrolnk_user_profile_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      supabase.removeChannel(channel);
    };
  }, []);

  const handleApprove = async (userId, userName) => {
    if (user?.role !== 'admin') {
      setFeedbackIsError(true);
      setFeedbackMessage('Unauthorized: Only platform administrators can verify user credentials.');
      return;
    }
    try {
      await updateKYCStatus(userId, 'verified', 'Approved by Admin. All credentials verified.', user.name || 'Admin');
      setFeedbackIsError(false);
      setFeedbackMessage(`✓ Approved ${userName}. Verified badge awarded!`);
      setTimeout(() => setFeedbackMessage(''), 3500);
      setSelectedUserForDocs(null);
      await loadKYC();
    } catch (err) {
      console.error('Error approving user:', err);
      setFeedbackIsError(true);
      setFeedbackMessage(`Approval failed: ${err?.message || 'Could not persist KYC approval to database.'}`);
      setTimeout(() => setFeedbackMessage(''), 6000);
    }
  };

  const handleReject = async (userId, userName) => {
    if (user?.role !== 'admin') {
      setFeedbackIsError(true);
      setFeedbackMessage('Unauthorized: Only platform administrators can reject verification.');
      return;
    }
    try {
      await updateKYCStatus(userId, 'rejected', 'Documents incomplete or mismatched.', user.name || 'Admin');
      setFeedbackIsError(false);
      setFeedbackMessage(`Rejected ${userName}.`);
      setTimeout(() => setFeedbackMessage(''), 3500);
      setSelectedUserForDocs(null);
      await loadKYC();
    } catch (err) {
      console.error('Error rejecting user:', err);
      setFeedbackIsError(true);
      setFeedbackMessage(`Rejection failed: ${err?.message || 'Could not update KYC status in database.'}`);
      setTimeout(() => setFeedbackMessage(''), 6000);
    }
  };

  const formatRequestDateTime = (dateStr) => {
    if (!dateStr) return '09 Sep 2026, 10:45 AM';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '09 Sep 2026, 10:45 AM';
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return '09 Sep 2026, 10:45 AM';
    }
  };

  const safeUsers = Array.isArray(kycUsers) ? kycUsers : [];

  const pendingCount = safeUsers.filter((u) => u.verificationStatus === 'pending' || u.verificationStatus === 'action_required').length;
  const verifiedCount = safeUsers.filter((u) => u.verificationStatus === 'verified').length;
  const rejectedCount = safeUsers.filter((u) => u.verificationStatus === 'rejected').length;

  const filteredUsers = safeUsers.filter((item) => {
    const matchesTab =
      activeTab === 'all' ||
      (activeTab === 'pending' && (item.verificationStatus === 'pending' || item.verificationStatus === 'action_required')) ||
      (activeTab === 'verified' && item.verificationStatus === 'verified') ||
      (activeTab === 'rejected' && item.verificationStatus === 'rejected');

    const matchesRole = roleFilter === 'all' || item.role === roleFilter;

    const matchesSearch =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.orgName && item.orgName.toLowerCase().includes(searchQuery.toLowerCase()));

    // Date Filter Logic
    const matchesDate = (() => {
      if (dateFilter === 'all') return true;
      const userDate = new Date(item.submittedAt || item.created_at || item.createdAt || 0);
      if (isNaN(userDate.getTime())) return true;
      const now = new Date();
      if (dateFilter === 'today') {
        return userDate.toDateString() === now.toDateString();
      }
      if (dateFilter === 'week') {
        const pastWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        return userDate >= pastWeek;
      }
      if (dateFilter === 'month') {
        const pastMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        return userDate >= pastMonth;
      }
      if (dateFilter === 'custom' && customDate) {
        return userDate.toISOString().slice(0, 10) === customDate;
      }
      return true;
    })();

    return matchesTab && matchesRole && matchesSearch && matchesDate;
  });

  const sortedUsers = [...filteredUsers].sort((a, b) => {
    const timeA = new Date(a.submittedAt || a.created_at || a.createdAt || a.updated_at || 0).getTime();
    const timeB = new Date(b.submittedAt || b.created_at || b.createdAt || b.updated_at || 0).getTime();
    return timeB - timeA;
  });

  const totalPages = Math.ceil(sortedUsers.length / pageSize) || 1;
  const paginatedUsers = sortedUsers.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const getRoleIcon = (role) => {
    switch (role) {
      case 'farmer': return User;
      case 'fpo': return Building2;
      case 'buyer': return Building2;
      case 'transporter': return Truck;
      case 'warehouse': return Building2;
      case 'financier': return Landmark;
      default: return User;
    }
  };

  return (
    <DashboardLayout currentUser={user} onNavigate={onNavigate}>
      <div className="space-y-4 sm:space-y-6 text-left max-w-7xl mx-auto pb-24 sm:pb-8">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-start sm:items-center gap-3">
            {/* Option 1: Modern Squircle Back Button */}
            <button
              type="button"
              onClick={() => onNavigate('admin-dashboard')}
              title="Return to Admin Dashboard"
              aria-label="Back to Dashboard"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white border border-[#E5EDE8] shadow-2xs hover:bg-[#F8FAF8] text-[#0B3326] flex items-center justify-center shrink-0 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <ArrowLeft className="w-5 h-5 text-[#0B3326]" />
            </button>

            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-[#0B3326] font-heading tracking-tight">
                  User KYC & Verification
                </h1>
                {pendingCount > 0 && (
                  <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-amber-200 shadow-2xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    {pendingCount} Pending
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-[#566861] hidden sm:block">
                Review newly registered participants, inspect credentials, and approve verified badges.
              </p>
            </div>
          </div>

          {/* Feedback Toast */}
          {feedbackMessage && (
            <div className={`p-2.5 px-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 animate-in fade-in duration-150 self-start sm:self-auto ${
              feedbackIsError
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}>
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${feedbackIsError ? 'text-red-600' : 'text-emerald-600'}`} />
              <span>{feedbackMessage}</span>
            </div>
          )}
        </div>

        {/* Unified Search & Filters Bar */}
        <div className="space-y-2.5 bg-white p-3 sm:p-4 rounded-2xl border border-[#E5EDE8] shadow-2xs">
          {/* Top Row: Search Input + Date Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#566861] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                placeholder="Search participant, phone, email, or VAN..."
                className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-medium text-[#14211D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10B981] transition-all"
              />
            </div>

            <div className="flex items-center gap-2 justify-between sm:justify-start">
              {/* Date Filter */}
              <div className="flex items-center gap-1.5 bg-[#F8FAF8] border border-[#E5EDE8] px-2 py-1 rounded-xl flex-1 sm:flex-initial">
                <Calendar className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                <select
                  value={dateFilter}
                  onChange={(e) => { setDateFilter(e.target.value); setCurrentPage(1); }}
                  className="bg-transparent text-xs font-semibold text-[#0B3326] focus:outline-none cursor-pointer w-full sm:w-auto"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="week">Past 7 Days</option>
                  <option value="month">This Month</option>
                  <option value="custom">Custom Date</option>
                </select>
              </div>

              {/* View Switcher (Desktop only - mobile stays clean list) */}
              <div className="hidden sm:flex items-center bg-[#F8FAF8] border border-[#E5EDE8] p-1 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => handleSetViewMode('grid')}
                  title="Grid View"
                  className={`p-1.5 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    viewMode === 'grid'
                      ? 'bg-white text-[#0B3326] shadow-2xs font-bold border border-[#E5EDE8]'
                      : 'text-[#566861] hover:text-[#0B3326]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="text-[11px]">Grid</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetViewMode('rows')}
                  title="List View"
                  className={`p-1.5 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    viewMode === 'rows'
                      ? 'bg-white text-[#0B3326] shadow-2xs font-bold border border-[#E5EDE8]'
                      : 'text-[#566861] hover:text-[#0B3326]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span className="text-[11px]">Rows</span>
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Row: Status Filter Tabs (Single row horizontal scroll on mobile) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-[#F1F5F2]">
            <button
              onClick={() => { setActiveTab('pending'); setCurrentPage(1); }}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'pending'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'bg-[#F8FAF8] text-[#566861] hover:text-[#0B3326] hover:bg-[#F1F5F2]'
              }`}
            >
              <span>Pending</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${activeTab === 'pending' ? 'bg-amber-700 text-white' : 'bg-gray-200 text-gray-700'}`}>
                {pendingCount}
              </span>
            </button>
            <button
              onClick={() => { setActiveTab('verified'); setCurrentPage(1); }}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'verified'
                  ? 'bg-[#0B3326] text-white shadow-2xs'
                  : 'bg-[#F8FAF8] text-[#566861] hover:text-[#0B3326] hover:bg-[#F1F5F2]'
              }`}
            >
              <span>Verified</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${activeTab === 'verified' ? 'bg-[#144737] text-white' : 'bg-gray-200 text-gray-700'}`}>
                {verifiedCount}
              </span>
            </button>
            <button
              onClick={() => { setActiveTab('rejected'); setCurrentPage(1); }}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'rejected'
                  ? 'bg-red-600 text-white shadow-2xs'
                  : 'bg-[#F8FAF8] text-[#566861] hover:text-[#0B3326] hover:bg-[#F1F5F2]'
              }`}
            >
              <span>Revoked</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${activeTab === 'rejected' ? 'bg-red-700 text-white' : 'bg-gray-200 text-gray-700'}`}>
                {rejectedCount}
              </span>
            </button>
            <button
              onClick={() => { setActiveTab('all'); setCurrentPage(1); }}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'all'
                  ? 'bg-[#0B3326] text-white shadow-2xs'
                  : 'bg-[#F8FAF8] text-[#566861] hover:text-[#0B3326] hover:bg-[#F1F5F2]'
              }`}
            >
              <span>All</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${activeTab === 'all' ? 'bg-[#144737] text-white' : 'bg-gray-200 text-gray-700'}`}>
                {safeUsers.length}
              </span>
            </button>
          </div>
        </div>

        {/* Content Display: Empty State OR (Grid Mode vs Row Mode) */}
        {sortedUsers.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E5EDE8] p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <h4 className="text-sm font-bold text-[#0B3326]">
              No {activeTab} users found
            </h4>
            <p className="text-xs text-[#566861]">
              All participants matching this filter have been processed.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {viewMode === 'grid' ? (
              /* ================= GRID VIEW ================= */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {paginatedUsers.map((item) => {
                  const RoleIcon = getRoleIcon(item.role);
                  const isVerified = item.verificationStatus === 'verified';
                  const isPending = item.verificationStatus === 'pending' || item.verificationStatus === 'action_required';

                  return (
                    <div
                      key={item.id}
                      className="p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs space-y-4 hover:border-[#10B981]/40 transition-colors"
                    >
                      {/* Top: Avatar, Name, Role & Status Badge */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center font-bold text-sm shrink-0">
                            {item.name ? item.name.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-bold text-[#0B3326]">
                                {item.name}
                              </h3>
                              {item.pendingChanges ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 animate-pulse">
                                  ⚡ Revision Request
                                </span>
                              ) : isVerified ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                  ✓ Verified
                                </span>
                              ) : isPending ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                  Pending
                                </span>
                              ) : null}
                              {item.virtualAccountNumber ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                  VAN: {item.virtualAccountNumber}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                  VAN Pending
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-[#566861] block">
                              {item.orgName || item.email} &bull; <span className="capitalize font-semibold text-[#0B3326]">{item.role}</span>
                            </span>
                          </div>
                        </div>

                        <div className="text-right space-y-0.5">
                          <span className="text-[11px] font-medium text-[#0B3326] flex items-center justify-end gap-1">
                            <Clock className="w-3 h-3 text-[#10B981]" />
                            {formatRequestDateTime(item.submittedAt || item.created_at)}
                          </span>
                          <span className="text-[10px] text-[#566861] block">
                            {item.district ? `${item.district}, ${item.state || 'India'}` : 'Registered User'}
                          </span>
                        </div>
                      </div>

                      {/* Submitted Documents Box with Direct "View Document" button */}
                      <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#0B3326] text-[11px] uppercase tracking-wider">
                            Submitted Documents
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedUserForDocs(item)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#10B981] hover:text-[#0B3326] hover:underline cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> View Details
                          </button>
                        </div>

                        {item.documents && item.documents.length > 0 ? (
                          <div className="space-y-1.5">
                            {item.documents.map((doc, idx) => (
                              <div 
                                key={idx} 
                                onClick={() => setInspectingDoc({ doc, user: item })}
                                className="flex items-center justify-between text-[11px] bg-white p-2 rounded-lg border border-[#E5EDE8] hover:border-[#10B981] hover:bg-[#F2FBF6] transition-all cursor-pointer group"
                              >
                                <span className="text-[#566861] group-hover:text-[#0B3326] flex items-center gap-1.5 font-medium">
                                  <FileText className="w-3.5 h-3.5 text-[#10B981]" />
                                  {doc.type}
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-semibold text-[#0B3326]">
                                    {doc.number || 'Submitted'}
                                  </span>
                                  <span
                                    className="p-1 text-[#566861] group-hover:text-[#10B981] rounded"
                                    title="Inspect Document"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-[#566861] italic">No document numbers uploaded</span>
                        )}
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center justify-between pt-2 border-t border-[#E5EDE8]">
                        <button
                          type="button"
                          onClick={() => setSelectedUserForDocs(item)}
                          className="text-xs font-semibold text-[#566861] hover:text-[#0B3326] flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#10B981]" /> Full Dossier
                        </button>

                        <div className="flex items-center gap-2">
                          {isVerified ? (
                            <button
                              type="button"
                              onClick={() => handleReject(item.id, item.name)}
                              className="px-3 py-1.5 rounded-lg border border-[#E5EDE8] text-[#566861] hover:text-red-600 hover:bg-red-50 text-xs font-medium cursor-pointer"
                            >
                              Revoke
                            </button>
                          ) : item.verificationStatus === 'rejected' ? (
                            <button
                              type="button"
                              onClick={() => handleApprove(item.id, item.name)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#0B3326] hover:bg-[#07241A] text-white text-xs font-bold shadow-2xs cursor-pointer transition-colors flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                              <span>Re-Approve</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleReject(item.id, item.name)}
                                className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer transition-colors"
                              >
                                Reject
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApprove(item.id, item.name)}
                                className="px-3.5 py-1.5 rounded-lg bg-[#0B3326] hover:bg-[#07241A] text-white text-xs font-bold shadow-2xs cursor-pointer transition-colors flex items-center gap-1.5"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                                <span>Approve</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* ================= ROW-WISE / LIST VIEW ================= */
              <div className="space-y-3">
                {paginatedUsers.map((item) => {
                  const RoleIcon = getRoleIcon(item.role);
                  const isVerified = item.verificationStatus === 'verified';
                  const isPending = item.verificationStatus === 'pending' || item.verificationStatus === 'action_required';

                  return (
                    <div
                      key={item.id}
                      className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-2xs hover:border-[#10B981]/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
                    >
                      {/* Left: User Identity & Details */}
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center font-extrabold text-sm sm:text-base shrink-0 shadow-2xs border border-emerald-100">
                          {item.name ? item.name.charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div className="space-y-1 min-w-0 flex-1">
                          {/* Name + Status + VAN */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="text-sm font-bold text-[#0B3326] truncate">
                              {item.name}
                            </h3>
                            {item.pendingChanges ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 animate-pulse">
                                ⚡ Revision
                              </span>
                            ) : isVerified ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                ✓ Verified
                              </span>
                            ) : isPending ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                Pending
                              </span>
                            ) : item.verificationStatus === 'rejected' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-full border border-red-200">
                                ✕ Revoked
                              </span>
                            ) : null}

                            {item.virtualAccountNumber ? (
                              <span className="inline-flex items-center text-[10px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                VAN: {item.virtualAccountNumber}
                              </span>
                            ) : (
                              <span className="inline-flex items-center text-[10px] font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                VAN Pending
                              </span>
                            )}
                          </div>

                          {/* Subtitle: Organization, Role badge, and Timestamp */}
                          <div className="text-xs text-[#566861] flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[#0B3326] truncate max-w-[150px] sm:max-w-xs">{item.orgName || item.email}</span>
                            <span>&bull;</span>
                            <span className="capitalize font-medium text-[#10B981] bg-[#EBF5F0] px-1.5 py-0.2 rounded-md text-[10px] sm:text-[11px]">{item.role}</span>
                            <span>&bull;</span>
                            <span className="text-[10px] sm:text-[11px] text-[#566861] flex items-center gap-1 font-medium">
                              <Clock className="w-3 h-3 text-[#10B981]" />
                              {formatRequestDateTime(item.submittedAt || item.created_at)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Quick Actions */}
                      <div className="grid grid-cols-3 sm:flex items-center gap-2 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-[#E5EDE8] shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedUserForDocs(item)}
                          className="px-3 py-2 rounded-xl bg-white border border-[#E5EDE8] hover:bg-[#F8FAF8] text-[#566861] hover:text-[#0B3326] text-xs font-semibold cursor-pointer transition-colors flex items-center justify-center gap-1 shadow-2xs text-center"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#10B981]" />
                          <span>Details</span>
                        </button>

                        {isVerified ? (
                          <button
                            type="button"
                            onClick={() => handleReject(item.id, item.name)}
                            className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl border border-[#E5EDE8] text-[#566861] hover:text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer text-center"
                          >
                            Revoke
                          </button>
                        ) : item.verificationStatus === 'rejected' ? (
                          <button
                            type="button"
                            onClick={() => handleApprove(item.id, item.name)}
                            className="col-span-2 sm:col-span-1 px-4 py-2 rounded-xl bg-[#0B3326] hover:bg-[#07241A] text-white text-xs font-bold shadow-xs cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-center"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                            <span>Re-Approve</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleReject(item.id, item.name)}
                              className="px-3 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer transition-colors text-center"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprove(item.id, item.name)}
                              className="px-3.5 py-2 rounded-xl bg-[#0B3326] hover:bg-[#07241A] text-white text-xs font-bold shadow-xs cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-center"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                              <span>Approve</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pagination Controls */}
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={sortedUsers.length}
              pageSize={pageSize}
            />
          </div>
        )}

        {/* Document Inspection & Verification Preview Modal */}
        {selectedUserForDocs && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-5">
            <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full p-4 sm:p-7 shadow-2xl border border-[#E5EDE8] max-h-[92vh] sm:max-h-[90vh] overflow-y-auto text-left space-y-4 sm:space-y-5">
              
              {/* Mobile Drawer Pull Indicator */}
              <div className="w-12 h-1.5 bg-gray-200 rounded-full mx-auto sm:hidden -mt-1 mb-1" />

              {/* Modal Header */}
              <div className="flex items-center justify-between pb-3 sm:pb-3.5 border-b border-[#E5EDE8]">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-2xl bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center font-bold text-sm sm:text-base shadow-xs border border-emerald-100">
                    {selectedUserForDocs.name ? selectedUserForDocs.name.charAt(0).toUpperCase() : 'U'}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-[#0B3326] tracking-tight truncate">
                      {selectedUserForDocs.name}
                    </h3>
                    <p className="text-[11px] sm:text-xs text-[#566861] capitalize truncate">
                      {selectedUserForDocs.role} &bull; {selectedUserForDocs.orgName || selectedUserForDocs.email}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedUserForDocs(null)}
                  className="p-1.5 sm:p-2 shrink-0 rounded-xl text-[#566861] hover:text-[#0B3326] hover:bg-[#F1F5F2] cursor-pointer transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* User Details */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-xs p-3 sm:p-3.5 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8]">
                <div>
                  <span className="text-[#566861] block text-[9px] sm:text-[10px] uppercase font-semibold tracking-wider">Contact Phone</span>
                  <span className="font-semibold text-[#0B3326] text-xs mt-0.5 block truncate">{selectedUserForDocs.phone || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-[#566861] block text-[9px] sm:text-[10px] uppercase font-semibold tracking-wider">Email</span>
                  <span className="font-semibold text-[#0B3326] text-xs mt-0.5 block truncate" title={selectedUserForDocs.email}>{selectedUserForDocs.email}</span>
                </div>
                <div>
                  <span className="text-[#566861] block text-[9px] sm:text-[10px] uppercase font-semibold tracking-wider">Location</span>
                  <span className="font-semibold text-[#0B3326] text-xs mt-0.5 block truncate">
                    {selectedUserForDocs.district ? `${selectedUserForDocs.district}, ${selectedUserForDocs.state || 'India'}` : 'Tamil Nadu'}
                  </span>
                </div>
                <div>
                  <span className="text-[#566861] block text-[9px] sm:text-[10px] uppercase font-semibold tracking-wider">KYC Status</span>
                  <span className="font-bold capitalize text-[#0B3326] text-xs mt-0.5 block truncate">
                    {selectedUserForDocs.hasPendingReview ? 'Revision Review' : selectedUserForDocs.verificationStatus}
                  </span>
                </div>
              </div>

              {/* Facility Revision Request Diff Box (If warehouse operator edited protected fields) */}
              {selectedUserForDocs.pendingChanges && (
                <div className="p-4 rounded-2xl bg-[#EFF6FF] border-2 border-[#3B82F6]/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1E3A8A] flex items-center gap-1.5 uppercase tracking-wide">
                      <Clock className="w-4 h-4 text-[#2563EB]" />
                      Requested Protected Facility Revisions
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#DBEAFE] text-[#1E40AF] text-[10px] font-extrabold uppercase">
                      Admin Review Required
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs bg-white p-3 rounded-xl border border-[#BFDBFE]">
                    <div className="space-y-0.5">
                      <span className="text-[11px] text-[#566861] block font-medium">Storage Capacity (Tonnes)</span>
                      <div className="flex items-center gap-2">
                        <span className="text-[#566861] line-through text-[11px]">{selectedUserForDocs.orgCapacity || '2,000'} T (Live)</span>
                        <span className="font-extrabold text-[#2563EB]">➔ {selectedUserForDocs.pendingChanges.totalCapacityTonnes} T</span>
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[11px] text-[#566861] block font-medium">WDRA License / Reg No.</span>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-[#2563EB]">{selectedUserForDocs.pendingChanges.wdraCode || 'Updated License'}</span>
                      </div>
                    </div>

                    <div className="space-y-0.5 sm:col-span-2 pt-1 border-t border-[#E5EDE8]">
                      <span className="text-[11px] text-[#566861] block font-medium">Enterprise Legal Name</span>
                      <span className="font-bold text-[#0B3326]">{selectedUserForDocs.pendingChanges.companyName || selectedUserForDocs.orgName}</span>
                    </div>

                    {selectedUserForDocs.pendingChanges.storageTypes && selectedUserForDocs.pendingChanges.storageTypes.length > 0 && (
                      <div className="space-y-1 sm:col-span-2 pt-1 border-t border-[#E5EDE8]">
                        <span className="text-[11px] text-[#566861] block font-medium">Requested Chamber Telemetry</span>
                        <div className="flex flex-wrap gap-1">
                          {selectedUserForDocs.pendingChanges.storageTypes.map((st, i) => (
                            <span key={i} className="px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#1E293B] text-[10px] font-semibold">
                              {st.name}: {st.capacity}T ({st.temp})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-[#1E40AF] leading-relaxed">
                    💡 Approving will update the live capacity and accreditation documents visible across the AgrowLink marketplace.
                  </p>
                </div>
              )}

              {/* Virtual Account Number (VAN) Banking Provision Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-50/60 via-white to-slate-50 border border-emerald-200/90 shadow-2xs space-y-3.5 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-emerald-100/80 text-emerald-800 flex items-center justify-center">
                      <Landmark className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-[#0B3326] uppercase tracking-wide block">
                        Virtual Account Number (VAN)
                      </span>
                      <span className="text-[10px] text-[#566861] font-medium block">Dedicated B2B Escrow Clearing Route</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border shadow-2xs ${
                      selectedUserForDocs.vanStatus === 'active'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : selectedUserForDocs.vanStatus === 'rejected'
                        ? 'bg-rose-50 text-rose-700 border-rose-300'
                        : 'bg-amber-50 text-amber-700 border-amber-300'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${
                        selectedUserForDocs.vanStatus === 'active'
                          ? 'bg-emerald-600'
                          : selectedUserForDocs.vanStatus === 'rejected'
                          ? 'bg-rose-600'
                          : 'bg-amber-500 animate-pulse'
                      }`} />
                      {selectedUserForDocs.vanStatus === 'active'
                        ? 'VAN Active'
                        : selectedUserForDocs.vanStatus === 'rejected'
                        ? 'Bank Rejected'
                        : 'Pending Bank Review'}
                    </span>
                    {!isEditingVan && (
                      <button
                        type="button"
                        onClick={() => setIsEditingVan(true)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-50 transition-colors text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                        title="Edit or Assign Bank Virtual Account"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>

                {!isEditingVan ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-white border border-emerald-100/90 shadow-2xs hover:border-emerald-200 transition-colors">
                        <span className="text-[10px] text-[#566861] uppercase tracking-wider block font-semibold mb-1">Virtual Account No. (VAN)</span>
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-[#0B3326] text-xs tracking-wider">
                            {selectedUserForDocs.virtualAccountNumber || 'Awaiting Issuance'}
                          </span>
                          {selectedUserForDocs.virtualAccountNumber && (
                            <button
                              type="button"
                              onClick={() => handleCopyVan(selectedUserForDocs.virtualAccountNumber, 'van')}
                              className="text-emerald-700 hover:text-emerald-900 cursor-pointer p-1 rounded-md hover:bg-emerald-50 transition-colors"
                              title="Copy Virtual Account Number"
                            >
                              {copiedVanField === 'van' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-emerald-100/90 shadow-2xs hover:border-emerald-200 transition-colors">
                        <span className="text-[10px] text-[#566861] uppercase tracking-wider block font-semibold mb-1">Dedicated Branch IFSC</span>
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-[#0B3326] text-xs tracking-wider">
                            {selectedUserForDocs.virtualAccountIfsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || 'Not configured'}
                          </span>
                          {(selectedUserForDocs.virtualAccountIfsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC)) && (
                            <button
                              type="button"
                              onClick={() => handleCopyVan(selectedUserForDocs.virtualAccountIfsc || import.meta.env?.VITE_AGROLNK_ESCROW_IFSC, 'ifsc')}
                              className="text-emerald-700 hover:text-emerald-900 cursor-pointer p-1 rounded-md hover:bg-emerald-50 transition-colors"
                              title="Copy IFSC Code"
                            >
                              {copiedVanField === 'ifsc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-emerald-100/90 shadow-2xs hover:border-emerald-200 transition-colors">
                        <span className="text-[10px] text-[#566861] uppercase tracking-wider block font-semibold mb-1">Banking Partner</span>
                        <span className="font-bold text-[#0B3326] text-xs block truncate" title={selectedUserForDocs.vanBankName || 'ICICI Bank Ltd.'}>
                          {selectedUserForDocs.vanBankName || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'ICICI Bank Ltd.'}
                        </span>
                        {selectedUserForDocs.vanNotes && (
                          <span className="text-[10px] text-[#566861] italic block truncate mt-0.5">
                            {selectedUserForDocs.vanNotes}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-[#566861] leading-relaxed flex items-center gap-1.5 bg-emerald-50/50 p-2 rounded-lg border border-emerald-100/60">
                      <span>💡</span>
                      <span>High-value NEFT/RTGS payments deposited to this VAN will automatically route to this participant's escrow sub-ledger.</span>
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-emerald-300 shadow-sm space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                      <span className="text-xs font-bold text-[#0B3326]">Configure Bank Virtual Account</span>
                      <button
                        type="button"
                        onClick={handleGenerateDefaultVan}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 sm:py-1 rounded-lg sm:rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs sm:text-[11px] font-bold cursor-pointer transition-colors w-full sm:w-auto"
                      >
                        <span>⚡</span>
                        <span>Auto-Generate VAN</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-xs">
                      <div>
                        <label className="text-[10px] font-bold text-[#566861] block mb-1 uppercase tracking-wide">Virtual Account No.</label>
                        <input
                          type="text"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck="false"
                          value={vanFormData.virtualAccountNumber}
                          onChange={(e) => setVanFormData((prev) => ({ ...prev, virtualAccountNumber: e.target.value.toUpperCase() }))}
                          placeholder="e.g. AGRO70A06C8537"
                          className="w-full px-3 py-2 sm:py-1.5 rounded-lg border border-gray-300 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 font-mono text-xs uppercase"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-[#566861] block mb-1 uppercase tracking-wide">Bank IFSC Code</label>
                        <input
                          type="text"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck="false"
                          value={vanFormData.virtualAccountIfsc}
                          onChange={(e) => setVanFormData((prev) => ({ ...prev, virtualAccountIfsc: e.target.value.toUpperCase() }))}
                          placeholder="e.g. ICIC0000104"
                          className="w-full px-3 py-2 sm:py-1.5 rounded-lg border border-gray-300 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 font-mono text-xs uppercase"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-[#566861] block mb-1 uppercase tracking-wide">Clearing Bank Name</label>
                        <input
                          type="text"
                          value={vanFormData.vanBankName}
                          onChange={(e) => setVanFormData((prev) => ({ ...prev, vanBankName: e.target.value }))}
                          placeholder="e.g. ICICI Bank Ltd."
                          className="w-full px-3 py-2 sm:py-1.5 rounded-lg border border-gray-300 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 text-xs"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-[#566861] block mb-1 uppercase tracking-wide">Bank Approval Status</label>
                        <select
                          value={vanFormData.vanStatus}
                          onChange={(e) => setVanFormData((prev) => ({ ...prev, vanStatus: e.target.value }))}
                          className="w-full px-3 py-2 sm:py-1.5 rounded-lg border border-gray-300 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 text-xs font-semibold bg-white"
                        >
                          <option value="pending_bank_approval">⏳ Pending Bank Review</option>
                          <option value="active">● Active & Verified</option>
                          <option value="rejected">✕ Rejected by Bank</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-[#566861] block mb-1 uppercase tracking-wide">Application Notes / Ticket Reference</label>
                        <input
                          type="text"
                          value={vanFormData.vanNotes}
                          onChange={(e) => setVanFormData((prev) => ({ ...prev, vanNotes: e.target.value }))}
                          placeholder="e.g. ICICI Corporate Desk Application #49281"
                          className="w-full px-3 py-2 sm:py-1.5 rounded-lg border border-gray-300 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 pt-2.5 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => setIsEditingVan(false)}
                        className="flex-1 sm:flex-initial px-4 py-2 sm:py-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 cursor-pointer rounded-lg hover:bg-gray-100 transition-colors text-center"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={vanSaving}
                        onClick={handleSaveVan}
                        className="flex-1 sm:flex-initial px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 transition-colors text-center"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{vanSaving ? 'Saving...' : 'Save Provision'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Submitted Credentials & Certificate Previews */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-[#0B3326] uppercase tracking-wider">
                  Submitted Credentials & Document Files (PDF / Image)
                </h4>

                {(() => {
                  const docsForSelectedUser = extractUserDocuments(selectedUserForDocs);
                  if (docsForSelectedUser && docsForSelectedUser.length > 0) {
                    return (
                      <div className="space-y-3">
                        {docsForSelectedUser.map((doc, idx) => {
                          const isPdf = doc.fileName?.toLowerCase().endsWith('.pdf') || doc.format === 'PDF';
                          const displayFileName = doc.fileName || `${doc.type.toLowerCase().replace(/[^a-z0-9]/g, '_')}_verified.pdf`;

                          return (
                            <div key={idx} className="p-4 rounded-2xl border border-[#E5EDE8] bg-white space-y-3 shadow-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-xs text-[#0B3326] flex items-center gap-2">
                                  <div className={`p-1.5 rounded-lg text-white font-bold text-[10px] ${isPdf ? 'bg-red-600' : 'bg-blue-600'}`}>
                                    {isPdf ? 'PDF' : 'IMG'}
                                  </div>
                                  <span>{doc.type}</span>
                                </span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  {doc.fileSize || '1.8 MB'}
                                </span>
                              </div>

                              {/* Document Preview & Inspect Action Banner */}
                              <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="space-y-0.5 text-xs min-w-0 flex-1">
                                  <span className="font-bold text-[#0B3326] block truncate">
                                    📄 {displayFileName}
                                  </span>
                                  <span className="text-[11px] text-[#566861] font-mono block">
                                    ID No: <strong>{doc.number}</strong>
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setInspectingDoc({ doc, user: selectedUserForDocs })}
                                  className="px-3.5 py-2 rounded-xl bg-[#0B3326] hover:bg-[#07241A] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors w-full sm:w-auto shrink-0"
                                >
                                  <Eye className="w-3.5 h-3.5 text-[#34D399]" />
                                  <span>View & Inspect</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  return (
                    <div className="p-4 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-center text-xs text-[#566861]">
                      No documents uploaded yet.
                    </div>
                  );
                })()}
              </div>

              {/* Action Buttons inside Modal */}
              <div className="pt-3 border-t border-[#E5EDE8] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedUserForDocs(null)}
                  className="text-xs justify-center w-full sm:w-auto"
                >
                  Close
                </Button>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                  {selectedUserForDocs.verificationStatus !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() => handleReject(selectedUserForDocs.id, selectedUserForDocs.name)}
                      className="px-4 py-2.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer text-center justify-center w-full sm:w-auto"
                    >
                      {selectedUserForDocs.verificationStatus === 'verified'
                        ? 'Revoke Verification'
                        : selectedUserForDocs.pendingChanges
                        ? 'Reject Revision'
                        : 'Reject'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleApprove(selectedUserForDocs.id, selectedUserForDocs.name)}
                    className="px-5 py-2.5 rounded-xl bg-[#0B3326] hover:bg-[#07241A] text-white text-xs font-bold shadow-xs cursor-pointer flex items-center justify-center gap-1.5 w-full sm:w-auto"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
                    <span>
                      {selectedUserForDocs.verificationStatus === 'rejected'
                        ? 'Re-Approve & Restore Badge'
                        : selectedUserForDocs.pendingChanges
                        ? 'Approve & Apply Revision'
                        : 'Approve & Issue Badge'}
                    </span>
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* High-Definition Verifiable Document Inspector Modal */}
        {inspectingDoc && (
          <DocumentViewerModal
            isOpen={!!inspectingDoc}
            onClose={() => setInspectingDoc(null)}
            document={inspectingDoc.doc}
            user={inspectingDoc.user}
            onApprove={() => handleApprove(inspectingDoc.user.id, inspectingDoc.user.name)}
            onReject={() => handleReject(inspectingDoc.user.id, inspectingDoc.user.name)}
          />
        )}

      </div>
    </DashboardLayout>
  );
}
