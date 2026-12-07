import React, { useState, useEffect } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Pagination from '../../components/ui/Pagination';
import ViewModeToggle from '../../components/ui/ViewModeToggle';
import FinancingCard from '../../components/financing/FinancingCard';
import FinancingRow from '../../components/financing/FinancingRow';
import FinancingRequestModal from '../../components/financing/FinancingRequestModal';
import FinancingReviewModal from '../../components/financing/FinancingReviewModal';
import FinancingStatusBadge from '../../components/financing/FinancingStatusBadge';
import UrgentLoanRequestModal from '../../components/financing/UrgentLoanRequestModal';
import BorrowerTermAcceptanceModal from '../../components/financing/BorrowerTermAcceptanceModal';
import {
  Landmark,
  ArrowLeft,
  ShoppingBag,
  TrendingUp,
  Clock,
  CheckCircle2,
  Plus,
  ShieldCheck,
  Package,
  FileText,
  DollarSign,
  Calendar,
  CreditCard,
  Banknote,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import { getFarmerOrders } from '../../utils/orders';
import { getFarmerFinancingRequests, getFinancingRequestForOrder, updateFinancingStatus } from '../../utils/financing';
import { toast } from '../../context/ToastContext';
import { showGlobalLoader, hideGlobalLoader } from '../../context/LoadingContext';

export default function FarmerFinancing({ currentUser, onNavigate, navState }) {
  const user = currentUser || { name: 'Farmer', id: '', role: 'farmer' };
  
  const [orders, setOrders] = useState([]);
  const [financingRequests, setFinancingRequests] = useState([]);
  const [ordersPage, setOrdersPage] = useState(1);
  const [requestsPage, setRequestsPage] = useState(1);
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('agrolnk_farmer_financing_viewmode') || 'rows';
    } catch {
      return 'rows';
    }
  });

  const handleSetViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('agrolnk_farmer_financing_viewmode', mode);
    } catch {}
  };

  const [selectedOrderForFinancing, setSelectedOrderForFinancing] = useState(
    navState?.orderForFinancing || null
  );
  const [selectedRequestForReview, setSelectedRequestForReview] = useState(null);
  const [selectedOfferForAcceptance, setSelectedOfferForAcceptance] = useState(null);
  const [isUrgentRequestOpen, setIsUrgentRequestOpen] = useState(false);

  const ITEMS_PER_PAGE = 6;

  const loadData = async () => {
    try {
      showGlobalLoader('Loading Agri-Credit Facility...', 'Calculating pre-harvest working capital & credit lines...');
      const [orderData, requestData] = await Promise.all([
        getFarmerOrders(user.id, user),
        getFarmerFinancingRequests(user.id, user),
      ]);
      setOrders(orderData || []);
      setFinancingRequests(requestData || []);
    } catch (err) {
      console.error('Error loading farmer financing:', err);
    } finally {
      hideGlobalLoader();
    }
  };

  useEffect(() => {
    loadData();

    const handleUpdated = () => {
      loadData();
    };

    window.addEventListener('agrolnk_financing_updated', handleUpdated);
    window.addEventListener('storage', handleUpdated);
    return () => {
      window.removeEventListener('agrolnk_financing_updated', handleUpdated);
      window.removeEventListener('storage', handleUpdated);
    };
  }, [user.id, user.email, user.name]);

  const safeRequests = Array.isArray(financingRequests) ? financingRequests : [];
  const safeOrders = Array.isArray(orders) ? orders : [];

  const requestByOrder = React.useMemo(() => {
    const map = new Map();
    safeRequests.forEach((req) => {
      if (req.orderNumber) map.set(req.orderNumber, req);
      if (req.orderId) map.set(req.orderId, req);
    });
    return map;
  }, [safeRequests]);

  // Derived metrics
  const activeRequestsCount = safeRequests.filter(
    (r) => r.status === 'pending' || r.status === 'under_review'
  ).length;

  const totalApprovedFunding = safeRequests
    .filter((r) => r.status === 'approved' || r.status === 'disbursed')
    .reduce((sum, r) => sum + (Number(r.approvedAmount) || Number(r.requestedAmount) || 0), 0);

  const eligibleOrders = safeOrders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      !requestByOrder.has(o.orderNumber) &&
      !requestByOrder.has(o.id)
  );

  const totalEligibleValue = eligibleOrders.reduce(
    (sum, o) => sum + (Number(o.totalAmount) || 0), 0
  );

  const totalOrdersPages = Math.ceil(eligibleOrders.length / ITEMS_PER_PAGE) || 1;
  const paginatedEligibleOrders = eligibleOrders.slice(
    (ordersPage - 1) * ITEMS_PER_PAGE,
    ordersPage * ITEMS_PER_PAGE
  );

  const totalRequestsPages = Math.ceil(safeRequests.length / ITEMS_PER_PAGE) || 1;
  const paginatedRequests = safeRequests.slice(
    (requestsPage - 1) * ITEMS_PER_PAGE,
    requestsPage * ITEMS_PER_PAGE
  );

  const handleWithdrawRequest = async (req) => {
    if (!window.confirm(`Withdraw loan application ${req.requestNumber || req.id}?`)) return;
    try {
      await updateFinancingStatus(req.id || req.requestNumber, 'cancelled', {
        reviewNotes: 'Withdrawn by farmer borrower',
      });
      toast.success(`Loan application ${req.requestNumber || ''} withdrawn.`);
    } catch (err) {
      toast.error(err?.message || 'Unable to withdraw loan application.');
    }
  };

  return (
    <DashboardLayout currentUser={user} onNavigate={onNavigate}>
      <div className="space-y-8 text-left">
        
        {/* Top Welcome Banner */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 p-6 sm:p-8 rounded-3xl bg-[#0B3326] text-white border border-[#14624A] shadow-md">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F4A37] text-xs font-semibold text-[#34D399] border border-[#14624A]">
              <Landmark className="w-3.5 h-3.5" /> AgrowLink Trade Liquidity Desk
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold font-heading text-white tracking-tight">
              Producer Financing
            </h1>
            <p className="text-sm text-[#DCFCE7]/90 leading-relaxed font-normal">
              Access immediate working capital loans & advances against your produce trades with easy 30–60 day repayment.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 w-full sm:w-auto">
            {/* BUTTON 1: NEED URGENT MONEY (FREE ASKING FOR ANY REASON) */}
            <Button
              variant="accent"
              size="md"
              icon={Banknote}
              iconPosition="left"
              onClick={() => setIsUrgentRequestOpen(true)}
              className="flex-1 sm:flex-initial font-bold text-xs py-2.5 px-4 shadow-md cursor-pointer justify-center"
            >
              Need Money? (Apply Now)
            </Button>

            {/* BUTTON 2: MY LOAN DEADLINES & REPAY (NAVIGATE TO DEDICATED PAGE) */}
            <Button
              variant="secondary"
              size="md"
              icon={Calendar}
              iconPosition="left"
              onClick={() => onNavigate('farmer-loan-repayments')}
              className="flex-1 sm:flex-initial font-bold text-xs py-2.5 px-4 border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white cursor-pointer justify-center"
            >
              My Deadlines & Repay
            </Button>

            <Button
              variant="secondary"
              size="md"
              icon={ShoppingBag}
              iconPosition="left"
              onClick={() => onNavigate('farmer-orders')}
              className="hidden md:inline-flex shrink-0 font-semibold text-xs border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white cursor-pointer"
            >
              Orders ({orders.length})
            </Button>
          </div>
        </div>

        {/* Term-Sheet Offer Confirmation Alert Banner */}
        {safeRequests.filter(r => r.status === 'offer_received').length > 0 && (
          <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-900 to-emerald-950 text-white border-2 border-emerald-500/60 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-pulse-subtle">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 border border-emerald-400/30">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/30 text-[11px] font-bold text-emerald-300">
                  ACTION REQUIRED
                </div>
                <h3 className="text-base font-bold text-white">
                  Institutional Loan Offer Received!
                </h3>
                <p className="text-xs text-emerald-200/90 leading-relaxed max-w-2xl">
                  A financial institution has approved your request and sent a term-sheet quote. Review the offered amount and interest rate, and confirm acceptance to lock your lender and receive funds in Escrow.
                </p>
              </div>
            </div>

            <Button
              variant="accent"
              size="md"
              icon={ArrowRight}
              iconPosition="right"
              onClick={() => {
                const pendingOffer = safeRequests.find(r => r.status === 'offer_received');
                if (pendingOffer) setSelectedOfferForAcceptance(pendingOffer);
              }}
              className="shrink-0 font-extrabold text-xs py-2.5 px-5 shadow-md cursor-pointer whitespace-nowrap"
            >
              Review & Confirm Terms
            </Button>
          </div>
        )}

        {/* Profile KYC Notice if borrower KYC is pending */}
        {user && (user.kycStatus === 'pending' || user.kyc_status === 'pending' || user.verificationStatus === 'pending') && (
          <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200/80 text-amber-950 flex items-start gap-3 text-xs">
            <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-bold block">Account KYC Verification Under Review</span>
              <p className="text-amber-900/80 leading-relaxed">
                Your profile is currently being reviewed by Admin. Your loan applications are safely saved and will be dispatched to institutional lenders the moment your KYC is approved.
              </p>
            </div>
          </div>
        )}

        {/* Core Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          
          {/* Available Eligible Liquidity */}
          <Card hoverEffect className="p-6 bg-white border border-[#E5EDE8] space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#566861]">Eligible Trade Volume</span>
              <div className="w-8 h-8 rounded-lg bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading">
              ₹{totalEligibleValue.toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-[#566861]">
              Across {eligibleOrders.length} confirmed produce transactions
            </div>
          </Card>

          {/* Active Requests */}
          <Card hoverEffect className="p-6 bg-white border border-[#E5EDE8] space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#566861]">Active Requests</span>
              <div className="w-8 h-8 rounded-lg bg-[#FEF3C7] text-[#D97706] flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#0B3326] font-heading">
              {activeRequestsCount}
            </div>
            <div className="text-[11px] text-[#566861]">
              Underwriting review in progress
            </div>
          </Card>

          {/* Approved & Active Funding */}
          <Card hoverEffect className="p-6 bg-white border border-[#E5EDE8] space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#566861]">Approved Funding</span>
              <div className="w-8 h-8 rounded-lg bg-[#F2FBF6] text-[#0B3326] flex items-center justify-center">
                <TrendingUp className="w-4 h-4 text-[#10B981]" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#10B981] font-heading">
              ₹{totalApprovedFunding.toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-[#10B981] font-semibold">
              100% Escrow Collateralized
            </div>
          </Card>

        </div>

        {/* Section 1: Eligible Transactions (Only unfinanced orders) */}
        {eligibleOrders.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-[#0B3326] font-heading">
                  Eligible Transactions for Liquidity ({eligibleOrders.length})
                </h2>
                <p className="text-xs text-[#566861]">
                  Request advances up to 85% of order value backed by verified AgrowLink trade agreements
                </p>
              </div>
            </div>

            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {paginatedEligibleOrders.map((order) => (
                  <Card key={order.id} className="p-5 bg-white border border-[#E5EDE8] shadow-xs space-y-4 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge variant="dark" size="sm">
                          {order.orderNumber}
                        </Badge>
                        <span className="text-xs text-[#566861]">
                          {order.state || 'Tamil Nadu'}
                        </span>
                      </div>

                      <div>
                        <h4 className="text-base font-bold text-[#14211D]">
                          {order.commodity} ({order.quantity} {order.unit})
                        </h4>
                        <p className="text-xs text-[#566861] mt-0.5">
                          Buyer: {order.buyerName || 'Buyer'}
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] flex items-center justify-between">
                        <span className="text-xs text-[#566861] font-medium">Transaction Value:</span>
                        <span className="text-base font-extrabold text-[#0B3326]">
                          ₹{Number(order.totalAmount || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#E5EDE8]">
                      <Button
                        variant="accent"
                        size="sm"
                        onClick={() => setSelectedOrderForFinancing(order)}
                        icon={Landmark}
                        iconPosition="left"
                        className="w-full font-bold text-xs py-2.5 shadow-xs cursor-pointer"
                      >
                        Request Financing
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>

              {eligibleOrders.length > 0 && (
                <Pagination
                  currentPage={ordersPage}
                  totalPages={totalOrdersPages}
                  onPageChange={setOrdersPage}
                  totalItems={eligibleOrders.length}
                  pageSize={ITEMS_PER_PAGE}
                />
              )}
            </div>
          </div>
        )}

        {/* Section 2: Active Financing Requests */}
        <div className="space-y-4 pt-4 border-t border-[#E5EDE8]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-[#0B3326] font-heading">
                My Financing Requests & Facilities ({financingRequests.length})
              </h2>
              <p className="text-xs text-[#566861]">
                Real-time status of your underwriting and liquidity disbursements
              </p>
            </div>

            <ViewModeToggle
              viewMode={viewMode}
              onViewModeChange={handleSetViewMode}
            />
          </div>

          {financingRequests.length > 0 ? (
            <div className="space-y-5">
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {paginatedRequests.map((request) => (
                    <FinancingCard
                      key={request.id}
                      request={request}
                      viewerRole="farmer"
                      onWithdraw={handleWithdrawRequest}
                      onView={(item) => {
                        if (item.status === 'offer_received') {
                          setSelectedOfferForAcceptance(item);
                        } else {
                          setSelectedRequestForReview(item);
                        }
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {paginatedRequests.map((request) => (
                    <FinancingRow
                      key={request.id}
                      request={request}
                      viewerRole="farmer"
                      onWithdraw={handleWithdrawRequest}
                      onView={(item) => {
                        if (item.status === 'offer_received') {
                          setSelectedOfferForAcceptance(item);
                        } else {
                          setSelectedRequestForReview(item);
                        }
                      }}
                    />
                  ))}
                </div>
              )}

              <Pagination
                currentPage={requestsPage}
                totalPages={totalRequestsPages}
                totalItems={financingRequests.length}
                itemsPerPage={ITEMS_PER_PAGE}
                onPageChange={setRequestsPage}
              />
            </div>
          ) : (
            <Card className="p-10 text-center border-2 border-dashed border-[#E5EDE8] rounded-3xl space-y-3">
              <Landmark className="w-8 h-8 text-[#10B981] mx-auto" />
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-[#0B3326]">No financing requests yet</h4>
                <p className="text-xs text-[#566861] max-w-sm mx-auto">
                  Select any eligible order above or apply for pre-harvest capital to unlock trade credit.
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigate('farmer-orders')}
                  icon={ShoppingBag}
                  iconPosition="left"
                  className="text-xs font-bold py-2 px-3.5 cursor-pointer"
                >
                  View Orders for Financing
                </Button>
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => setIsUrgentRequestOpen(true)}
                  icon={Banknote}
                  iconPosition="left"
                  className="text-xs font-bold py-2 px-3.5 shadow-sm cursor-pointer"
                >
                  Apply Urgent Liquidity
                </Button>
              </div>
            </Card>
          )}
        </div>

      </div>

      {/* Free-Asking Urgent Loan Request Modal */}
      {isUrgentRequestOpen && (
        <UrgentLoanRequestModal
          currentUser={user}
          onClose={() => setIsUrgentRequestOpen(false)}
          onSuccess={(newReq) => {
            loadData();
            setSelectedRequestForReview(newReq);
          }}
        />
      )}

      {/* Financing Request Modal from Selected Order */}
      {selectedOrderForFinancing && (
        <FinancingRequestModal
          order={selectedOrderForFinancing}
          currentUser={user}
          onClose={() => setSelectedOrderForFinancing(null)}
          onSuccess={(newReq) => {
            loadData();
            setSelectedRequestForReview(newReq);
          }}
        />
      )}

      {/* Borrower Term Sheet Review & Lender Confirmation Modal */}
      {selectedOfferForAcceptance && (
        <BorrowerTermAcceptanceModal
          isOpen={!!selectedOfferForAcceptance}
          request={selectedOfferForAcceptance}
          onClose={() => setSelectedOfferForAcceptance(null)}
          onUpdated={() => {
            loadData();
            setSelectedOfferForAcceptance(null);
          }}
        />
      )}

      {/* Request Inspection Modal */}
      {selectedRequestForReview && (
        <FinancingReviewModal
          request={selectedRequestForReview}
          viewerRole="farmer"
          onClose={() => setSelectedRequestForReview(null)}
          onStatusUpdated={() => loadData()}
        />
      )}
    </DashboardLayout>
  );
}
