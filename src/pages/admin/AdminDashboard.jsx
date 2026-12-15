import React, { useState, useEffect } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Card from '../../components/ui/Card';
import Badge from '../../components/ui/Badge';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import {
  ShieldCheck,
  Landmark,
  TrendingUp,
  UserCheck,
  Users,
  Building2,
  Truck,
  ArrowRight,
  DollarSign,
  Scale,
  Lock,
  CheckCircle2,
  Clock,
  Zap,
  Package,
  Trash2,
  AlertTriangle,
  Search,
  Filter,
  Eye,
  MapPin,
  Tag,
  Layers,
  Check,
  PhoneCall
} from 'lucide-react';
import { getAdminMetrics } from '../../utils/admin';
import {
  formatINR,
  BUYER_COMMISSION_RATE,
  SELLER_COMMISSION_RATE,
  TOTAL_COMMISSION_RATE,
} from '../../utils/commission';
import { getListings, checkListingBookings, deleteListing, COMMODITY_IMAGES } from '../../utils/listings';
import { getDeliveries, assignAdminFailSafeFreightQuote } from '../../utils/deliveries';
import ProduceDetailModal from '../../components/farmer/ProduceDetailModal';
import Pagination from '../../components/ui/Pagination';
import { showGlobalLoader, hideGlobalLoader } from '../../context/LoadingContext';
import { invalidateCache } from '../../utils/requestCache';
import { toast } from '../../context/ToastContext';
import { getCurrentUser } from '../../utils/auth';
import { supabase } from '../../lib/supabase';

