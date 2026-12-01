import React, { useState, useEffect } from 'react';
import {
  X,
  Landmark,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  CreditCard
} from 'lucide-react';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import FinancingStatusBadge from './FinancingStatusBadge';
import { updateFinancingStatus, getFinancingRequestForOrder } from '../../utils/financing';
import { calculateOrderFinancials } from '../../utils/commission';
import { initiateBuyerMarginDepositCheckout } from '../../utils/razorpayRouteClient';
import { invalidateCache } from '../../utils/requestCache';

export default function FinancingReviewModal({
  request,
  viewerRole = 'financier', // 'financier' | 'farmer' | 'buyer'
  onClose,
  onStatusUpdated,
}) {
  const [activeRequest, setActiveRequest] = useState(request);
  const [approvedAmount, setApprovedAmount] = useState(
    request ? (request.approvedAmount || request.requestedAmount) : 0
  );
  const [reviewNotes, setReviewNotes] = useState(request?.reviewNotes || '');
  const [isUpdating, setIsUpdating] = useState(false);
  const [isPayingMargin, setIsPayingMargin] = useState(false);
  const [marginPaidSuccess, setMarginPaidSuccess] = useState(Boolean(request?.marginPaid));
  const [marginError, setMarginError] = useState('');

  useEffect(() => {
    setActiveRequest(request);
    if (request) {
      setApprovedAmount(request.approvedAmount || request.requestedAmount || 0);
      setReviewNotes(request.reviewNotes || '');
      setMarginPaidSuccess(Boolean(request.marginPaid));
    }

    let isMounted = true;
    const loadFresh = async () => {
      const orderNum = request?.orderNumber || request?.orderId;
      const reqId = request?.id || request?.requestNumber;
      if (reqId || orderNum) {
        const fresh = await getFinancingRequestForOrder(reqId || orderNum, reqId, viewerRole);
        if (isMounted && fresh) {
          setActiveRequest(fresh);
          setApprovedAmount(fresh.approvedAmount || fresh.requestedAmount || 0);
          setReviewNotes(fresh.reviewNotes || '');
          setMarginPaidSuccess(Boolean(fresh.marginPaid));
        }
      }
    };
    loadFresh();

    const handleSync = (e) => {
      const detail = e?.detail;
      const targetReq = activeRequest || request;
      if (!targetReq) return;
      if (
        detail &&
        (detail.id === targetReq.id ||
          detail.requestNumber === targetReq.requestNumber ||
          (detail.orderNumber === targetReq.orderNumber && (!detail.applicantRole || detail.applicantRole === targetReq.applicantRole)))
      ) {
        setActiveRequest(detail);
        setApprovedAmount(detail.approvedAmount || detail.requestedAmount || 0);
        setReviewNotes(detail.reviewNotes || '');
        setMarginPaidSuccess(Boolean(detail.marginPaid));
      } else {
        loadFresh();
      }
    };

    window.addEventListener('agrolnk_financing_updated', handleSync);
    window.addEventListener('storage', handleSync);

    return () => {
      isMounted = false;
      window.removeEventListener('agrolnk_financing_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [request?.id, request?.requestNumber, request?.orderNumber, request?.orderId, request?.status]);

  const curr = activeRequest || request;
  if (!curr) return null;

  const isFinancier = viewerRole === 'financier';
  const isBuyer = viewerRole === 'buyer';
  const isFarmer = viewerRole === 'farmer' || viewerRole === 'fpo';
  const isFarmerApplicant =
    curr.applicantRole === 'farmer' ||
    curr.applicantRole === 'fpo' ||
    (curr.applicantRole === 'food_processor' && curr.purpose === 'working_capital');
  const isBuyerCreditForSeller = isFarmer && !isFarmerApplicant;
  const isSettled = curr.status === 'repaid' || curr.status === 'settled' || curr.status === 'closed';
  const isRejected = curr.status === 'rejected' || curr.status === 'cancelled';
  const isApproved = curr.status === 'approved' || curr.status === 'disbursed' || curr.status === 'escrow_secured';
  const isPending = !isApproved && !isSettled && !isRejected;

  const totalTxValue = Number(curr.transactionValue || 0);
  const sellerFinancials = calculateOrderFinancials(totalTxValue);
  const effectiveApproved = Number(curr.approvedAmount || curr.requestedAmount || approvedAmount || 0);
  const marginDeposit = Math.max(0, totalTxValue - effectiveApproved);
  const isMarginSettled = Boolean(curr.marginPaid || marginPaidSuccess || isSettled);

  const handlePayMargin = async () => {
    setIsPayingMargin(true);
    setMarginError('');
    try {
      await initiateBuyerMarginDepositCheckout({
        request: curr,
        marginAmount: marginDeposit,
        buyerUser: { name: curr.applicantName },
        onSuccess: async (res) => {
          try {
            if (!res?.serverUpdated) {
              throw new Error(
                `Payment captured (${res?.razorpay_payment_id || 'Ref pending'}), but server confirmation was incomplete. Please refresh or retry reconciliation.`
              );
            }

            invalidateCache('financing:', 'orders:', 'notifications:', 'admin:');
            const targetKey = curr.id || curr.requestNumber || curr.orderNumber;
            const fresh = await getFinancingRequestForOrder(
              targetKey,
              curr.id || curr.requestNumber,
              viewerRole
            );
            const resolved = fresh || {
              ...curr,
              marginPaid: true,
              marginPaidAt: new Date().toISOString(),
              paymentId: res.razorpay_payment_id,
            };

            setActiveRequest(resolved);
            setMarginPaidSuccess(true);

            try {
              window.dispatchEvent(new CustomEvent('agrolnk_financing_updated', { detail: resolved }));
              window.dispatchEvent(new CustomEvent('agrolnk_orders_updated'));
              window.dispatchEvent(new Event('storage'));
            } catch {}
            onStatusUpdated?.(resolved);
          } catch (confirmErr) {
            console.error('Error confirming margin deposit state:', confirmErr);
            setMarginError(
              confirmErr?.message ||
                `Payment was captured (${res?.razorpay_payment_id || 'unknown'}), but updating your loan status failed. Please refresh or contact support with your Payment ID.`
            );
          } finally {
            setIsPayingMargin(false);
          }
        },
        onFailure: (err) => {
          console.warn('Payment dismissed or failed:', err);
          if (err?.message && !err.message.toLowerCase().includes('closed')) {
            setMarginError(err.message);
          }
          setIsPayingMargin(false);
        },
      });
    } catch (err) {
      console.error('Error initiating margin checkout:', err);
      setMarginError(err?.message || 'Failed to initiate margin deposit checkout.');
      setIsPayingMargin(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    setIsUpdating(true);
    try {
      const targetKey = curr.id || curr.requestNumber || curr.orderNumber;
      const updated = await updateFinancingStatus(
        targetKey,
        newStatus,
        newStatus === 'approved' ? approvedAmount : null,
        reviewNotes
      );
      if (updated) {
        setActiveRequest(updated);
        onStatusUpdated?.(updated);
      }
      onClose();
    } catch (err) {
      console.error('Status update failed:', err);
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-[#E5EDE8] overflow-hidden text-left relative">
        {/* Header */}
        <div className="px-6 py-4 bg-[#F8FAF8] border-b border-[#E5EDE8] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#0B3326] flex items-center justify-center text-[#34D399] shadow-xs">
              {isBuyerCreditForSeller ? <ShieldCheck className="w-5 h-5 text-[#34D399]" /> : <Landmark className="w-5 h-5 text-[#34D399]" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-[#0B3326]">
                  {isBuyerCreditForSeller
                    ? 'Escrow Payout Guarantee'
                    : isFarmerApplicant
                    ? `Working Capital ${curr.requestNumber || ''}`
                    : `Trade Credit ${curr.requestNumber || ''}`}
                </h3>
                {isBuyerCreditForSeller ? (
                  <Badge variant="emerald" size="sm">Escrow Protected ✓</Badge>
                ) : (
                  <FinancingStatusBadge status={curr.status} />
                )}
              </div>
              <span className="text-xs text-[#566861]">
                {curr.orderNumber ? `Order ${curr.orderNumber}` : (curr.orderId ? `Order #${curr.orderId}` : 'Escrow Collateral')}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#566861] hover:text-[#0B3326] hover:bg-[#F8FAF8] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-4">
          {marginError && (
            <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
              {marginError}
            </div>
          )}
          {/* Produce Summary */}
          <div className="p-4 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-[#14211D] text-base">{curr.commodity || 'Produce Lot'}</span>
                <Badge variant="dark" size="sm">Grade {curr.grade || 'A'}</Badge>
              </div>
              <span className="text-xs text-[#566861]">
                {Number(curr.quantity || 0).toLocaleString('en-IN')} {curr.unit || 'kg'} • {curr.variety || 'Standard'}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-[#566861] block font-medium">Total Value</span>
              <span className="text-lg font-extrabold text-[#0B3326]">
                ₹{Number(curr.transactionValue || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* 1. When REPAID & SETTLED */}
          {isSettled && (
            <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-left space-y-3">
              <div className="flex items-center gap-2.5 text-emerald-900">
                <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold shrink-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-emerald-950">Trade Credit Repaid & Settled</h4>
                  <p className="text-[11px] text-emerald-700">Principal loan advance and interest have been 100% repaid and settled.</p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white border border-emerald-100 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#566861]">Lender ({curr.financierName || 'NBFC'}) Advance (80%):</span>
                  <span className="font-bold text-[#0B3326]">₹{effectiveApproved.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#566861]">Buyer Margin Paid (20%):</span>
                  <span className="font-bold text-[#0B3326]">₹{marginDeposit.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-emerald-100">
                  <span className="font-bold text-emerald-900">Settlement Status:</span>
                  <span className="font-bold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    100% Cleared & Closed
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* 2. When REJECTED */}
          {isRejected && (
            <div className="p-5 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-2">
              <XCircle className="w-6 h-6 text-rose-600 mx-auto" />
              <h4 className="text-sm font-bold text-rose-950">Trade Credit Application Declined</h4>
              <p className="text-xs text-rose-700 max-w-sm mx-auto">
                {curr.reviewNotes || 'The credit request could not be approved at this time based on institutional underwriting guidelines.'}
              </p>
            </div>
          )}

          {/* 3. When PENDING (Under Review) */}
          {!isFinancier && isPending && (
            <div className="p-6 rounded-2xl bg-[#FEF3C7]/40 border border-[#FDE68A] text-center space-y-2">
              <Clock className="w-6 h-6 text-[#D97706] mx-auto animate-pulse" />
              <h4 className="text-sm font-bold text-[#0B3326]">
                {isBuyerCreditForSeller
                  ? 'Buyer Trade Credit Under Review'
                  : isFarmerApplicant
                  ? 'Working Capital Request Under Review'
                  : 'Credit Application Under Review'}
              </h4>
              <p className="text-xs text-[#566861] max-w-sm mx-auto">
                {isBuyerCreditForSeller
                  ? 'The buyer has requested trade credit to fund this purchase. Once approved and escrow-secured, order dispatch will be unlocked.'
                  : isFarmerApplicant
                  ? 'Institutional lenders are evaluating your working capital advance request. You will be notified as soon as terms are issued.'
                  : 'Institutional lenders are evaluating your request. You will be able to complete the 20% margin once approved.'}
              </p>
            </div>
          )}

          {/* 4. When APPROVED / DISBURSED (and not yet settled) */}
          {isBuyerCreditForSeller ? (
            /* Seller View of Buyer-Financed Order: Escrow Protection & Net Payout (No buyer loan details) */
            <div className="p-5 rounded-2xl bg-white border border-[#E5EDE8] space-y-4">
              <div className="p-4 rounded-2xl bg-[#EBF5F0] border border-[#10B981]/40 flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-[#10B981]/20 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-5 h-5 text-[#10B981]" />
                </div>
                <div className="space-y-1 text-xs text-left">
                  <h4 className="font-bold text-[#0B3326] text-sm">100% Escrow Payment Guarantee</h4>
                  <p className="text-[#566861] leading-relaxed">
                    AgrowLink holds the full order payment safely in Escrow. Your net bank payout is released directly upon delivery confirmation.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#566861] font-medium">Order Total Value:</span>
                  <span className="font-bold text-sm text-[#14211D]">₹{totalTxValue.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#566861] font-medium">AgrowLink Escrow Status:</span>
                  <span className="font-bold text-xs text-[#10B981] flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                    100% Escrow Secured ✓
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#566861] font-medium">Platform Fee (0.25%):</span>
                  <span className="font-semibold text-[#566861]">-₹{sellerFinancials.sellerFee.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex items-center justify-between pt-2.5 border-t border-[#E5EDE8]">
                  <span className="text-sm font-extrabold text-[#0B3326]">Your Net Bank Payout:</span>
                  <span className="text-base font-extrabold text-[#10B981]">
                    ₹{sellerFinancials.netSellerReceivable.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-[#566861] flex items-center gap-1.5 px-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                <span>Payout will be credited automatically to your registered bank account once the buyer verifies delivery.</span>
              </div>
            </div>
          ) : isFarmer && isFarmerApplicant ? (
            /* Producer's Own Working Capital Credit View */
            isApproved && !isSettled && (
              <div className="p-4 rounded-2xl bg-white border border-[#E5EDE8] space-y-3">
                <div className="text-xs font-bold text-[#566861] uppercase tracking-wider">
                  Working Capital Facility Summary
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8FAF8]">
                    <span className="text-[#566861] font-medium">{curr.financierName || 'NBFC Partner'} Advance:</span>
                    <span className="font-bold text-[#10B981]">
                      ₹{effectiveApproved.toLocaleString('en-IN')} ({curr.status === 'disbursed' ? 'Disbursed to Bank ✓' : 'Approved ✓'})
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8FAF8]">
                    <span className="text-[#566861] font-medium">Repayment Cycle:</span>
                    <span className="font-bold text-[#0B3326]">{curr.repaymentLabel || '30 Days Net'}</span>
                  </div>
                </div>
              </div>
            )
          ) : (
            /* Buyer / Financier View: Full Underwriting & Margin Breakdown */
            isApproved && !isSettled && (
              <div className="p-4 rounded-2xl bg-white border border-[#E5EDE8] space-y-3">
                <div className="text-xs font-bold text-[#566861] uppercase tracking-wider">
                  Payment Breakdown
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8FAF8]">
                    <span className="text-[#566861] font-medium">{curr.financierName || 'NBFC'} Loan (80%)</span>
                    <span className="font-bold text-[#10B981]">
                      ₹{effectiveApproved.toLocaleString('en-IN')} ({curr.status === 'disbursed' ? 'Disbursed to Escrow ✓' : 'Approved ✓'})
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#EBF5F0] border border-[#10B981]/30">
                    <span className="text-[#0B3326] font-bold">
                      {isFinancier ? 'Buyer Margin (20%)' : 'Your Balance Due (20%)'}
                    </span>
                    <span className="font-extrabold text-sm text-[#0B3326]">
                      ₹{marginDeposit.toLocaleString('en-IN')} {isMarginSettled ? '(Paid ✓)' : '(Due Now)'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[#566861] pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>30-day net settlement. Both funds stay in Escrow until delivery.</span>
                </div>
              </div>
            )
          )}

          {/* Buyer Action Button (Only when approved/disbursed and active) */}
          {isBuyer && isApproved && !isSettled && (
            <div>
              {!isMarginSettled ? (
                <Button
                  variant="accent"
                  size="lg"
                  disabled={isPayingMargin}
                  onClick={handlePayMargin}
                  icon={CreditCard}
                  iconPosition="left"
                  className="w-full justify-center font-bold text-sm py-3.5 shadow-md cursor-pointer text-[#0B3326] bg-[#34D399] hover:bg-[#10B981]"
                >
                  {isPayingMargin ? 'Opening Razorpay Gateway...' : `Pay ₹${marginDeposit.toLocaleString('en-IN')} Margin & Place Order`}
                </Button>
              ) : (
                <div className="p-3.5 rounded-2xl bg-[#EBF5F0] border border-[#10B981]/30 flex items-center justify-center gap-2 text-xs font-bold text-[#0B3326]">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                  <span>Paid ₹{marginDeposit.toLocaleString('en-IN')} ✓ 100% Escrow Secured & Order Placed</span>
                </div>
              )}
            </div>
          )}

          {/* Financier Underwriting Controls (Only for pending requests in Financier role) */}
          {isFinancier && isPending && (
            <div className="p-4 rounded-2xl bg-[#0B3326] text-white border border-[#14624A] space-y-3">
              <span className="text-xs font-bold text-[#34D399] uppercase tracking-wider block">
                Financier Underwriting
              </span>

              <div className="space-y-1">
                <label className="text-xs font-medium text-white/80 block">Approved Amount (₹)</label>
                <input
                  type="number"
                  value={approvedAmount}
                  onChange={(e) => setApprovedAmount(Number(e.target.value))}
                  max={totalTxValue}
                  className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-white font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#34D399]"
                />
              </div>

              <div className="pt-2 grid grid-cols-2 gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={isUpdating}
                  onClick={() => handleStatusChange('rejected')}
                  icon={XCircle}
                  className="w-full justify-center text-xs font-bold"
                >
                  Reject
                </Button>

                <Button
                  variant="accent"
                  size="sm"
                  disabled={isUpdating || !approvedAmount}
                  onClick={() => handleStatusChange('approved')}
                  icon={CheckCircle2}
                  className="w-full justify-center text-xs font-bold"
                >
                  {isUpdating ? 'Approving...' : `Approve ₹${Number(approvedAmount).toLocaleString('en-IN')}`}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
