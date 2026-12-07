import React from 'react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import ReceiptDownloadButton from '../ui/ReceiptDownloadButton';
import FinancingStatusBadge from './FinancingStatusBadge';
import {
  buildLoanDisbursementReceipt,
  buildLoanRepaymentReceipt,
  isLoanDisbursed,
  isLoanRepaid,
} from '../../utils/paymentReceipt';
import { ArrowRight, Landmark, FileText, User, ShieldCheck, Tag } from 'lucide-react';

export default function FinancingCard({
  request,
  viewerRole = 'farmer', // 'farmer' | 'buyer' | 'financier'
  onView,
  onWithdraw,
}) {
  const isApproved = request.status === 'approved' || request.status === 'disbursed';
  const displayAmount = isApproved && Number(request.approvedAmount) > 0 ? Number(request.approvedAmount) : Number(request.requestedAmount || 0);
  const isValidDate = request.createdAt && !isNaN(new Date(request.createdAt).getTime());

  const isBuyer = viewerRole === 'buyer';
  const isSettled = request.status === 'repaid' || request.status === 'settled' || request.status === 'closed';
  const isMarginSettled = Boolean(request.marginPaid || isSettled);
  const marginAmount = Math.max(0, Number(request.transactionValue || 0) - displayAmount);
  const needsMarginPayment = isBuyer && isApproved && !isMarginSettled && !isSettled;

  return (
    <Card hoverEffect className="p-6 bg-white border border-[#E5EDE8] shadow-xs space-y-4 text-left">
      {/* Top Header: Request ID, Date & Status */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#EBF5F0] text-[#0B3326] flex items-center justify-center">
            <Landmark className="w-4 h-4 text-[#10B981]" />
          </div>
          <div>
            <span className="text-base font-extrabold text-[#0B3326] font-heading">
              {request.requestNumber || '#FIN-PENDING'}
            </span>
            <span className="text-xs text-[#566861] ml-2">
              • {isValidDate ? new Date(request.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }) : 'Pending'}
            </span>
          </div>
        </div>

        {isSettled ? (
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Repaid & Settled ✓</span>
          </span>
        ) : isMarginSettled ? (
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300">
            Escrow Secured ✓
          </span>
        ) : (
          <FinancingStatusBadge status={request.status} applicantKycStatus={request.applicantKycStatus} />
        )}
      </div>

      {/* Linked Transaction Breakdown */}
      <div className="p-4 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-3">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#566861] block">
                Linked Transaction:
              </span>
              <Badge variant="dark" size="sm">
                {request.orderNumber || (request.orderId ? `#${request.orderId}` : 'Escrow')}
              </Badge>
            </div>
            <h4 className="text-base font-bold text-[#14211D] mt-1">
              {request.commodity || 'Produce Lot'}
            </h4>
            <span className="text-xs text-[#566861]">
              {Number(request.quantity || 0).toLocaleString('en-IN')} {request.unit || 'kg'} • Grade {request.grade || 'A'}
            </span>
          </div>

          <div className="text-right">
            <span className="text-[11px] text-[#566861] block font-medium">
              {isApproved ? 'Approved Funding' : 'Requested Funding'}
            </span>
            <span className="text-xl font-extrabold text-[#0B3326] font-heading">
              ₹{Number(displayAmount || 0).toLocaleString('en-IN')}
            </span>
            <span className="text-[10px] text-[#566861] block mt-0.5">
              Txn Value: ₹{Number(request.transactionValue || 0).toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        <div className="pt-2 border-t border-[#E5EDE8] flex flex-wrap items-center justify-between gap-2 text-xs text-[#566861]">
          <div className="flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-[#10B981]" />
            <span className="font-medium text-[#14211D]">
              {request.purposeLabel || 'Working Capital'}
            </span>
          </div>
          
          <div className="flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-[#566861]" />
            <span>
              Applicant: <strong className="text-[#14211D] capitalize">{request.applicantRole} ({request.applicantName || 'Partner'})</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex items-center justify-between pt-1 border-t border-[#E5EDE8]/80">
        <div className="flex items-center gap-1.5 text-xs text-[#10B981] font-semibold">
          <ShieldCheck className="w-4 h-4" />
          <span>{isMarginSettled ? '100% Escrow Secured (Margin Paid ✓)' : needsMarginPayment ? `Balance Margin: ₹${Number(marginAmount).toLocaleString('en-IN')}` : 'Underwritten by Collateral'}</span>
        </div>

        <div className="flex items-center gap-2">
          {(isLoanRepaid(request) || isLoanDisbursed(request)) && (
            <ReceiptDownloadButton
              size="md"
              title={isLoanRepaid(request) ? 'Download loan repayment receipt' : 'Download loan disbursement receipt'}
              buildReceipt={() =>
                isLoanRepaid(request) ? buildLoanRepaymentReceipt(request) : buildLoanDisbursementReceipt(request)
              }
            />
          )}

          {viewerRole !== 'financier' &&
            onWithdraw &&
            (request.status === 'pending' || request.status === 'under_review' || request.status === 'offer_received') && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onWithdraw(request)}
                className="text-xs font-bold py-2 px-3 border-rose-300 text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                Withdraw
              </Button>
            )}

          <Button
            variant={
              needsMarginPayment
                ? 'accent'
                : viewerRole !== 'financier' && request.status === 'offer_received'
                ? 'accent'
                : viewerRole === 'financier' && (request.status === 'pending' || request.status === 'under_review' || request.status === 'borrower_accepted')
                ? 'primary'
                : 'secondary'
            }
            size="sm"
            onClick={() => onView(request)}
            icon={ArrowRight}
            iconPosition="right"
            className="text-xs font-bold py-2 cursor-pointer"
          >
            {needsMarginPayment
              ? `Pay Margin (₹${Number(marginAmount).toLocaleString('en-IN')})`
              : viewerRole !== 'financier' && request.status === 'offer_received'
              ? 'Review & Accept Offer'
              : viewerRole === 'financier'
              ? (request.status === 'borrower_accepted'
                  ? 'Disburse to Escrow'
                  : request.status === 'offer_received'
                  ? 'Offer Sent (Awaiting)'
                  : request.status === 'approved' || request.status === 'disbursed'
                  ? 'Active Loan'
                  : 'Structure Quote')
              : 'View Details'}
          </Button>
        </div>
      </div>
    </Card>
  );
}