export default function AdminDashboard({ currentUser, onNavigate }) {
  const user = currentUser || getCurrentUser() || {};

  const [metrics, setMetrics] = useState({
    totalGMV: 0,
    totalOrdersCount: 0,
    completedOrdersCount: 0,
    totalCommissionsEarned: 0,
    buyerCommissions: 0,
    sellerCommissions: 0,
    totalEscrowLocked: 0,
    activeEscrowOrdersCount: 0,
    pendingKYCCount: 0,
    verifiedKYCCount: 0,
    totalKYCUsers: 0,
    totalFinancingDeployed: 0,
    activeDeliveriesCount: 0,
    storedWarehouseTonnes: 0,
  });

  // Marketplace Listings Management State
  const [listings, setListings] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;
  const [selectedListing, setSelectedListing] = useState(null);
  const [listingToDelete, setListingToDelete] = useState(null);
  const [blockedDeleteInfo, setBlockedDeleteInfo] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteSuccessMsg, setDeleteSuccessMsg] = useState(null);

  // 30-Minute Freight RFQ Concierge & Fail-Safe Desk State
  const [deliveries, setDeliveries] = useState([]);
  const [conciergeRfq, setConciergeRfq] = useState(null);
  const [conciergeFreightAmount, setConciergeFreightAmount] = useState('');
  const [conciergeTransporterName, setConciergeTransporterName] = useState('');
  const [conciergeVehicleType, setConciergeVehicleType] = useState('');
  const [conciergeVehicleNumber, setConciergeVehicleNumber] = useState('');
  const [conciergeDriverName, setConciergeDriverName] = useState('');
  const [conciergeDriverPhone, setConciergeDriverPhone] = useState('');
  const [isAssigningQuote, setIsAssigningQuote] = useState(false);

  const fetchListingsData = async () => {
    try {
      const [listingData, deliveryData] = await Promise.all([getListings(), getDeliveries()]);
      setListings(Array.isArray(listingData) ? listingData : []);
      setDeliveries(Array.isArray(deliveryData) ? deliveryData : []);
    } catch (err) {
      console.error('Failed to fetch marketplace listings/deliveries:', err);
    }
  };

  useEffect(() => {
    let isMounted = true;
    let refreshTimer = null;
    showGlobalLoader('Opening Executive Command Center...', 'Aggregating live platform metrics & escrow locks...');

    const fetchMetrics = () => {
      return getAdminMetrics()
        .then((data) => {
          if (isMounted && data) setMetrics(data);
        });
    };

    const refreshAll = () => {
      if (!isMounted) return;
      fetchMetrics().catch((err) => console.error('Failed to refresh admin metrics:', err));
      fetchListingsData();
    };

    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refreshAll, 250);
    };

    Promise.all([fetchMetrics(), fetchListingsData()]).finally(() => {
      hideGlobalLoader();
    });

    window.addEventListener('agrolnk_kyc_updated', scheduleRefresh);
    window.addEventListener('agrolnk_user_profile_updated', scheduleRefresh);
    window.addEventListener('agrolnk_orders_updated', scheduleRefresh);
    window.addEventListener('agrolnk_order_updated', scheduleRefresh);
    window.addEventListener('agrolnk_financing_updated', scheduleRefresh);
    window.addEventListener('agrolnk_listings_updated', scheduleRefresh);
    window.addEventListener('agrolnk_deliveries_updated', scheduleRefresh);
    window.addEventListener('agrolnk_delivery_updated', scheduleRefresh);
    window.addEventListener('storage', scheduleRefresh);

    const channel = supabase
      .channel(`admin_dashboard_realtime_${user.id || 'all'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        invalidateCache('admin:', 'profile:', 'warehouses:');
        scheduleRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'listings' }, () => {
        invalidateCache('listings:');
        scheduleRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financing_requests' }, scheduleRefresh)
      .subscribe();

    return () => {
      isMounted = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      hideGlobalLoader();
      window.removeEventListener('agrolnk_kyc_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_user_profile_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_orders_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_order_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_financing_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_listings_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_deliveries_updated', scheduleRefresh);
      window.removeEventListener('agrolnk_delivery_updated', scheduleRefresh);
      window.removeEventListener('storage', scheduleRefresh);
      supabase.removeChannel(channel);
    };
  }, [user.id]);

  // Unquoted 30-Minute Freight RFQs (including >30-minute escalated loads)
  const unquotedRfqDeliveries = (Array.isArray(deliveries) ? deliveries : []).filter(
    (d) =>
      d.status === 'transport_requested' &&
      (!d.freightAmount || Number(d.freightAmount) === 0) &&
      (!d.quotesCount || d.quotesCount === 0)
  );
  const escalatedRfqCount = unquotedRfqDeliveries.filter(
    (d) => d.isRfqExpired || d.adminEscalated
  ).length;

  const handleOpenConciergeModal = (dlv) => {
    setConciergeRfq(dlv);
    setConciergeFreightAmount('');
    setConciergeTransporterName('');
    setConciergeVehicleType('');
    setConciergeVehicleNumber('');
    setConciergeDriverName('');
    setConciergeDriverPhone('');
  };

  const handleAssignConciergeQuote = async () => {
    if (!conciergeRfq) return;
    const amt = Number(conciergeFreightAmount || 0);
    const transporterName = conciergeTransporterName.trim();
    const vehicleType = conciergeVehicleType.trim();
    const vehicleNumber = conciergeVehicleNumber.trim().toUpperCase();
    const driverName = conciergeDriverName.trim();
    const driverPhone = conciergeDriverPhone.trim();

    if (!amt || amt <= 0) {
      toast.error('Please enter a valid verified freight quote amount (₹).');
      return;
    }
    if (!transporterName || !vehicleType || !vehicleNumber || !driverName) {
      toast.error('Please fill in fleet partner, vehicle class, vehicle registration #, and driver name.');
      return;
    }
    if (!/^\d{10}$/.test(driverPhone)) {
      toast.error('Please enter a valid 10-digit driver phone number.');
      return;
    }

    setIsAssigningQuote(true);
    try {
      await assignAdminFailSafeFreightQuote(
        conciergeRfq.id,
        {
          freightAmount: amt,
          transporterName,
          vehicleType,
          vehicleNumber,
          driverName,
          driverPhone,
        },
        user
      );
      toast.success(
        `Concierge freight quote (₹${amt.toLocaleString('en-IN')}) assigned! Buyer notified to complete Combined Escrow.`
      );
      setConciergeRfq(null);
      await fetchListingsData();
    } catch (err) {
      console.error('Error assigning concierge freight quote:', err);
      toast.error(err.message || 'Failed to assign concierge freight quote.');
    } finally {
      setIsAssigningQuote(false);
    }
  };

  const handleDeleteClick = async (lot) => {
    if (!lot) return;
    try {
      showGlobalLoader('Auditing Booking Status...', 'Verifying buyer orders and escrow locks before deletion...');
      const check = await checkListingBookings(lot.id);
      hideGlobalLoader();

      if (!check.canDelete) {
        setBlockedDeleteInfo({
          listing: lot,
          reason: check.reason,
          orderNumber: check.orderNumber,
          buyerName: check.buyerName,
        });
      } else {
        setListingToDelete(lot);
      }
    } catch (err) {
      hideGlobalLoader();
      console.error('Error checking listing bookings:', err);
      setListingToDelete(lot);
    }
  };

  const handleConfirmDelete = async () => {
    if (!listingToDelete) return;
    setIsDeleting(true);
    try {
      await deleteListing(listingToDelete.id, user.id);
      const msg = `"${listingToDelete.commodity}" listing was removed successfully from the marketplace.`;
      setDeleteSuccessMsg(msg);
      toast.success(msg);
      setTimeout(() => setDeleteSuccessMsg(null), 4000);
      setListingToDelete(null);
      if (selectedListing?.id === listingToDelete.id) {
        setSelectedListing(null);
      }
      await fetchListingsData();
    } catch (err) {
      console.error('Error deleting listing:', err);
      toast.error(err.message || 'Failed to delete listing.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Filter listings by search query and category
  const filteredListings = listings.filter((item) => {
    const matchesSearch =
      (item.commodity && item.commodity.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.variety && item.variety.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.farmerName && item.farmerName.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.district && item.district.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.id && String(item.id).toLowerCase().includes(searchQuery.toLowerCase()));

    if (!matchesSearch) return false;
    if (selectedCategory !== 'all' && item.commodity.toLowerCase() !== selectedCategory.toLowerCase()) {
      return false;
    }
    if (statusFilter === 'active' && item.status === 'sold') {
      return false;
    }
    if (statusFilter === 'sold' && item.status !== 'sold') {
      return false;
    }
    return true;
  });

  const uniqueCommodities = Array.from(new Set(listings.map((l) => l.commodity).filter(Boolean)));

  // Pagination calculations for Marketplace Produce Lots
  const totalPages = Math.ceil(filteredListings.length / itemsPerPage) || 1;
  const validCurrentPage = Math.min(Math.max(currentPage, 1), totalPages);
  const startIndex = (validCurrentPage - 1) * itemsPerPage;
  const paginatedListings = filteredListings.slice(startIndex, startIndex + itemsPerPage);

  return (
    <DashboardLayout currentUser={user} onNavigate={onNavigate}>
      <div className="space-y-5 sm:space-y-6 text-left max-w-7xl mx-auto pb-24 sm:pb-8">
        
        {/* Simple & Clean Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 sm:p-7 rounded-2xl bg-[#0B3326] text-white shadow-sm">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] sm:text-xs font-semibold px-2 sm:px-2.5 py-0.5 rounded-full bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/30">
                Platform Admin
              </span>
            </div>
            <h1 className="text-xl sm:text-3xl font-bold font-heading">
              Admin Overview
            </h1>
            <p className="hidden sm:block text-xs sm:text-sm text-[#DCFCE7]/80 mt-1">
              Monitor user verifications, marketplace produce catalog, and escrow settlements.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto pt-1 sm:pt-0">
            <Button
              variant="secondary"
              size="sm"
              icon={UserCheck}
              iconPosition="left"
              onClick={() => onNavigate('admin-verification')}
              className="font-semibold text-xs border-white/20 bg-white/10 text-white hover:bg-white/20 cursor-pointer justify-center py-2 sm:py-1.5"
            >
              KYC Queue ({metrics.pendingKYCCount})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={Landmark}
              iconPosition="left"
              onClick={() => onNavigate('admin-escrow')}
              className="font-semibold text-xs border-white/20 bg-white/10 text-white hover:bg-white/20 cursor-pointer justify-center py-2 sm:py-1.5"
            >
              Escrow Desk ({metrics.activeEscrowOrdersCount})
            </Button>
          </div>
        </div>

        {/* Delete Success Toast Notification */}
        {deleteSuccessMsg && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span className="text-xs sm:text-sm font-semibold">{deleteSuccessMsg}</span>
            </div>
            <button
              onClick={() => setDeleteSuccessMsg(null)}
              className="text-xs font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* 4 Clean Metric Cards (2x2 grid on mobile for instant glance, 4-col on desktop) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          
          {/* Total GMV */}
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-[#10B981]/40 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">Total Trade Value</span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-[#EBF5F0] text-[#10B981] shrink-0">
                <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-[#0B3326] truncate">
              {formatINR(metrics.totalGMV)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              {metrics.totalOrdersCount} orders processed
            </div>
          </div>

          {/* Platform Revenue */}
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-[#10B981]/40 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">
                Revenue ({(TOTAL_COMMISSION_RATE * 100).toFixed(2)}%)
              </span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-[#EBF5F0] text-[#10B981] shrink-0">
                <DollarSign className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-[#10B981] truncate">
              {formatINR(metrics.totalCommissionsEarned)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              {(BUYER_COMMISSION_RATE * 100).toFixed(2)}% Buyer + {(SELLER_COMMISSION_RATE * 100).toFixed(2)}% Seller
            </div>
          </div>

          {/* Escrow Locked */}
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-[#3B82F6]/40 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">Active Escrow</span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-blue-50 text-blue-600 shrink-0">
                <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-blue-700 truncate">
              {formatINR(metrics.totalEscrowLocked)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              {metrics.activeEscrowOrdersCount} orders in transit
            </div>
          </div>

          {/* Pending KYC */}
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-amber-400 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">Pending KYC</span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
                <UserCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-amber-600 truncate">
              {metrics.pendingKYCCount} Users
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              Awaiting approval
            </div>
          </div>

        </div>

        {/* 3 Operations, Credit & Warehouse Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-[#10B981]/40 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">Active Deliveries</span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
                <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-[#0B3326] truncate">
              {Number(metrics.activeDeliveriesCount || 0).toLocaleString('en-IN')}
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              Shipments currently in progress
            </div>
          </div>

          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-indigo-300 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">Financing Deployed</span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-indigo-50 text-indigo-600 shrink-0">
                <Landmark className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-indigo-700 truncate">
              {formatINR(metrics.totalFinancingDeployed || 0)}
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              Active crop &amp; trade credit
            </div>
          </div>

          <div className="p-3.5 sm:p-5 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs hover:border-teal-300 transition-colors">
            <div className="flex items-center justify-between text-xs text-[#566861] mb-1 sm:mb-2">
              <span className="font-medium text-[11px] sm:text-xs truncate">Warehouse Stock</span>
              <div className="p-1 sm:p-1.5 rounded-lg bg-teal-50 text-teal-600 shrink-0">
                <Building2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-teal-700 truncate">
              {Number(metrics.storedWarehouseTonnes || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} MT
            </div>
            <div className="text-[10px] sm:text-[11px] text-[#566861] mt-0.5 sm:mt-1 truncate">
              Stored in partner warehouses
            </div>
          </div>
        </div>

        {/* 3 Direct Action Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          
          <button
            type="button"
            onClick={() => onNavigate('admin-verification')}
            className="p-5 rounded-2xl bg-white border border-[#E5EDE8] hover:border-[#10B981] hover:shadow-sm transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 rounded-xl bg-[#EBF5F0] text-[#10B981] flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-[#566861] group-hover:text-[#10B981] group-hover:translate-x-1 transition-all" />
            </div>
            <h3 className="text-sm font-bold text-[#0B3326]">
              User KYC Verification
            </h3>
            <p className="text-xs text-[#566861] mt-1">
              Approve pending farmers, buyers, transporters, and warehouses.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('admin-escrow')}
            className="p-5 rounded-2xl bg-white border border-[#E5EDE8] hover:border-[#10B981] hover:shadow-sm transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 rounded-xl bg-[#EBF5F0] text-[#10B981] flex items-center justify-center">
                <Landmark className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-[#566861] group-hover:text-[#10B981] group-hover:translate-x-1 transition-all" />
            </div>
            <h3 className="text-sm font-bold text-[#0B3326]">
              Buyer Call & Escrow Release Desk
            </h3>
            <p className="text-xs text-[#566861] mt-1">
              Verify delivered produce with buyer by phone & 1-click disburse to farmer bank account.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('admin-disputes')}
            className="p-5 rounded-2xl bg-white border border-[#E5EDE8] hover:border-amber-400 hover:shadow-sm transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <Scale className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-[#566861] group-hover:text-amber-600 group-hover:translate-x-1 transition-all" />
            </div>
            <h3 className="text-sm font-bold text-[#0B3326]">
              Inspection Disputes
            </h3>
            <p className="text-xs text-[#566861] mt-1">
              Review and resolve quality complaints before releasing payment.
            </p>
          </button>

        </div>

        {/* ========================================================================= */}
        {/* 30-MINUTE FREIGHT RFQ CONCIERGE & ESCALATION DESK (ZERO-BID FAIL-SAFE)    */}
        {/* ========================================================================= */}
        {unquotedRfqDeliveries.length > 0 && (
          <div className="p-4 sm:p-6 rounded-2xl bg-gradient-to-r from-amber-50 via-[#FFFBEB] to-white border-2 border-amber-300 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-amber-200/80">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5 text-amber-700" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-extrabold text-amber-950 font-heading">
                      Pending Transport Requests ({unquotedRfqDeliveries.length} Needs Quote)
                    </h2>
                    {escalatedRfqCount > 0 && (
                      <Badge variant="amber" size="xs">
                        🚨 {escalatedRfqCount} Escalated (&gt;30m • Call Buyer Now)
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-amber-900/80 mt-0.5">
                    If no transporter quotes within 30 minutes, call the buyer &amp; offline fleet partner to assign a verified concierge freight quote so the buyer can lock Combined Escrow.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {unquotedRfqDeliveries.map((dlv) => {
                const isEscalated = dlv.isRfqExpired || dlv.adminEscalated;
                const originDistrict = dlv.pickupLocation?.district || 'Origin';
                const originState = dlv.pickupLocation?.state || 'India';
                const destDistrict = dlv.deliveryLocation?.district || 'Destination';
                const destState = dlv.deliveryLocation?.state || 'India';
                const buyerPhone = dlv.deliveryLocation?.phone || 'Contact in Profile';

                return (
                  <div
                    key={dlv.id}
                    className={`p-4 rounded-2xl bg-white border flex flex-col justify-between gap-3 shadow-2xs ${
                      isEscalated ? 'border-rose-300 ring-2 ring-rose-500/10' : 'border-amber-200'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-[#0B3326]">
                          {dlv.orderNumber} • {dlv.deliveryNumber}
                        </span>
                        <Badge variant={isEscalated ? 'amber' : 'blue'} size="xs">
                          {isEscalated ? '🚨 30m Elapsed — Escalated' : '⏱ Live 30m Bidding'}
                        </Badge>
                      </div>
                      <div className="text-xs font-bold text-[#14211D]">
                        {dlv.commodity} ({dlv.quantity} {dlv.unit})
                      </div>
                      <div className="text-[11px] text-[#566861] flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                        <span>
                          <strong>{originDistrict}, {originState}</strong> → <strong>{destDistrict}, {destState}</strong>
                        </span>
                      </div>
                      <div className="text-[11px] text-[#566861] flex items-center justify-between pt-1 border-t border-gray-100">
                        <span>
                          Buyer: <strong className="text-[#0B3326]">{dlv.buyerName || 'Buyer'}</strong> ({buyerPhone})
                        </span>
                        <span>
                          Seller: <strong className="text-[#0B3326]">{dlv.farmerName || 'Seller'}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5EDE8]">
                      <Button
                        variant="accent"
                        size="sm"
                        icon={PhoneCall}
                        iconPosition="left"
                        onClick={() => handleOpenConciergeModal(dlv)}
                        className="text-xs font-bold py-1.5 px-3.5 cursor-pointer bg-[#0B3326] hover:bg-[#144234] text-white"
                      >
                        Assign Concierge Freight Quote
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MARKETPLACE PRODUCE LISTINGS & MODERATION (WITH SAFE DELETE OPTION)       */}
        {/* ========================================================================= */}
        <div className="p-5 sm:p-6 rounded-2xl bg-white border border-[#E5EDE8] shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E5EDE8]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EBF5F0] text-[#10B981] flex items-center justify-center">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#0B3326] font-heading flex items-center gap-2">
                  <span title="Marketplace Produce Lots" className="cursor-help sm:cursor-default">
                    <span className="inline sm:hidden">Market Lots</span>
                    <span className="hidden sm:inline">Marketplace Produce Lots</span>
                  </span>
                  <span
                    title={`${filteredListings.filter((l) => l.status !== 'sold').length} Active • ${filteredListings.filter((l) => l.status === 'sold').length} Sold Out`}
                    className="text-xs px-2 py-0.5 rounded-full bg-[#EBF5F0] text-[#10B981] font-bold cursor-help sm:cursor-default shrink-0"
                  >
                    <span className="inline sm:hidden">{filteredListings.length} Lots</span>
                    <span className="hidden sm:inline">
                      {filteredListings.filter((l) => l.status !== 'sold').length} Active &bull; {filteredListings.length} Total
                    </span>
                  </span>
                </h2>
                <p className="hidden sm:block text-xs text-[#566861]">
                  View, inspect, and moderate listed agricultural produce. Only unbooked items can be safely removed.
                </p>
              </div>
            </div>

            {/* Search, Status & Category Filter */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-56">
                <Search className="w-4 h-4 text-[#566861] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search commodity or seller..."
                  className="w-full pl-9 pr-3 py-2 sm:py-1.5 rounded-xl border border-[#E5EDE8] bg-[#F8FAF8] text-xs focus:outline-none focus:border-[#10B981] focus:bg-white transition-all"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filter listings by status"
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-xl border border-[#E5EDE8] bg-[#F8FAF8] text-xs font-medium text-[#0B3326] focus:outline-none focus:border-[#10B981]"
              >
                <option value="all">All Statuses ({listings.length})</option>
                <option value="active">Active ({listings.filter((l) => l.status !== 'sold').length})</option>
                <option value="sold">Sold Out ({listings.filter((l) => l.status === 'sold').length})</option>
              </select>

              {uniqueCommodities.length > 0 && (
                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    setSelectedCategory(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-xl border border-[#E5EDE8] bg-[#F8FAF8] text-xs font-medium text-[#0B3326] focus:outline-none focus:border-[#10B981]"
                >
                  <option value="all">All Commodities ({listings.length})</option>
                  {uniqueCommodities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Listings Table / Cards */}
          {filteredListings.length > 0 ? (
            <>
              {/* Desktop Table View (Hidden on mobile) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAF8] text-[#566861] font-bold border-b border-[#E5EDE8]">
                      <th className="py-3 px-3">Commodity & Variety</th>
                      <th className="py-3 px-3">Seller / Origin</th>
                      <th className="py-3 px-3">Grade & Quantity</th>
                      <th className="py-3 px-3">Spot Price / Total</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5EDE8]">
                    {paginatedListings.map((lot) => {
                      const fallbackImg = COMMODITY_IMAGES[lot.commodity] || 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=800&auto=format&fit=crop&q=80';
                      const imgUrl = Array.isArray(lot.images) && lot.images[0] ? lot.images[0] : fallbackImg;
                      const totalVal = Number(lot.quantity || 0) * Number(lot.price || 0);

                      return (
                        <tr key={lot.id} className="hover:bg-[#F8FAF8] transition-colors group">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-3">
                              <img
                                src={imgUrl}
                                alt={lot.commodity}
                                className="w-10 h-10 rounded-xl object-cover border border-[#E5EDE8] shrink-0"
                              />
                              <div>
                                <div className="font-bold text-[#0B3326] text-xs sm:text-sm">
                                  {lot.commodity}
                                </div>
                                <div className="text-[11px] text-[#566861]">
                                  {lot.variety || 'Standard Quality'} &bull; Lot #{lot.id?.slice(0, 8)}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="font-semibold text-[#0B3326]">
                              {lot.farmerName || 'Registered Producer'}
                            </div>
                            <div className="text-[11px] text-[#566861] flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-[#10B981]" />
                              <span>{[lot.district, lot.state].filter(Boolean).join(', ') || 'Location not specified'}</span>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5 mb-0.5">
                              <span className="px-1.5 py-0.5 rounded-md bg-[#EBF5F0] text-[#10B981] font-bold text-[10px]">
                                Grade {lot.grade || 'A'}
                              </span>
                            </div>
                            <div className="font-bold text-[#0B3326]">
                              {Number(lot.quantity || 0).toLocaleString('en-IN')} {lot.unit || 'kg'}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div className="font-bold text-[#10B981]">
                              ₹{Number(lot.price || 0).toLocaleString('en-IN')}/{lot.unit || 'kg'}
                            </div>
                            <div className="text-[11px] text-[#566861]">
                              Total: {formatINR(totalVal)}
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${
                              lot.status === 'sold'
                                ? 'bg-neutral-100 text-neutral-600'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${lot.status === 'sold' ? 'bg-neutral-400' : 'bg-emerald-500'}`} />
                              {lot.status === 'sold' ? 'Sold Out' : 'Active Listing'}
                            </span>
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedListing(lot)}
                                className="px-2.5 py-1.5 rounded-lg border border-[#E5EDE8] hover:border-[#10B981] hover:bg-[#F2FBF6] text-[#0B3326] font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1"
                                title="View Full Produce Details"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDeleteClick(lot)}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 hover:border-rose-300 text-rose-700 font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1"
                                title="Delete Produce Lot (Allowed only if unbooked)"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View (Optimized for phones) */}
              <div className="block md:hidden space-y-3">
                {paginatedListings.map((lot) => {
                  const fallbackImg = COMMODITY_IMAGES[lot.commodity] || 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=800&auto=format&fit=crop&q=80';
                  const imgUrl = Array.isArray(lot.images) && lot.images[0] ? lot.images[0] : fallbackImg;
                  const totalVal = Number(lot.quantity || 0) * Number(lot.price || 0);

                  return (
                    <div
                      key={lot.id}
                      className="p-3.5 rounded-2xl bg-white border border-[#E5EDE8] shadow-2xs space-y-3 text-left"
                    >
                      {/* Top: Image, Commodity, Status */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={imgUrl}
                            alt={lot.commodity}
                            className="w-11 h-11 rounded-xl object-cover border border-[#E5EDE8] shrink-0"
                          />
                          <div className="min-w-0">
                            <h4 className="font-bold text-[#0B3326] text-sm truncate">
                              {lot.commodity}
                            </h4>
                            <p className="text-[11px] text-[#566861] truncate">
                              {lot.variety || 'Standard'} &bull; #{lot.id?.slice(0, 6)}
                            </p>
                            <p className="text-[11px] font-semibold text-[#0B3326] truncate">
                              {lot.farmerName || 'Producer'}
                            </p>
                          </div>
                        </div>

                        <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          lot.status === 'sold'
                            ? 'bg-neutral-100 text-neutral-600'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${lot.status === 'sold' ? 'bg-neutral-400' : 'bg-emerald-500'}`} />
                          {lot.status === 'sold' ? 'Sold' : 'Active'}
                        </span>
                      </div>

                      {/* Middle: Metrics grid */}
                      <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs">
                        <div>
                          <span className="text-[10px] text-[#566861] uppercase font-semibold block">Qty & Grade</span>
                          <span className="font-bold text-[#0B3326] text-xs">
                            {Number(lot.quantity || 0).toLocaleString('en-IN')} {lot.unit || 'kg'} (Gr. {lot.grade || 'A'})
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[#566861] uppercase font-semibold block">Rate & Total</span>
                          <span className="font-bold text-[#10B981] text-xs">
                            ₹{Number(lot.price || 0).toLocaleString('en-IN')}/{lot.unit || 'kg'}
                          </span>
                          <span className="text-[10px] text-[#566861] block">
                            {formatINR(totalVal)}
                          </span>
                        </div>
                      </div>

                      {/* Actions: View and Delete */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSelectedListing(lot)}
                          className="py-2 px-3 rounded-xl border border-[#E5EDE8] hover:border-[#10B981] hover:bg-[#F2FBF6] text-[#0B3326] font-semibold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#10B981]" />
                          <span>View Details</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteClick(lot)}
                          className="py-2 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          <span>Delete Lot</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

            {/* Pagination Controls */}
            <Pagination
              currentPage={validCurrentPage}
              totalPages={totalPages}
              totalItems={filteredListings.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
            />
          </>
          ) : (
            <div className="py-12 text-center text-[#566861] space-y-2">
              <Package className="w-8 h-8 text-[#10B981] mx-auto opacity-50" />
              <p className="font-semibold text-sm text-[#0B3326]">No Produce Listings Found</p>
              <p className="text-xs">No marketplace items match the selected filter criteria.</p>
            </div>
          )}
        </div>

        {/* Produce Detail Modal (Admin View & Delete) */}
        {selectedListing && (
          <ProduceDetailModal
            listing={selectedListing}
            isOpen={Boolean(selectedListing)}
            onClose={() => setSelectedListing(null)}
            onDelete={(lot) => {
              setSelectedListing(null);
              handleDeleteClick(lot);
            }}
          />
        )}

        {/* 1. Safe Delete Confirmation Modal (When 0 active bookings) */}
        {listingToDelete && (
          <Modal
            isOpen={Boolean(listingToDelete)}
            onClose={() => !isDeleting && setListingToDelete(null)}
            title="Confirm Produce Removal"
            subtitle="Marketplace Catalog Moderation"
            icon={Trash2}
            iconColor="text-rose-600"
            iconBg="bg-rose-50"
            maxWidth="max-w-md"
            footer={
              <div className="flex items-center justify-end gap-2 w-full">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isDeleting}
                  onClick={() => setListingToDelete(null)}
                  className="px-4 py-2"
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                >
                  {isDeleting ? 'Removing...' : 'Delete Listing'}
                </Button>
              </div>
            }
          >
            <div className="space-y-4 text-left">
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block text-sm mb-0.5 text-amber-950">
                    Are you sure you want to delete this listing?
                  </span>
                  This will permanently remove the listed lot for{' '}
                  <strong className="text-amber-950 font-bold">"{listingToDelete.commodity}"</strong>{' '}
                  ({Number(listingToDelete.quantity).toLocaleString()} {listingToDelete.unit || 'kg'} by{' '}
                  {listingToDelete.farmerName || 'Farmer'}) from the AgrowLink national marketplace.
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-1.5 text-xs text-[#566861]">
                <div className="flex items-center justify-between">
                  <span>Booking Audit:</span>
                  <span className="font-bold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    0 Active Orders (Safe to Remove)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Lot Reference:</span>
                  <span className="font-mono text-[#0B3326] font-semibold">#{listingToDelete.id?.slice(0, 10)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Seller Name:</span>
                  <span className="text-[#0B3326] font-semibold">{listingToDelete.farmerName || 'Verified Producer'}</span>
                </div>
              </div>
            </div>
          </Modal>
        )}

        {/* 2. Blocked Deletion Warning Modal (When produce is actively booked/ordered) */}
        {blockedDeleteInfo && (
          <Modal
            isOpen={Boolean(blockedDeleteInfo)}
            onClose={() => setBlockedDeleteInfo(null)}
            title="Deletion Blocked"
            subtitle="Active Buyer Booking Protection Policy"
            icon={Lock}
            iconColor="text-amber-600"
            iconBg="bg-amber-50"
            maxWidth="max-w-lg"
            footer={
              <div className="flex items-center justify-end w-full">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setBlockedDeleteInfo(null)}
                  className="px-5 py-2 font-bold bg-[#0B3326] hover:bg-[#144234] text-white"
                >
                  Understood
                </Button>
              </div>
            }
          >
            <div className="space-y-4 text-left">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Cannot Delete Booked Produce Lot</span>
                </div>
                <p>
                  This produce lot cannot be removed because a buyer has already committed to purchase it under active contract/escrow.
                </p>
                {blockedDeleteInfo.orderNumber && (
                  <div className="p-2.5 rounded-lg bg-white border border-amber-200 text-xs text-amber-950 font-medium">
                    <div>
                      <strong>Active Order:</strong> #{blockedDeleteInfo.orderNumber}
                    </div>
                    {blockedDeleteInfo.buyerName && (
                      <div>
                        <strong>Buyer:</strong> {blockedDeleteInfo.buyerName}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-1.5 text-xs text-[#566861]">
                <div className="font-bold text-[#0B3326] text-xs">AgrowLink Escrow Protection Rule:</div>
                <p className="text-[11px] leading-relaxed">
                  Once a buyer deposits funds into the AgrowLink Escrow vault, the produce item is locked to guarantee fulfillment, dispatch logistics, and delivery OTP release.
                </p>
              </div>
            </div>
          </Modal>
        )}

        {/* 3. Admin 30-Minute Fail-Safe Concierge Freight Quote Modal */}
        {conciergeRfq && (
          <Modal
            isOpen={Boolean(conciergeRfq)}
            onClose={() => !isAssigningQuote && setConciergeRfq(null)}
            title="Assign Concierge Freight Quote"
            subtitle={`Pending Transport Requests (Needs Quote) • ${conciergeRfq.orderNumber}`}
            icon={Truck}
            iconColor="text-[#10B981]"
            iconBg="bg-[#EBF5F0]"
            maxWidth="max-w-lg"
            footer={
              <div className="flex items-center justify-end gap-2 w-full">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isAssigningQuote}
                  onClick={() => setConciergeRfq(null)}
                  className="px-4 py-2"
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isAssigningQuote}
                  onClick={handleAssignConciergeQuote}
                  className="px-5 py-2 bg-[#0B3326] hover:bg-[#144234] text-white font-bold cursor-pointer"
                >
                  {isAssigningQuote ? 'Assigning Quote...' : 'Assign Quote & Notify Buyer'}
                </Button>
              </div>
            }
          >
            <div className="space-y-4 text-left text-xs">
              <div className="p-3.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#566861]">Produce Load:</span>
                  <strong className="text-[#0B3326]">
                    {conciergeRfq.commodity} ({conciergeRfq.quantity} {conciergeRfq.unit})
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#566861]">Pickup Address (Admin View):</span>
                  <strong className="text-[#0B3326]">
                    {conciergeRfq.pickupLocation?.address ? `${conciergeRfq.pickupLocation.address}, ` : ''}
                    {conciergeRfq.pickupLocation?.district || 'Origin'}, {conciergeRfq.pickupLocation?.state || 'India'}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#566861]">Drop Address (Admin View):</span>
                  <strong className="text-[#0B3326]">
                    {conciergeRfq.deliveryLocation?.address ? `${conciergeRfq.deliveryLocation.address}, ` : ''}
                    {conciergeRfq.deliveryLocation?.district || 'Destination'}, {conciergeRfq.deliveryLocation?.state || 'India'}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#566861]">Buyer Contact:</span>
                  <strong className="text-emerald-800">
                    {conciergeRfq.buyerName} ({conciergeRfq.deliveryLocation?.phone || 'On File'})
                  </strong>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-[#0B3326] uppercase tracking-wider block">
                  Verified Freight Quote Amount (₹) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={conciergeFreightAmount}
                  onChange={(e) => setConciergeFreightAmount(e.target.value)}
                  placeholder="Enter agreed freight amount (e.g. 4500)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5EDE8] text-base font-extrabold text-[#0B3326] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="font-bold text-[#0B3326] block">Fleet Partner Name *</label>
                  <input
                    type="text"
                    value={conciergeTransporterName}
                    onChange={(e) => setConciergeTransporterName(e.target.value)}
                    placeholder="e.g. Sri Balaji Logistics"
                    className="w-full px-3 py-2 rounded-xl border border-[#E5EDE8] font-semibold text-[#14211D]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-[#0B3326] block">Vehicle Class *</label>
                  <input
                    type="text"
                    value={conciergeVehicleType}
                    onChange={(e) => setConciergeVehicleType(e.target.value)}
                    placeholder="e.g. Medium LCV (14ft Eicher)"
                    className="w-full px-3 py-2 rounded-xl border border-[#E5EDE8] font-semibold text-[#14211D]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-[#0B3326] block">Vehicle Registration # *</label>
                  <input
                    type="text"
                    value={conciergeVehicleNumber}
                    onChange={(e) => setConciergeVehicleNumber(e.target.value)}
                    placeholder="e.g. KA 01 AB 4321"
                    className="w-full px-3 py-2 rounded-xl border border-[#E5EDE8] font-mono font-bold text-[#14211D] uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-[#0B3326] block">Driver Name *</label>
                  <input
                    type="text"
                    value={conciergeDriverName}
                    onChange={(e) => setConciergeDriverName(e.target.value)}
                    placeholder="e.g. Ramesh Kumar"
                    className="w-full px-3 py-2 rounded-xl border border-[#E5EDE8] font-semibold text-[#14211D]"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="font-bold text-[#0B3326] block">Driver Phone (10-digit) *</label>
                  <input
                    type="tel"
                    maxLength={10}
                    value={conciergeDriverPhone}
                    onChange={(e) => setConciergeDriverPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="e.g. 9876543210"
                    className="w-full px-3 py-2 rounded-xl border border-[#E5EDE8] font-mono font-semibold text-[#14211D]"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 leading-relaxed">
                ✓ Assigning this concierge freight quote immediately updates the Buyer’s checkout screen so they can pay <strong>Combined Crop + Freight Escrow</strong> in one step.
              </div>
            </div>
          </Modal>
        )}

      </div>
    </DashboardLayout>
  );
}
