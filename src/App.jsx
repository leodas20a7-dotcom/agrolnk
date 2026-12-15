import React, { useState, useEffect, lazy, Suspense, startTransition, useRef, useCallback } from 'react';
import Landing from './pages/Landing';
import RoleSelection from './pages/RoleSelection';
import Register from './pages/Register';
import Login from './pages/Login';
import ResetPassword from './pages/ResetPassword';

// Farmer Experience Module Pages (Code-Split)
const FarmerDashboard = lazy(() => import('./pages/farmer/FarmerDashboard'));
const CreateListing = lazy(() => import('./pages/farmer/CreateListing'));
const ListingPreview = lazy(() => import('./pages/farmer/ListingPreview'));
const MyListings = lazy(() => import('./pages/farmer/MyListings'));
const FarmerOrders = lazy(() => import('./pages/farmer/FarmerOrders'));
const CreateAuction = lazy(() => import('./pages/farmer/CreateAuction'));
const MyAuctions = lazy(() => import('./pages/farmer/MyAuctions'));
const FarmerFinancing = lazy(() => import('./pages/farmer/FarmerFinancing'));
const FarmerLoanRepayments = lazy(() => import('./pages/farmer/FarmerLoanRepayments'));
const FarmerDeliveries = lazy(() => import('./pages/farmer/FarmerDeliveries'));
const FarmerInventory = lazy(() => import('./pages/farmer/FarmerInventory'));
const FarmerDemands = lazy(() => import('./pages/farmer/FarmerDemands'));

// Buyer Marketplace Module Pages (Code-Split)
const BuyerDashboard = lazy(() => import('./pages/buyer/BuyerDashboard'));
const Marketplace = lazy(() => import('./pages/buyer/Marketplace'));
const ListingDetail = lazy(() => import('./pages/buyer/ListingDetail'));
const BuyerOrders = lazy(() => import('./pages/buyer/BuyerOrders'));
const LiveAuctions = lazy(() => import('./pages/buyer/LiveAuctions'));
const MyBids = lazy(() => import('./pages/buyer/MyBids'));
const BuyerFinancing = lazy(() => import('./pages/buyer/BuyerFinancing'));
const BuyerLoanRepayments = lazy(() => import('./pages/buyer/BuyerLoanRepayments'));
const BuyerDeliveries = lazy(() => import('./pages/buyer/BuyerDeliveries'));
const BuyerDemands = lazy(() => import('./pages/buyer/BuyerDemands'));

// Shared Auction Room Page (Code-Split)
const AuctionRoom = lazy(() => import('./pages/auction/AuctionRoom'));

// Financier Portal Experience Pages (Code-Split)
const FinancierDashboard = lazy(() => import('./pages/dashboards/FinancierDashboard'));
const UnderwritingDesk = lazy(() => import('./pages/financier/UnderwritingDesk'));
const FinancierPortfolio = lazy(() => import('./pages/financier/FinancierPortfolio'));
const DisbursementsLedger = lazy(() => import('./pages/financier/DisbursementsLedger'));

// Transporter Desk Module Pages (Code-Split)
const TransporterDashboard = lazy(() => import('./pages/transporter/TransporterDashboard'));
const TransporterLoads = lazy(() => import('./pages/transporter/TransporterLoads'));
const TransporterFleet = lazy(() => import('./pages/transporter/TransporterFleet'));

// Warehouse Dashboard (Code-Split)
const WarehouseDashboard = lazy(() => import('./pages/warehouse/WarehouseDashboard'));

// Food Processor Terminal (Code-Split)
const FoodProcessorDashboard = lazy(() => import('./pages/processor/FoodProcessorDashboard'));

// Admin Command Center Module Pages (Code-Split)
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const UserVerificationQueue = lazy(() => import('./pages/admin/UserVerificationQueue'));
const EscrowCommissionLedger = lazy(() => import('./pages/admin/EscrowCommissionLedger'));
const AdminDirectory = lazy(() => import('./pages/admin/AdminDirectory'));
const InspectionDisputes = lazy(() => import('./pages/admin/InspectionDisputes'));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings'));

