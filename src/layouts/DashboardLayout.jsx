import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  LogOut,
  ArrowLeft,
  Shield,
  User,
  ChevronRight,
  ChevronDown,
  LayoutDashboard,
  ShoppingBag,
  Gavel,
  Package,
  Landmark,
  CreditCard,
  Compass,
  Truck,
  Building2,
  Award,
  Tag,
  Sparkles,
  FileText,
  PieChart,
  Receipt,
  Menu,
  X,
  MessageSquare,
  Settings,
  Clock,
  Plus,
  Navigation,
  Globe
} from 'lucide-react';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import { logoutUser, getCurrentUser, getResolvedUserKycStatus, isUserKycVerified, fetchCurrentProfile } from '../utils/auth';
import { invalidateCache } from '../utils/requestCache';
import { supabase } from '../lib/supabase';
import logoImg from '../assets/Logo.jpeg';
import PrivacyChatDrawer from '../components/chat/PrivacyChatDrawer';
import UserProfileModal from '../components/profile/UserProfileModal';
import NotificationBell from '../components/notifications/NotificationBell';
import AlertModal from '../components/ui/AlertModal';
import { getTotalPlatformUnreadCount, subscribeToGlobalUnreadMessages, getSupportThreadKey } from '../utils/chat';

export default function DashboardLayout({
  children,
  currentUser,
  onNavigate,
  currentPage,
}) {
  const [activeUser, setActiveUser] = useState(() => currentUser || getCurrentUser() || {
    id: '',
    name: '',
    email: '',
    role: 'farmer',
  });

  const [currentKycStatus, setCurrentKycStatus] = useState(() => getResolvedUserKycStatus(activeUser));
  const [activeDropdown, setActiveDropdown] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [activeChatThread, setActiveChatThread] = useState(null);
  const [activePartnerContext, setActivePartnerContext] = useState(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const navRef = useRef(null);

  const user = useMemo(() => ({
    ...activeUser,
    role: activeUser?.role || currentUser?.role || getCurrentUser()?.role || 'farmer',
    kycStatus: currentKycStatus,
    verificationStatus: currentKycStatus,
  }), [activeUser, currentUser?.role, currentKycStatus]);

  useEffect(() => {
    if (currentUser) {
      setActiveUser(currentUser);
      setCurrentKycStatus(getResolvedUserKycStatus(currentUser));
    }
  }, [currentUser]);

  // Listen to profile updates globally
  useEffect(() => {
    const handleProfileUpdated = (e) => {
      if (e?.detail) {
        setActiveUser((prev) => ({
          ...prev,
          ...e.detail,
          // Guarantee role is never wiped or defaulted incorrectly
          role: e.detail.role || prev.role || currentUser?.role || getCurrentUser()?.role || 'farmer',
        }));
        setCurrentKycStatus(getResolvedUserKycStatus(e.detail));
      }
    };
    window.addEventListener('agrolnk_user_profile_updated', handleProfileUpdated);
    return () => window.removeEventListener('agrolnk_user_profile_updated', handleProfileUpdated);
  }, [currentUser]);

  // Listen to KYC verification approvals / status updates globally (cross-tab, focus & Realtime)
  useEffect(() => {
    let lastFocusSyncAt = 0;
    const syncKyc = async (forceRefresh = false) => {
      if (forceRefresh) {
        invalidateCache('profile:');
      }
      const status = getResolvedUserKycStatus(activeUser);
      setCurrentKycStatus(status);
      try {
        const profile = await fetchCurrentProfile();
        if (profile?.kycStatus) {
          setCurrentKycStatus(profile.kycStatus);
          setActiveUser((prev) => ({
            ...prev,
            kycStatus: profile.kycStatus,
            verificationStatus: profile.kycStatus,
            vanStatus: profile.vanStatus || prev.vanStatus,
            virtualAccountNumber: profile.virtualAccountNumber ?? prev.virtualAccountNumber,
            role: profile.role || prev.role || currentUser?.role || getCurrentUser()?.role || 'farmer',
          }));
        }
      } catch {}
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusSyncAt < 30000) return;
      lastFocusSyncAt = now;
      syncKyc(false);
    };

    const handleForcedSync = () => syncKyc(true);

    syncKyc(false);

    window.addEventListener('agrolnk_kyc_updated', handleForcedSync);
    window.addEventListener('storage', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }

    let profileChannel = null;
    if (activeUser?.id && supabase?.channel) {
      try {
        profileChannel = supabase
          .channel(`profile_kyc_sync_${activeUser.id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'profiles',
              filter: `id=eq.${activeUser.id}`,
            },
            () => {
              syncKyc(true);
            }
          )
          .subscribe();
      } catch {}
    }

    return () => {
      window.removeEventListener('agrolnk_kyc_updated', handleForcedSync);
      window.removeEventListener('storage', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
      if (profileChannel && supabase?.removeChannel) {
        supabase.removeChannel(profileChannel);
      }
    };
  }, [activeUser?.id, activeUser?.email]);

  // Dynamic calculation and live sync of unread messages count via Supabase Realtime
  useEffect(() => {
    const handleUnreadEvent = (e) => {
      if (e && e.detail && typeof e.detail.count === 'number') {
        setUnreadChatCount(e.detail.count);
      }
    };

    window.addEventListener('agrolnk_chat_unread_update', handleUnreadEvent);
    window.addEventListener('storage', handleUnreadEvent);

    const unsubscribeRealtime = subscribeToGlobalUnreadMessages(user, (count) => {
      setUnreadChatCount(count);
    });

    return () => {
      window.removeEventListener('agrolnk_chat_unread_update', handleUnreadEvent);
      window.removeEventListener('storage', handleUnreadEvent);
      if (typeof unsubscribeRealtime === 'function') {
        unsubscribeRealtime();
      }
    };
  }, [user?.id, user?.role, isChatOpen]);

  // Global listener to open chat for specific partners (e.g. warehouse operators)
  useEffect(() => {
    const handleOpenDirectChat = (e) => {
      const detail = e.detail || {};
      if (detail.threadKey) {
        setActiveChatThread(detail.threadKey);
      }
      setActivePartnerContext(detail);
      setIsChatOpen(true);
    };

    window.addEventListener('agrolnk_open_chat', handleOpenDirectChat);
    return () => window.removeEventListener('agrolnk_open_chat', handleOpenDirectChat);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (navRef.current && !navRef.current.contains(event.target)) {
        setActiveDropdown(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSignOutClick = () => {
    setMobileMenuOpen(false);
    setShowSignOutConfirm(true);
  };

  const handleConfirmSignOut = () => {
    setShowSignOutConfirm(false);
    logoutUser();
    onNavigate('login', { user: null }, true);
  };

  const roleColors = {
    farmer: {
      badge: 'emerald',
      title: 'Farmer Desk',
    },
    fpo: {
      badge: 'emerald',
      title: 'FPO Organisation Desk',
    },
    buyer: {
      badge: 'blue',
      title: 'Buyer Terminal',
    },
    financier: {
      badge: 'amber',
      title: 'Financial Institution',
    },
    transporter: {
      badge: 'purple',
      title: 'Transporter Desk',
    },
    warehouse: {
      badge: 'emerald',
      title: 'Warehouse Desk',
    },
    admin: {
      badge: 'rose',
      title: 'Admin Command Center',
    },
    food_processor: {
      badge: 'amber',
      title: 'Food Processor',
    },
  };

  const currentRoleConfig = roleColors[user.role] || roleColors.farmer;

  const adminNavGroups = [
    {
      type: 'single',
      label: 'Overview',
      page: 'admin-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'single',
      label: 'User KYC',
      page: 'admin-verification',
      icon: Shield,
    },
    {
      type: 'single',
      label: 'Escrow Ledger',
      page: 'admin-escrow',
      icon: Receipt,
    },
    {
      type: 'single',
      label: 'Disputes',
      page: 'admin-disputes',
      icon: Award,
    },
    {
      type: 'single',
      label: 'Directory',
      page: 'admin-directory',
      icon: Globe,
    },
    {
      type: 'single',
      label: 'Settings & Users',
      page: 'admin-settings',
      icon: Settings,
    },
  ];

  // Grouped 4-pillar clean navigation
  const farmerNavGroups = [
    {
      type: 'single',
      label: 'Dashboard',
      page: 'farmer-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'dropdown',
      id: 'trading',
      label: 'Trading Desk',
      icon: Package,
      items: [
        {
          label: 'Direct Listings',
          page: 'farmer-my-listings',
          icon: Tag,
          desc: 'Fixed-price produce catalog',
        },
        {
          label: 'Digital Auctions',
          page: 'farmer-my-auctions',
          icon: Gavel,
          desc: 'Live competitive clock lots',
        },
        {
          label: 'Buyer Requests',
          page: 'farmer-demands',
          icon: ShoppingBag,
          desc: 'Wanted produce & procurement tenders',
        },
      ],
    },
    {
      type: 'dropdown',
      id: 'fulfillment',
      label: 'Fulfillment',
      icon: Truck,
      items: [
        {
          label: 'Orders Received',
          page: 'farmer-orders',
          icon: ShoppingBag,
          desc: 'Buyer contracts & agreements',
        },
        {
          label: 'Deliveries & Dispatch',
          page: 'farmer-deliveries',
          icon: Truck,
          desc: 'Farmgate carrier logistics',
        },
      ],
    },
    {
      type: 'dropdown',
      id: 'services',
      label: 'Services & Vault',
      icon: Landmark,
      items: [
        {
          label: 'Trade Financing',
          page: 'farmer-financing',
          icon: Landmark,
          desc: 'Instant working capital advance',
        },
        {
          label: 'Warehouse & Storage',
          page: 'farmer-inventory',
          icon: Building2,
          desc: 'Safe storage & deposit receipts',
        },
      ],
    },
  ];

  const buyerNavGroups = [
    {
      type: 'single',
      label: 'Dashboard',
      page: 'buyer-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'dropdown',
      id: 'sourcing',
      label: 'Sourcing',
      icon: Compass,
      items: [
        {
          label: 'Direct Marketplace',
          page: 'buyer-marketplace',
          icon: Compass,
          desc: 'Fixed-price produce lots',
        },
        {
          label: 'Procurement Demands',
          page: 'buyer-demands',
          icon: FileText,
          desc: 'Post buy requirements & tenders',
        },
        {
          label: 'Live Clock Auctions',
          page: 'buyer-live-auctions',
          icon: Gavel,
          desc: 'Real-time bidding rooms',
        },
        {
          label: 'My Bids',
          page: 'buyer-my-bids',
          icon: ShoppingBag,
          desc: 'Active auction bid tracking',
        },
      ],
    },
    {
      type: 'dropdown',
      id: 'logistics',
      label: 'Orders & Dispatch',
      icon: Truck,
      items: [
        {
          label: 'Procurement Orders',
          page: 'buyer-orders',
          icon: ShoppingBag,
          desc: 'Agreements & escrow tracking',
        },
        {
          label: 'Inbound Deliveries',
          page: 'buyer-deliveries',
          icon: Truck,
          desc: 'Live physical consignment tracking',
        },
      ],
    },
    {
      type: 'single',
      label: 'Trade Credit',
      page: 'buyer-financing',
      icon: CreditCard,
    },
  ];

  const financierNavGroups = [
    {
      type: 'single',
      label: 'Dashboard',
      page: 'financier-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'single',
      label: 'Loan Requests',
      page: 'financier-underwriting',
      icon: FileText,
    },
    {
      type: 'single',
      label: 'Loans & Repayments',
      page: 'financier-portfolio',
      icon: PieChart,
    },
    {
      type: 'single',
      label: 'Disbursements',
      page: 'financier-disbursements',
      icon: Receipt,
    },
  ];

  const foodProcessorNavGroups = [
    {
      type: 'single',
      label: 'Dashboard',
      page: 'food-processor-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'dropdown',
      id: 'processor_materials',
      label: 'Buy & Sell',
      icon: Package,
      items: [
        {
          label: 'Buy Raw Crops',
          page: 'buyer-marketplace',
          icon: Compass,
          desc: 'Source grains & harvest lots directly from farmers',
        },
        {
          label: 'Raw Material Tenders',
          page: 'buyer-demands',
          icon: FileText,
          desc: 'Post bulk procurement tenders & compare farmer quotes',
        },
        {
          label: 'Sell Processed Products',
          page: 'farmer-my-listings',
          icon: Package,
          desc: 'Manage your catalog of milled & processed goods',
        },
      ],
    },
    {
      type: 'dropdown',
      id: 'processor_auctions',
      label: 'Auctions',
      icon: Gavel,
      items: [
        {
          label: 'My Auctions & Live Ticker',
          page: 'farmer-my-auctions',
          icon: Gavel,
          desc: 'Your active auctions, live room & history',
        },
        {
          label: 'Raw Crop Live Auctions',
          page: 'buyer-live-auctions',
          icon: Clock,
          desc: 'Bid on live crop harvest lots from farmers',
        },
      ],
    },
    {
      type: 'dropdown',
      id: 'processor_orders',
      label: 'Orders & Dispatch',
      icon: ShoppingBag,
      items: [
        {
          label: 'Purchases',
          page: 'buyer-orders',
          icon: ShoppingBag,
          desc: 'Crops bought from farmers & escrow',
        },
        {
          label: 'Orders',
          page: 'farmer-orders',
          icon: Tag,
          desc: 'Processed goods orders from retailers',
        },
        {
          label: 'Trucks & Deliveries',
          page: 'buyer-deliveries',
          icon: Truck,
          desc: 'Inbound raw crop consignments & OTP verification',
        },
        {
          label: 'Sales Deliveries',
          page: 'farmer-deliveries',
          icon: Truck,
          desc: 'Outbound processed goods dispatch to buyers',
        },
      ],
    },
    {
      type: 'single',
      label: 'Credit',
      page: 'buyer-financing',
      icon: Landmark,
    },
  ];

  const transporterNavGroups = [
    {
      type: 'single',
      label: 'Dashboard',
      page: 'transporter-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'single',
      label: 'Load Board',
      page: 'transporter-loads',
      icon: Compass,
    },
    {
      type: 'single',
      label: 'My Trips',
      page: 'transporter-trips',
      icon: Navigation,
    },
    {
      type: 'single',
      label: 'My Fleet',
      page: 'transporter-fleet',
      icon: Truck,
    },
  ];

  const warehouseNavGroups = [
    {
      type: 'single',
      label: 'Dashboard',
      page: 'warehouse-dashboard',
      icon: LayoutDashboard,
    },
    {
      type: 'single',
      label: 'Gate Inbound',
      page: 'warehouse-requests',
      icon: Truck,
    },
    {
      type: 'single',
      label: 'Inventory & Rent',
      page: 'warehouse-inventory',
      icon: Package,
    },
    {
      type: 'single',
      label: 'Chambers',
      page: 'warehouse-chambers',
      icon: Building2,
    },
  ];

  const getNavGroups = () => {
    if (user.role === 'admin') return adminNavGroups;
    if (user.role === 'buyer') return buyerNavGroups;
    if (user.role === 'farmer' || user.role === 'fpo') return farmerNavGroups;
    if (user.role === 'food_processor') return foodProcessorNavGroups;
    if (user.role === 'financier') return financierNavGroups;
    if (user.role === 'transporter') return transporterNavGroups;
    if (user.role === 'warehouse') return warehouseNavGroups;
    return [];
  };

  // If the organization or user name is very big, show only the single first word
  const getHeaderDisplayName = (name) => {
    if (!name) return 'User';
    const trimmed = name.trim();
    if (!trimmed) return 'User';
    const words = trimmed.split(/\s+/);
    // If the name is very big (multiple words and > 12 characters, or single word > 15 characters)
    if (words.length > 1 && trimmed.length > 12) {
      return words[0];
    }
    if (trimmed.length > 15) {
      return words[0];
    }
    return trimmed;
  };

  const navGroups = getNavGroups();

  return (
    <div className="min-h-screen bg-[#F8FAF8] flex flex-col">
      {/* Top Navbar */}
      <header className="bg-white border-b border-[#E5EDE8] sticky top-0 z-40 shadow-xs max-w-full">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="h-16 flex items-center justify-between gap-2 sm:gap-4">
            
            {/* 1. Left: Brand Logo & Desk Indicator */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                onClick={() => onNavigate('landing')}
                className="flex items-center gap-2 sm:gap-2.5 group focus:outline-none cursor-pointer shrink-0"
              >
                <img
                  src={logoImg}
                  alt="AgrowLink Logo"
                  className="w-8 h-8 sm:w-9 sm:h-9 object-contain rounded-xl bg-white border border-[#E5EDE8] p-0.5 shadow-xs shrink-0"
                />
                <div className="text-left shrink-0">
                  <span className="text-base sm:text-lg font-bold text-[#0B3326] font-heading leading-none block">
                    AgrowLink
                  </span>
                  <span className="text-[9px] sm:text-[10px] text-[#10B981] font-semibold uppercase tracking-wider block mt-0.5 whitespace-nowrap">
                    {currentRoleConfig.title}
                  </span>
                </div>
              </button>
            </div>

            {/* 2. Center: Grouped Modern Dropdown Navigation */}
            <nav ref={navRef} className="hidden lg:flex items-center gap-1 xl:gap-1.5">
              {navGroups.map((group, idx) => {
                if (group.type === 'single') {
                  const Icon = group.icon;
                  const isActiveSingle = currentPage === group.page;
                  return (
                    <button
                      key={group.page || idx}
                      onClick={() => onNavigate(group.page)}
                      className={`px-2.5 sm:px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                        isActiveSingle
                          ? 'bg-[#0B3326] text-white shadow-xs'
                          : 'text-[#566861] hover:text-[#0B3326] hover:bg-[#F2FBF6]'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${isActiveSingle ? 'text-[#34D399]' : 'text-[#10B981]'}`} />
                      <span>{group.label}</span>
                    </button>
                  );
                }

                // Dropdown menu
                const GroupIcon = group.icon;
                const isOpen = activeDropdown === group.id;

                return (
                  <div key={group.id} className="relative">
                    <button
                      type="button"
                      onClick={() => setActiveDropdown(isOpen ? null : group.id)}
                      className={`px-2.5 sm:px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                        isOpen
                          ? 'bg-[#0B3326] text-white shadow-xs'
                          : 'text-[#566861] hover:text-[#0B3326] hover:bg-[#F2FBF6]'
                      }`}
                    >
                      <GroupIcon className={`w-3.5 h-3.5 ${isOpen ? 'text-[#34D399]' : 'text-[#10B981]'}`} />
                      <span>{group.label}</span>
                      <ChevronDown
                        className={`w-3 h-3 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-white' : 'text-[#566861]'
                        }`}
                      />
                    </button>

                    {/* Dropdown Menu Popup */}
                    {isOpen && (
                      <div className="absolute top-full left-0 mt-2 w-64 p-2 rounded-2xl bg-white border border-[#E5EDE8] shadow-xl space-y-1 z-50 animate-in fade-in zoom-in-95 duration-150 text-left">
                        {group.items.map((subItem) => {
                          const SubIcon = subItem.icon;
                          return (
                            <button
                              key={subItem.page}
                              type="button"
                              onClick={() => {
                                setActiveDropdown(null);
                                onNavigate(subItem.page);
                              }}
                              className="w-full p-2.5 rounded-xl hover:bg-[#F2FBF6] transition-colors flex items-start gap-2.5 text-left cursor-pointer group"
                            >
                              <div className="w-7 h-7 rounded-lg bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-[#0B3326] group-hover:text-white transition-colors">
                                <SubIcon className="w-3.5 h-3.5 text-[#10B981] group-hover:text-[#34D399]" />
                              </div>
                              <div>
                                <span className="text-xs font-bold text-[#14211D] group-hover:text-[#0B3326] block">
                                  {subItem.label}
                                </span>
                                <span className="text-[10px] text-[#566861] block leading-tight">
                                  {subItem.desc}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            {/* 3. Right: Role Pill, Verification Status, User Avatar & Sign Out */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              {/* Role Badge */}
              <div className="hidden xs:inline-flex">
                <Badge variant={currentRoleConfig.badge} size="sm" dot={true}>
                  <span className="capitalize font-bold">{user.role}</span>
                </Badge>
              </div>

              {/* KYC Verification Badge Pill (for non-admin users) */}
              {user.role !== 'admin' && (
                (() => {
                  const isVerified = isUserKycVerified(user) || user.kycStatus === 'verified' || user.verificationStatus === 'verified';
                  return isVerified ? (
                    <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      ✓ Verified
                    </span>
                  ) : (
                    <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      Pending KYC
                    </span>
                  );
                })()
              )}

              {/* Header Real-Time Notification Bell */}
              <NotificationBell
                currentUser={user}
                onNavigate={onNavigate}
              />

              {/* User Avatar & Name Clickable Button */}
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(true)}
                title={user.name || 'User'}
                className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 border-l border-[#E5EDE8] hover:bg-[#F2FBF6] p-1 sm:p-1.5 rounded-2xl transition-all cursor-pointer group"
              >
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#0B3326] text-white flex items-center justify-center text-xs font-bold shadow-xs group-hover:ring-2 group-hover:ring-[#10B981] group-hover:scale-105 transition-all">
                  {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="text-left leading-tight hidden lg:block">
                  <span
                    className="block text-xs font-bold text-[#14211D] group-hover:text-[#0B3326] transition-colors truncate max-w-[100px] xl:max-w-[130px]"
                    title={user.name || 'User'}
                  >
                    {getHeaderDisplayName(user.name)}
                  </span>
                  <span
                    className="block text-[10px] text-[#566861] truncate max-w-[100px] xl:max-w-[130px]"
                    title={user.email}
                  >
                    {user.email}
                  </span>
                </div>
              </button>

              {/* Sign Out (Desktop only - mobile accesses sign out via collapsed drawer menu) */}
              <div className="hidden lg:flex items-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleSignOutClick}
                  icon={LogOut}
                  iconPosition="right"
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="text-xs text-[#566861] hover:text-rose-600 cursor-pointer p-2 whitespace-nowrap"
                />
              </div>

              {/* Mobile Menu Toggle Button */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="lg:hidden p-1.5 sm:p-2 rounded-xl text-[#566861] hover:text-[#0B3326] hover:bg-[#F8FAF8] cursor-pointer"
                aria-label="Toggle mobile menu"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>

          </div>

          {/* Mobile Drawer Menu */}
          {mobileMenuOpen && (
            <div className="lg:hidden py-4 border-t border-[#E5EDE8] space-y-3 text-left">
              {user.role !== 'admin' && (
                <div className="px-3 pb-2 border-b border-[#E5EDE8]/70 flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0B3326] truncate pr-2">{user.name || 'Account'}</span>
                  {isUserKycVerified(user) || user.kycStatus === 'verified' || user.verificationStatus === 'verified' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 shrink-0">
                      ✓ Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 shrink-0">
                      Pending KYC
                    </span>
                  )}
                </div>
              )}

              {navGroups.map((group, idx) => {
                if (group.type === 'single') {
                  const Icon = group.icon;
                  const isActiveMobile = currentPage === group.page;
                  return (
                    <button
                      key={group.page || idx}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onNavigate(group.page);
                      }}
                      className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2.5 transition-colors cursor-pointer ${
                        isActiveMobile
                          ? 'bg-[#0B3326] text-white shadow-xs'
                          : 'text-[#14211D] hover:bg-[#F2FBF6]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${isActiveMobile ? 'text-[#34D399]' : 'text-[#10B981]'}`} />
                      <span>{group.label}</span>
                    </button>
                  );
                }

                return (
                  <div key={group.id} className="space-y-1">
                    <span className="px-3 text-[10px] font-bold text-[#566861] uppercase tracking-wider block">
                      {group.label}
                    </span>
                    <div className="space-y-0.5 pl-2">
                      {group.items.map((subItem) => {
                        const SubIcon = subItem.icon;
                        return (
                          <button
                            key={subItem.page}
                            onClick={() => {
                              setMobileMenuOpen(false);
                              onNavigate(subItem.page);
                            }}
                            className="w-full px-3 py-2 rounded-xl text-xs font-bold text-[#14211D] hover:bg-[#F2FBF6] flex items-center gap-2"
                          >
                            <SubIcon className="w-3.5 h-3.5 text-[#10B981]" />
                            <span>{subItem.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div className="pt-2 border-t border-[#E5EDE8]">
                <button
                  type="button"
                  onClick={handleSignOutClick}
                  className="w-full px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}

        </div>
      </header>

      {/* Main Page Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-8 pb-20 sm:pb-10">
        {children}
      </main>

      {/* Modern Compact Footer */}
      <footer className="border-t border-[#E5EDE8] bg-white py-4 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#566861]">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#0B3326]">AgrowLink</span>
            <span className="hidden sm:inline">• Fairer, Direct Agricultural Exchange</span>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-[#10B981] font-semibold">
            <Shield className="w-3.5 h-3.5" />
            <span>100% Escrow <span className="hidden sm:inline">& Bank Grade Security</span></span>
          </div>
        </div>
      </footer>

      {/* Floating Privacy Chatbot Trigger */}
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-30">
        <button
          onClick={() => setIsChatOpen(true)}
          className="flex items-center gap-2 bg-[#0B3326] hover:bg-[#07241A] text-white p-3.5 md:px-4 md:py-3 rounded-full shadow-lg hover:shadow-xl transition-all duration-200 cursor-pointer group"
          title="Open Privacy Chatbot"
        >
          <div className="relative">
            <MessageSquare className="w-5 h-5 text-[#34D399]" />
            {unreadChatCount === 0 ? (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-[#0B3326] animate-pulse"></span>
            ) : (
              <span className="absolute -top-2 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#10B981] text-white text-[10px] font-bold flex md:hidden items-center justify-center border-2 border-[#0B3326]">
                {unreadChatCount}
              </span>
            )}
          </div>
          <span className="text-xs font-bold tracking-wide hidden md:inline">
            Secure Chat
          </span>
          {unreadChatCount > 0 && (
            <span className="hidden md:flex min-w-[20px] h-5 px-1.5 rounded-full bg-[#10B981] text-white text-[11px] font-bold items-center justify-center shadow-xs">
              {unreadChatCount}
            </span>
          )}
        </button>
      </div>

      {/* Privacy-Preserving Chatbot Drawer */}
      <PrivacyChatDrawer
        isOpen={isChatOpen}
        onClose={() => {
          setIsChatOpen(false);
          setActivePartnerContext(null);
          setActiveChatThread(null);
        }}
        currentUser={user}
        threadKey={activeChatThread || getSupportThreadKey(user)}
        partnerContext={activePartnerContext}
      />

      {/* User Profile & Auto-Fill Defaults Modal */}
      <UserProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        currentUser={user}
        onProfileUpdated={(updated) => {
          setActiveUser(updated);
        }}
      />

      {/* Sign Out Confirmation Modal */}
      {showSignOutConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative bg-white rounded-3xl p-7 max-w-sm w-full border border-[#E5EDE8] shadow-2xl text-center space-y-5">
            <button
              type="button"
              onClick={() => setShowSignOutConfirm(false)}
              aria-label="Close"
              className="absolute top-4 right-4 p-1.5 rounded-full text-[#8D9B95] hover:text-[#0B3326] hover:bg-[#F2FBF6] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mx-auto w-14 h-14 rounded-full bg-[#EBF5F0] border-4 border-[#F2FBF6] flex items-center justify-center">
              <div className="w-10 h-10 rounded-full bg-[#10B981] flex items-center justify-center text-white shadow-xs">
                <LogOut className="w-5 h-5" />
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-extrabold text-[#0B3326] font-heading">
                Do you want to sign out?
              </h3>
              <p className="text-xs text-[#566861] leading-relaxed">
                You will need to sign in again to access your account and dashboard.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setShowSignOutConfirm(false)}
                className="w-full py-2.5 px-4 rounded-xl border border-[#CBD7D0] bg-white hover:bg-[#F8FAF8] text-xs font-bold text-[#14211D] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSignOut}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0B3326] hover:bg-[#144B3A] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                Yes, Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