import ProtectedRoute from './components/ProtectedRoute';
import FlashLoadingScreen from './components/ui/FlashLoadingScreen';
import ErrorBoundary from './components/ui/ErrorBoundary';
import { LoadingProvider, showGlobalLoader, hideGlobalLoader } from './context/LoadingContext';
import { ToastProvider } from './context/ToastContext';
import { getCurrentUser, syncAuthenticatedUserWithServer } from './utils/auth';
import { supabase } from './lib/supabase';
import { checkAndFinalizeExpiredAuctions } from './utils/auctions';

const PUBLIC_PAGES = new Set(['landing', 'role-selection', 'register', 'login', 'reset-password']);

const VALID_ROUTES = new Set([
  'landing',
  'role-selection',
  'register',
  'login',
  'reset-password',
  // Admin
  'admin-dashboard',
  'admin-verification',
  'admin-escrow',
  'admin-disputes',
  'admin-directory',
  'admin-settings',
  'admin-commodities',
  // Farmer & FPO
  'farmer-dashboard',
  'fpo-dashboard',
  'farmer-create-listing',
  'farmer-preview-listing',
  'farmer-my-listings',
  'farmer-orders',
  'farmer-create-auction',
  'farmer-my-auctions',
  'farmer-financing',
  'farmer-loan-repayments',
  'farmer-deliveries',
  'farmer-inventory',
  'farmer-demands',
  // Buyer
  'buyer-dashboard',
  'buyer-marketplace',
  'buyer-listing-detail',
  'buyer-demands',
  'buyer-orders',
  'buyer-live-auctions',
  'buyer-my-bids',
  'buyer-financing',
  'buyer-loan-repayments',
  'buyer-deliveries',
  // Shared
  'auction-room',
  // Financier
  'financier-dashboard',
  'financier-underwriting',
  'financier-portfolio',
  'financier-disbursements',
  // Transporter
  'transporter-dashboard',
  'transporter-loads',
  'transporter-trips',
  'transporter-fleet',
  // Warehouse
  'warehouse-dashboard',
  'warehouse-requests',
  'warehouse-inventory',
  'warehouse-chambers',
  // Food Processor
  'food-processor-dashboard',
  'food_processor-dashboard',
]);

/**
 * Strips #, queries, and trailing slashes from raw hash
 */
export function sanitizeRoute(rawHash) {
  if (!rawHash) return '';
  if (rawHash.includes('type=recovery') || rawHash.includes('reset-password')) {
    return 'reset-password';
  }
  let clean = rawHash.replace(/^[#/]+/, '').trim();
  clean = clean.split('?')[0].split('#')[0].replace(/\/+$/, '').trim();
  return clean;
}

/**
 * Resolves a route or shortcut/alias to a known valid route
 */
export function resolveRoute(rawRoute, user) {
  const clean = sanitizeRoute(rawRoute);
  const currentRole = user?.role || 'farmer';

  const roleDashboard = currentRole === 'food_processor' ? 'food-processor-dashboard' : `${currentRole}-dashboard`;

  if (!clean) {
    return user ? roleDashboard : 'landing';
  }

  // Enforce Food Processor Terminal containment
  if (currentRole === 'food_processor' && (clean === 'farmer-dashboard' || clean === 'buyer-dashboard')) {
    return 'food-processor-dashboard';
  }

  // Handle common aliases and shortcuts
  if (clean === 'dashboard') {
    return user ? roleDashboard : 'login';
  }
  if (clean === 'orders') {
    if (!user) return 'login';
    if (currentRole === 'food_processor') return 'food-processor-dashboard';
    return currentRole === 'fpo' ? 'farmer-orders' : `${currentRole}-orders`;
  }
  if (clean === 'financing') {
    if (!user) return 'login';
    if (currentRole === 'food_processor') return 'buyer-financing';
    return currentRole === 'fpo' ? 'farmer-financing' : `${currentRole}-financing`;
  }
  if (clean === 'deliveries') {
    if (!user) return 'login';
    if (currentRole === 'food_processor') return 'food-processor-dashboard';
    return currentRole === 'fpo' ? 'farmer-deliveries' : `${currentRole}-deliveries`;
  }
  if (clean === 'inventory') {
    return 'farmer-inventory';
  }
  if (clean === 'marketplace') {
    return 'buyer-marketplace';
  }
  if (clean === 'farmer-listings') {
    return 'farmer-my-listings';
  }
  if (clean === 'transporter-desk') {
    return 'transporter-dashboard';
  }
  if (clean === 'auctions') {
    return (user?.role === 'farmer' || user?.role === 'fpo' || user?.role === 'food_processor') ? 'farmer-my-auctions' : 'buyer-live-auctions';
  }

  if (VALID_ROUTES.has(clean)) {
    if (PUBLIC_PAGES.has(clean)) {
      if (user?.role && clean === 'landing') {
        return user.role === 'food_processor' ? 'food-processor-dashboard' : `${user.role}-dashboard`;
      }
      return clean;
    }
    // Protected page
    if (user) {
      return clean;
    }
    return 'login';
  }

  // Fallback for unknown routes
  return user ? roleDashboard : 'landing';
}

function getInitialPage() {
  const user = getCurrentUser();
  return resolveRoute(window.location.hash, user);
}

const PAGE_MESSAGES = {
  'buyer-marketplace': 'Loading Agricultural Marketplace...',
  'live-auctions': 'Connecting to Real-time Auction Floor...',
  'auction-room': 'Entering Live Auction Arena...',
  'farmer-orders': 'Retrieving Escrow Contracts & Orders...',
  'buyer-orders': 'Retrieving Procurement Orders...',
  'farmer-dashboard': 'Syncing Farmer Desk...',
  'fpo-dashboard': 'Syncing FPO Organisation Desk...',
  'buyer-dashboard': 'Syncing Buyer Terminal...',
  'financier-dashboard': 'Loading Capital & Liquidity Vault...',
  'warehouse-dashboard': 'Accessing Warehouse Storage Network...',
  'warehouse-requests': 'Opening Inbound Gate & Quote Requests...',
  'warehouse-inventory': 'Loading Stored e-NWR Inventory & Rent...',
  'warehouse-chambers': 'Loading Storage Chambers & Rates...',
  'food-processor-dashboard': 'Opening Food Processor Terminal...',
  'food_processor-dashboard': 'Opening Food Processor Terminal...',
  'transporter-dashboard': 'Syncing Logistics & Corridor Dispatch...',
  'transporter-loads': 'Opening Freight Load Board...',
  'transporter-trips': 'Loading Active & Completed Trips...',
  'transporter-fleet': 'Loading Commercial Fleet & Drivers...',
  'create-listing': 'Initializing Lot Assay Form...',
  'farmer-financing': 'Loading Working Capital Facilities...',
  'farmer-deliveries': 'Loading Active Dispatch Schedules...',
  'farmer-inventory': 'Connecting to Warehouse Storage & Receipts...',
  'admin-dashboard': 'Opening Executive Command Center...',
  'admin-verification': 'Loading KYC Verification Queue...',
  'admin-escrow': 'Auditing Escrow & Take-Rate Ledgers...',
  'admin-disputes': 'Accessing Quality Dispute Desk...',
  'admin-settings': 'Configuring Platform & User Directory...',
};

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => getCurrentUser());
  const [currentPage, setCurrentPage] = useState(() => getInitialPage());
  const [navState, setNavState] = useState({});
  const isNavigatingRef = useRef(false);

  // Live Server-Side Authentication & Session Hydration
  useEffect(() => {
    syncAuthenticatedUserWithServer()
      .then((authoritativeUser) => {
        if (authoritativeUser) {
          setCurrentUser(authoritativeUser);
        } else {
          setCurrentUser(null);
        }
      })
      .catch(() => {});

    if (supabase?.auth?.onAuthStateChange) {
      const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setCurrentPage('reset-password');
        } else if (event === 'SIGNED_OUT') {
          setCurrentUser(null);
          localStorage.removeItem('agrolnkUser');
          localStorage.removeItem('isAuthenticated');
        } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          const synced = await syncAuthenticatedUserWithServer();
          if (synced) setCurrentUser(synced);
        }
      });
      return () => subscription?.unsubscribe();
    }
  }, []);

  // Initial app load flash curtain to hide blank flashes
  useEffect(() => {
    showGlobalLoader('Synchronizing AgrowLink...', 'Connecting to decentralized commodity network...');
    const timer = setTimeout(() => {
      hideGlobalLoader();
    }, 350);
    return () => {
      clearTimeout(timer);
      hideGlobalLoader();
    };
  }, []);

  // Background daemon: Settle expired auction lots when tab is active (every 2 minutes)
  useEffect(() => {
    const runFinalizeCheck = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!getCurrentUser() && !['auctions', 'marketplace', 'landing'].includes(currentPage)) return;
      checkAndFinalizeExpiredAuctions().catch(() => {});
    };
    runFinalizeCheck();
    const interval = setInterval(runFinalizeCheck, 120000);
    return () => clearInterval(interval);
  }, []);

  const triggerFlashTransition = useCallback((targetPage) => {
    const msg = PAGE_MESSAGES[targetPage] || 'Loading AgrowLink...';
    showGlobalLoader(msg, 'Fetching verified records from network...');
    setTimeout(() => {
      hideGlobalLoader();
    }, 280);
  }, []);

  const handleNavigate = useCallback((page, state = {}, replace = false) => {
    const freshUser = state?.user !== undefined ? state.user : getCurrentUser();
    const resolvedPage = resolveRoute(page, freshUser);

    isNavigatingRef.current = true;
    setCurrentUser(freshUser || null);
    setNavState(state || {});
    setCurrentPage(resolvedPage);

    if (resolvedPage !== 'login' && resolvedPage !== 'landing' && resolvedPage !== 'role-selection') {
      triggerFlashTransition(resolvedPage);
    }

    const newHash = `#/${resolvedPage}`;
    if (window.location.hash !== newHash || window.location.pathname !== '/') {
      if (replace || window.location.pathname !== '/') {
        window.history.replaceState(null, '', `/${newHash}`);
      } else {
        window.location.hash = newHash;
      }
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    checkAndFinalizeExpiredAuctions().catch(() => {});
    setTimeout(() => {
      isNavigatingRef.current = false;
    }, 150);
  }, [triggerFlashTransition]);

  useEffect(() => {
    // 1. Force pathname normalization: Strip any legacy /demo or subpath and rewrite to root '/'
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      const initialTarget = getInitialPage();
      const currentHash = window.location.hash || `#/${initialTarget}`;
      window.history.replaceState(null, '', `/${currentHash}`);
    }

    const handleHashChange = () => {
      if (isNavigatingRef.current) {
        return;
      }
      const user = getCurrentUser();
      setCurrentUser(user || null);

      const resolved = resolveRoute(window.location.hash, user);
      if (resolved !== 'login' && resolved !== 'landing' && resolved !== 'role-selection') {
        triggerFlashTransition(resolved);
      }
      setCurrentPage(resolved);

      const targetHash = `#/${resolved}`;
      const isAuthHash = window.location.hash.includes('access_token') ||
                         window.location.hash.includes('type=recovery') ||
                         window.location.hash.includes('error=');
      if (!isAuthHash && (window.location.hash !== targetHash || window.location.pathname !== '/')) {
        window.history.replaceState(null, '', `/${targetHash}`);
      }
    };

    // Ensure clean valid hash on initial mount
    const initial = getInitialPage();
    const expectedHash = `#/${initial}`;
    const isAuthHash = window.location.hash.includes('access_token') ||
                       window.location.hash.includes('type=recovery') ||
                       window.location.hash.includes('error=');
    if (!isAuthHash && (window.location.hash !== expectedHash || window.location.pathname !== '/')) {
      window.history.replaceState(null, '', `/${expectedHash}`);
    }

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  return (
    <ErrorBoundary>
      <LoadingProvider>
        <ToastProvider>
          <div className="min-h-screen bg-[#F8FAF8] text-[#14211D]">
            <Suspense fallback={<FlashLoadingScreen message="Loading AgrowLink Portal..." />}>
      {/* 1. Public Landing Page */}
      {currentPage === 'landing' && (
        <Landing
          onNavigate={(target, state) => {
            if (target === 'register') {
              handleNavigate('role-selection', state);
            } else {
              handleNavigate(target, state);
            }
          }}
        />
      )}

      {/* 2. Role Selection Onboarding */}
      {currentPage === 'role-selection' && (
        <RoleSelection onNavigate={handleNavigate} navState={navState} />
      )}

      {/* 3. Register Page */}
      {currentPage === 'register' && (
        <Register onNavigate={handleNavigate} navState={navState} />
      )}

      {/* 4. Login Page */}
      {currentPage === 'login' && (
        <Login onNavigate={handleNavigate} navState={navState} />
      )}

      {/* 4b. Password Reset Route */}
      {currentPage === 'reset-password' && (
        <ResetPassword onNavigate={handleNavigate} navState={navState} />
      )}

      {/* 5. Farmer & FPO Experience Module Routes */}
      {(currentPage === 'farmer-dashboard' || currentPage === 'fpo-dashboard') && (
        <ProtectedRoute allowedRoles={['farmer', 'fpo']} onNavigate={handleNavigate}>
          <FarmerDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {/* 5b. Food Processor Terminal Route */}
      {(currentPage === 'food-processor-dashboard' || currentPage === 'food_processor-dashboard') && (
        <ProtectedRoute requiredRole="food_processor" onNavigate={handleNavigate}>
          <FoodProcessorDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-create-listing' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <CreateListing
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-preview-listing' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <ListingPreview
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-my-listings' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <MyListings
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-orders' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <FarmerOrders
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-create-auction' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <CreateAuction
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-my-auctions' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <MyAuctions
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-financing' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <FarmerFinancing
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-loan-repayments' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <FarmerLoanRepayments
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-deliveries' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <FarmerDeliveries
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-inventory' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <FarmerInventory
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'farmer-demands' && (
        <ProtectedRoute requiredRole="farmer" onNavigate={handleNavigate}>
          <FarmerDemands
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {/* 6. Buyer Marketplace & Auction Module Routes */}
      {currentPage === 'buyer-dashboard' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <BuyerDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-marketplace' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <Marketplace
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-listing-detail' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <ListingDetail
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-demands' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <BuyerDemands
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-orders' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <BuyerOrders
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-live-auctions' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <LiveAuctions
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-my-bids' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <MyBids
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-financing' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <BuyerFinancing
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-loan-repayments' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <BuyerLoanRepayments
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'buyer-deliveries' && (
        <ProtectedRoute requiredRole="buyer" onNavigate={handleNavigate}>
          <BuyerDeliveries
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {/* 7. Shared Live Auction Room (Farmer Monitor or Buyer Bidding) */}
      {currentPage === 'auction-room' && (
        <ProtectedRoute
          allowedRoles={['farmer', 'fpo', 'buyer', 'food_processor', 'admin']}
          onNavigate={handleNavigate}
        >
          <AuctionRoom
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
          />
        </ProtectedRoute>
      )}

      {/* 8. Financier Portal Experience Routes */}
      {currentPage === 'financier-dashboard' && (
        <ProtectedRoute requiredRole="financier" onNavigate={handleNavigate}>
          <FinancierDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'financier-underwriting' && (
        <ProtectedRoute requiredRole="financier" onNavigate={handleNavigate}>
          <UnderwritingDesk
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'financier-portfolio' && (
        <ProtectedRoute requiredRole="financier" onNavigate={handleNavigate}>
          <FinancierPortfolio
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'financier-disbursements' && (
        <ProtectedRoute requiredRole="financier" onNavigate={handleNavigate}>
          <DisbursementsLedger
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {/* 9. Transporter Desk Routes */}
      {currentPage === 'transporter-dashboard' && (
        <ProtectedRoute requiredRole="transporter" onNavigate={handleNavigate}>
          <TransporterDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'transporter-loads' && (
        <ProtectedRoute requiredRole="transporter" onNavigate={handleNavigate}>
          <TransporterLoads
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
            pageMode="loads"
          />
        </ProtectedRoute>
      )}

      {currentPage === 'transporter-trips' && (
        <ProtectedRoute requiredRole="transporter" onNavigate={handleNavigate}>
          <TransporterLoads
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={navState}
            pageMode="trips"
          />
        </ProtectedRoute>
      )}

      {currentPage === 'transporter-fleet' && (
        <ProtectedRoute requiredRole="transporter" onNavigate={handleNavigate}>
          <TransporterFleet
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {/* 10. Warehouse Operator Routes */}
      {currentPage === 'warehouse-dashboard' && (
        <ProtectedRoute requiredRole="warehouse" onNavigate={handleNavigate}>
          <WarehouseDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            pageMode="dashboard"
          />
        </ProtectedRoute>
      )}

      {currentPage === 'warehouse-requests' && (
        <ProtectedRoute requiredRole="warehouse" onNavigate={handleNavigate}>
          <WarehouseDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            pageMode="requests"
          />
        </ProtectedRoute>
      )}

      {currentPage === 'warehouse-inventory' && (
        <ProtectedRoute requiredRole="warehouse" onNavigate={handleNavigate}>
          <WarehouseDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            pageMode="inventory"
          />
        </ProtectedRoute>
      )}

      {currentPage === 'warehouse-chambers' && (
        <ProtectedRoute requiredRole="warehouse" onNavigate={handleNavigate}>
          <WarehouseDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            pageMode="chambers"
          />
        </ProtectedRoute>
      )}

      {/* 11. Admin Command Center Routes */}
      {currentPage === 'admin-dashboard' && (
        <ProtectedRoute requiredRole="admin" onNavigate={handleNavigate}>
          <AdminDashboard
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'admin-verification' && (
        <ProtectedRoute requiredRole="admin" onNavigate={handleNavigate}>
          <UserVerificationQueue
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'admin-escrow' && (
        <ProtectedRoute requiredRole="admin" onNavigate={handleNavigate}>
          <EscrowCommissionLedger
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'admin-disputes' && (
        <ProtectedRoute requiredRole="admin" onNavigate={handleNavigate}>
          <InspectionDisputes
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}

      {(currentPage === 'admin-settings' || currentPage === 'admin-commodities') && (
        <ProtectedRoute requiredRole="admin" onNavigate={handleNavigate}>
          <AdminSettings
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
            navState={currentPage === 'admin-commodities' ? { ...(navState || {}), initialTab: 'commodities' } : navState}
          />
        </ProtectedRoute>
      )}

      {currentPage === 'admin-directory' && (
        <ProtectedRoute requiredRole="admin" onNavigate={handleNavigate}>
          <AdminDirectory
            currentUser={currentUser || navState.user}
            onNavigate={handleNavigate}
          />
        </ProtectedRoute>
      )}
          </Suspense>
        </div>
        </ToastProvider>
      </LoadingProvider>
    </ErrorBoundary>
  );
}
