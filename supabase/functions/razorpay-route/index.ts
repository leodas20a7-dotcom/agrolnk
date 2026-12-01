// @ts-nocheck
// Supabase Edge Function: Razorpay Route Marketplace Settlement Engine
// Security Hardened: Production Grade (All 14 Security Audit Issues Remediated)
// 1. RAZORPAY_KEY_SECRET & RAZORPAY_WEBHOOK_SECRET are strictly server-side.
// 2. All fee math (0.25% Buyer + 0.25% Seller = 0.50% Platform Take-Rate) is calculated server-side.
// 3. Unconditional HMAC-SHA256 signature verification prior to order funding.
// 4. Razorpay payment status strictly verified as 'captured' on gateway REST API.
// 5. Transfer release failure halts settlement and leaves order escrow held.
// 6. Webhook signature is mandatory and validated with secret.
// 7. Buyer identity is authenticated from JWT session (never trusted from request body).
// 8. Listing stock, price, and active status are verified server-side.
// 9. Payment amount is verified against database order record.
// 10. Direct testing fallback order creation is removed.
// 11. Caller authorization is checked before exposing escrow settlement information.
// 12. Plaintext OTP is not persisted to order records upon escrow release.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Ambient declaration for Deno runtime globals (used by Supabase Edge Functions)
declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

// Razorpay API Base
const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

// Helper: Constant-time string comparison (prevents timing side-channels)
function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(String(a ?? ""));
  const bufB = enc.encode(String(b ?? ""));
  const len = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < len; i++) {
    diff |= (bufA[i] ?? 0) ^ (bufB[i] ?? 0);
  }
  return diff === 0;
}

// Helper: HMAC SHA-256 Signature Verification
async function verifyHmacSha256(secret: string, payload: string, expectedSignature: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBytes = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(payload));
  const signatureHex = Array.from(new Uint8Array(signatureBytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return constantTimeEqual(signatureHex, String(expectedSignature || "").trim());
}

// Helper: Base64 Basic Auth Header for Razorpay
function getRazorpayAuthHeader(keyId: string, keySecret: string): string {
  const credentials = `${keyId}:${keySecret}`;
  return `Basic ${btoa(credentials)}`;
}

// Helper: Compute Authoritative Order Total (Crop + Buyer Fee + Freight + Freight Fee) in Paise
async function computeAuthoritativeOrderTotal(supabase: any, order: any) {
  let { data: linkedDelivery } = await supabase
    .from("deliveries")
    .select("id, freight_amount, freight_escrow_status, status")
    .eq("order_id", order.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!linkedDelivery && order.order_number) {
    const delByNum = await supabase
      .from("deliveries")
      .select("id, freight_amount, freight_escrow_status, status")
      .eq("order_number", order.order_number)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    linkedDelivery = delByNum.data;
  }

  const freightAmt = Number(linkedDelivery?.freight_amount || order.freight_amount || 0);
  const cropAmt = Number(order.total_amount || 0);
  const buyerCropFee = Number(order.buyer_fee_amount ?? Math.round(cropAmt * 0.0025 * 100) / 100);
  const freightFee = Number(order.freight_fee_amount ?? Math.round(freightAmt * 0.0025 * 100) / 100);

  const computedPaise =
    freightAmt > 0
      ? Math.round((cropAmt + buyerCropFee + freightAmt + freightFee) * 100)
      : Math.round((cropAmt + buyerCropFee) * 100);
  const storedGrandTotalPaise = Math.round((Number(order.grand_total_amount) || 0) * 100);
  const authoritativeTotalPaise = Math.max(computedPaise, storedGrandTotalPaise);

  return { linkedDelivery, freightAmt, authoritativeTotalPaise };
}

// Helper: Persist verified escrow funding on public.orders AND unlock linked public.deliveries
async function fundOrderAndUnlockDelivery(
  supabase: any,
  {
    order,
    linkedDelivery,
    freightAmt,
    paymentMode,
    paymentMethod,
    paymentId,
    bankUtr,
    razorpaySignature,
    transferId,
  }: {
    order: any;
    linkedDelivery: any;
    freightAmt: number;
    paymentMode: string;
    paymentMethod?: string;
    paymentId?: string | null;
    bankUtr?: string | null;
    razorpaySignature?: string | null;
    transferId?: string | null;
  }
) {
  if (
    ["released", "refunded", "cancelled"].includes(order.escrow_status || "") ||
    ["completed", "cancelled"].includes(order.status || "")
  ) {
    return { skipped: true, reason: `Order is already in terminal state (${order.escrow_status || order.status}).` };
  }

  const nowIso = new Date().toISOString();
  const orderPatch: Record<string, any> = {
    escrow_status: "funded",
    settlement_status: "captured_on_hold",
    status: "order_placed",
    escrow_deposited_at: order.escrow_deposited_at || nowIso,
    updated_at: nowIso,
  };
  if (paymentMode) orderPatch.payment_mode = paymentMode;
  if (paymentMethod) orderPatch.payment_method = paymentMethod;
  if (paymentId) {
    orderPatch.razorpay_payment_id = paymentId;
    orderPatch.payment_id = paymentId;
  }
  if (bankUtr) orderPatch.bank_utr = bankUtr;
  if (razorpaySignature) orderPatch.razorpay_signature = razorpaySignature;
  if (transferId) orderPatch.razorpay_transfer_id = transferId;

  const { error: orderUpdateErr } = await supabase
    .from("orders")
    .update(orderPatch)
    .eq("id", order.id);

  if (orderUpdateErr) {
    throw new Error(`Failed to persist verified order escrow status: ${orderUpdateErr.message}`);
  }

  if (freightAmt > 0) {
    const { error: lockErr } = await supabase.rpc("lock_buyer_order_and_freight_escrow_atomic", {
      p_order_id: order.id,
      p_payment_mode: paymentMode,
      p_payment_id: paymentId || bankUtr || order.payment_id || null,
      p_bank_utr: bankUtr || paymentId || order.bank_utr || null,
      p_auto_verified: true,
    });
    if (lockErr) {
      throw new Error(`Failed to lock combined freight escrow atomically: ${lockErr.message}`);
    }
  } else if (
    linkedDelivery?.id &&
    !["escrow_locked", "locked", "released"].includes(linkedDelivery.freight_escrow_status || "")
  ) {
    const { error: delUpdateErr } = await supabase
      .from("deliveries")
      .update({
        status: "assigned",
        freight_escrow_status: "escrow_locked",
        freight_payment_mode: paymentMode,
        freight_bank_utr: bankUtr || paymentId || null,
        freight_deposited_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", linkedDelivery.id);

    if (delUpdateErr) {
      throw new Error(`Failed to unlock linked delivery status: ${delUpdateErr.message}`);
    }
  }

  return { skipped: false };
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

    const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID") || "";
    const razorpayKeySecret = Deno.env.get("RAZORPAY_KEY_SECRET") || "";

    const rawBody = await req.text();
    let body: any = {};
    try {
      body = JSON.parse(rawBody);
    } catch {
      body = {};
    }
    const action = body.action || (body.event ? "webhook" : (req.headers.get("X-Razorpay-Signature") ? "webhook" : null));

    // Enforce secret presence for all merchant actions
    if (action && action !== "webhook" && (!razorpayKeyId || !razorpayKeySecret)) {
      throw new Error("Razorpay API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured in Supabase Edge Function secrets.");
    }

    // =========================================================================
    // CALLER AUTHENTICATION & AUTHORIZATION
    // =========================================================================
    let callerUser: any = null;
    let callerRole = "buyer";

    if (action && action !== "webhook") {
      const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
      if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
        const token = authHeader.slice(7).trim();
        const { data: userData, error: userErr } = await supabase.auth.getUser(token);
        if (!userErr && userData?.user) {
          callerUser = userData.user;
          const { data: prof } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", callerUser.id)
            .maybeSingle();
          callerRole = prof?.role || "buyer";
        }
      }

      // Reject unauthenticated requests for sensitive gateway and escrow actions
      if (!callerUser) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Unauthorized: A valid Supabase user authentication session is required to invoke payment operations.",
          }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // =========================================================================
    // ACTION 1: CREATE RAZORPAY ORDER (Authoritative Stock, Pricing & Identity)
    // =========================================================================
    if (action === "create_order") {
      const { listingId, quantity, existingOrderId, loanId, inspectionId, inspection_id, payment_context } = body;

      // Issue 6: Enforce authenticated buyer identity from caller session (Never trust body.buyerId)
      const buyerId = callerUser.id;
      const { data: buyerProfile } = await supabase
        .from("profiles")
        .select("name, full_name, role")
        .eq("id", buyerId)
        .maybeSingle();
      const buyerName = buyerProfile?.name || buyerProfile?.full_name || callerUser.user_metadata?.full_name || "Verified Wholesale Buyer";

      // Authoritative Server-Side Quality Lab Inspection Fee Order Creation
      if (payment_context === "inspection_fee" || inspectionId || inspection_id) {
        const targetInspectionId = inspectionId || inspection_id;
        if (!targetInspectionId) {
          throw new Error("A valid inspectionId is required to initiate lab inspection fee payment.");
        }

        let { data: inspection, error: inspErr } = await supabase
          .from("inspections")
          .select("*")
          .eq("id", targetInspectionId)
          .maybeSingle();

        if (!inspErr && !inspection) {
          const byReportNum = await supabase
            .from("inspections")
            .select("*")
            .eq("report_number", targetInspectionId)
            .maybeSingle();
          inspection = byReportNum.data;
          inspErr = byReportNum.error;
        }

        if (inspErr || !inspection) {
          throw new Error("Inspection record not found for fee payment.");
        }

        if (callerRole !== "admin" && inspection.buyer_id && inspection.buyer_id !== callerUser.id) {
          return new Response(
            JSON.stringify({ success: false, error: "Forbidden: You can only pay lab inspection fees for your own inspection requests." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (inspection.fee_status === "paid") {
          throw new Error("This inspection lab fee has already been paid.");
        }
        if (["cancelled", "resolved"].includes(inspection.status || "")) {
          throw new Error(`Cannot pay inspection fee when status is ${inspection.status}.`);
        }

        const feeRupees = Number(inspection.inspection_fee) > 0 ? Number(inspection.inspection_fee) : 500;
        const feePaise = Math.round(feeRupees * 100);

        const rzpRes = await fetch(`${RAZORPAY_API_BASE}/orders`, {
          method: "POST",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: feePaise,
            currency: "INR",
            receipt: `insp_${inspection.report_number || inspection.id}_${Date.now()}`.slice(0, 40),
            notes: {
              platform: "AgrowLink",
              payment_context: "inspection_fee",
              inspection_id: inspection.id,
              report_number: inspection.report_number || "",
              order_id: inspection.order_id || "",
              order_number: inspection.order_number || "",
              buyer_id: callerUser.id,
            },
          }),
        });

        const rzpOrder = await rzpRes.json();
        if (!rzpRes.ok) {
          throw new Error(rzpOrder.error?.description || "Failed to create Razorpay Order for inspection fee.");
        }

        return new Response(
          JSON.stringify({
            success: true,
            keyId: razorpayKeyId,
            orderId: rzpOrder.id,
            inspectionId: inspection.id,
            amount: feePaise,
            currency: "INR",
            feeRupees,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Authoritative Server-Side Loan Repayment Order Creation (e-NWR & Trade Credit Settlement)
      if (payment_context === "loan_repayment" || loanId) {
        if (!loanId) {
          throw new Error("A valid loanId is required to initiate institutional loan repayment.");
        }

        let { data: loan, error: loanErr } = await supabase
          .from("financing_requests")
          .select("*")
          .eq("id", loanId)
          .maybeSingle();

        if (!loanErr && !loan) {
          const byReqNum = await supabase
            .from("financing_requests")
            .select("*")
            .eq("request_number", loanId)
            .maybeSingle();
          loan = byReqNum.data;
          loanErr = byReqNum.error;
        }

        if (loanErr || !loan) {
          throw new Error("Loan record not found for repayment.");
        }

        if (callerRole !== "admin" && loan.applicant_id && loan.applicant_id !== callerUser.id) {
          return new Response(
            JSON.stringify({ success: false, error: "Forbidden: You can only repay your own loan." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (["repaid", "settled"].includes(loan.status || "")) {
          throw new Error("This loan has already been repaid and settled.");
        }
        if (["rejected", "cancelled"].includes(loan.status || "")) {
          throw new Error(`Cannot repay loan in ${loan.status} status.`);
        }
        if (!["approved", "disbursed", "escrow_secured", "active"].includes(loan.status || "")) {
          throw new Error(`Loan is not in an active repayable state (status: ${loan.status}).`);
        }
        if (loan.status === "approved" && !loan.disbursed_at && !loan.escrow_funded) {
          throw new Error("Loan has not been disbursed yet and cannot be repaid.");
        }

        const principal = Number(loan.approved_amount || loan.offered_amount || loan.requested_amount || 0);
        if (!Number.isFinite(principal) || principal <= 0) {
          throw new Error("Invalid loan principal amount.");
        }

        const tenureDays = Number(loan.tenor_days) || (loan.repayment_option === "60_day_extended" ? 60 : 30);
        const monthlyRate = loan.interest_rate ? Number(loan.interest_rate) / 100 : 0.012;
        const interest = Math.round(principal * monthlyRate * (tenureDays / 30));
        const totalDueRupees = principal + interest;
        const totalDuePaise = Math.round(totalDueRupees * 100);

        const rzpRes = await fetch(`${RAZORPAY_API_BASE}/orders`, {
          method: "POST",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: totalDuePaise,
            currency: "INR",
            receipt: `repay_${loan.request_number || loan.id}_${Date.now()}`.slice(0, 40),
            notes: {
              platform: "AgrowLink",
              payment_context: "loan_repayment",
              loan_id: loan.id,
              request_number: loan.request_number || "",
              receipt_id: loan.receipt_id || "",
              receipt_number: loan.receipt_number || "",
              borrower_id: callerUser.id,
            },
          }),
        });

        const rzpOrder = await rzpRes.json();
        if (!rzpRes.ok) {
          throw new Error(rzpOrder.error?.description || "Failed to create Razorpay Order for loan repayment.");
        }

        return new Response(
          JSON.stringify({
            success: true,
            keyId: razorpayKeyId,
            orderId: rzpOrder.id,
            loanId: loan.id,
            amount: totalDuePaise,
            currency: "INR",
            financials: {
              principal,
              interest,
              totalDue: totalDueRupees,
            },
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Server-Authoritative Auxiliary Escrow / Rent / Freight / Margin Order Creation
      if (
        payment_context === "warehouse_rent" ||
        payment_context === "transport_escrow" ||
        payment_context === "institution_disbursement" ||
        payment_context === "margin_deposit"
      ) {
        let orderAmountPaise = 0;
        let resolvedRefId = "";
        let extendedDaysNote = "";

        if (payment_context === "transport_escrow") {
          const targetDeliveryId = String(body.deliveryId || body.delivery_id || body.refId || "").trim();
          if (!targetDeliveryId) {
            throw new Error("A valid deliveryId is required for transport_escrow payment.");
          }

          let { data: dlv, error: dlvErr } = await supabase
            .from("deliveries")
            .select("id, delivery_number, buyer_id, farmer_id, freight_payer_id, freight_base_amount, freight_amount, freight_escrow_status, status")
            .eq("id", targetDeliveryId)
            .maybeSingle();

          if (!dlvErr && !dlv) {
            const byNum = await supabase
              .from("deliveries")
              .select("id, delivery_number, buyer_id, farmer_id, freight_payer_id, freight_base_amount, freight_amount, freight_escrow_status, status")
              .eq("delivery_number", targetDeliveryId)
              .maybeSingle();
            dlv = byNum.data;
            dlvErr = byNum.error;
          }

          if (dlvErr || !dlv) {
            throw new Error("Delivery record not found for freight escrow payment.");
          }

          if (
            callerRole !== "admin" &&
            dlv.buyer_id !== callerUser.id &&
            dlv.farmer_id !== callerUser.id &&
            dlv.freight_payer_id !== callerUser.id
          ) {
            return new Response(
              JSON.stringify({ success: false, error: "Forbidden: You are not authorized to fund freight escrow for this delivery." }),
              { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (["escrow_locked", "released"].includes(dlv.freight_escrow_status || "")) {
            throw new Error("Freight escrow for this delivery is already funded.");
          }

          const baseFare = Number(dlv.freight_base_amount || dlv.freight_amount || 0);
          if (!Number.isFinite(baseFare) || baseFare <= 0) {
            throw new Error("Invalid or unquoted freight amount on delivery record.");
          }

          const consignorFee = Math.round(baseFare * 0.0025 * 100) / 100;
          const totalFreightDeposit = Math.round((baseFare + consignorFee) * 100) / 100;
          orderAmountPaise = Math.round(totalFreightDeposit * 100);
          resolvedRefId = dlv.id;
        } else if (payment_context === "warehouse_rent") {
          const targetReceiptId = String(body.receiptId || body.receipt_id || body.refId || "").trim();
          if (!targetReceiptId) {
            throw new Error("A valid receiptId is required for warehouse_rent payment.");
          }

          let { data: wh, error: whErr } = await supabase
            .from("warehouse_receipts")
            .select("id, receipt_number, farmer_id, storage_fee_monthly, total_quantity, assayed_quality")
            .eq("id", targetReceiptId)
            .maybeSingle();

          if (!whErr && !wh) {
            const byNum = await supabase
              .from("warehouse_receipts")
              .select("id, receipt_number, farmer_id, storage_fee_monthly, total_quantity, assayed_quality")
              .eq("receipt_number", targetReceiptId)
              .maybeSingle();
            wh = byNum.data;
            whErr = byNum.error;
          }

          if (whErr || !wh) {
            throw new Error("Warehouse receipt record not found for storage rent payment.");
          }

          if (callerRole !== "admin" && wh.farmer_id && wh.farmer_id !== callerUser.id) {
            return new Response(
              JSON.stringify({ success: false, error: "Forbidden: You can only pay rent for your own storage lot." }),
              { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          const rawDays = body.extendedDays ?? wh.assayed_quality?.storageDays ?? 30;
          const days = Math.round(Number(rawDays));
          if (!Number.isFinite(days) || days < 1 || days > 3650) {
            throw new Error("Invalid storage extension days for warehouse_rent.");
          }

          const fallbackMonthly = Number(wh.total_quantity || 0) > 0
            ? Math.round((Number(wh.total_quantity) / 1000) * 350)
            : 700;
          const monthlyRate = Number(wh.storage_fee_monthly || wh.assayed_quality?.quotedMonthlyRent || fallbackMonthly);
          if (!Number.isFinite(monthlyRate) || monthlyRate <= 0) {
            throw new Error("Invalid monthly storage fee on warehouse receipt.");
          }

          const baseRent = Math.round((monthlyRate / 30) * days);
          const depositorFee = Math.round(baseRent * 0.0025 * 100) / 100;
          const totalDepositorPayable = Math.round((baseRent + depositorFee) * 100) / 100;
          orderAmountPaise = Math.round(totalDepositorPayable * 100);
          resolvedRefId = wh.id;
          extendedDaysNote = String(days);
        } else if (payment_context === "institution_disbursement" || payment_context === "margin_deposit") {
          const targetLoanId = String(body.loanId || body.loan_id || body.refId || "").trim();
          if (!targetLoanId) {
            throw new Error(`A valid loanId is required for ${payment_context} payment.`);
          }

          let { data: loan, error: loanErr } = await supabase
            .from("financing_requests")
            .select("id, request_number, applicant_id, financier_id, transaction_value, approved_amount, offered_amount, requested_amount, margin_paid, status")
            .eq("id", targetLoanId)
            .maybeSingle();

          if (!loanErr && !loan) {
            const byNum = await supabase
              .from("financing_requests")
              .select("id, request_number, applicant_id, financier_id, transaction_value, approved_amount, offered_amount, requested_amount, margin_paid, status")
              .eq("request_number", targetLoanId)
              .maybeSingle();
            loan = byNum.data;
            loanErr = byNum.error;
          }

          if (loanErr || !loan) {
            throw new Error(`Financing request not found for ${payment_context}.`);
          }

          const sanctionedAmount = Number(loan.approved_amount || loan.offered_amount || loan.requested_amount || 0);
          if (!Number.isFinite(sanctionedAmount) || sanctionedAmount <= 0) {
            throw new Error("Invalid loan sanctioned amount.");
          }

          if (payment_context === "institution_disbursement") {
            const isAssignedFinancier = loan.financier_id
              ? loan.financier_id === callerUser.id
              : callerRole === "financier";
            if (callerRole !== "admin" && !isAssignedFinancier) {
              return new Response(
                JSON.stringify({ success: false, error: "Forbidden: Only the assigned financial institution can disburse this loan." }),
                { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
            if (["disbursed", "repaid", "settled", "rejected", "cancelled"].includes(loan.status || "")) {
              throw new Error(`Cannot disburse loan in ${loan.status} status.`);
            }
            orderAmountPaise = Math.round(sanctionedAmount * 100);
          } else {
            if (callerRole !== "admin" && loan.applicant_id && loan.applicant_id !== callerUser.id) {
              return new Response(
                JSON.stringify({ success: false, error: "Forbidden: You can only pay the margin deposit for your own financing request." }),
                { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
            if (loan.margin_paid === true) {
              throw new Error("Margin deposit for this financing request has already been paid.");
            }
            const txValue = Number(loan.transaction_value || 0);
            const marginRupees = Math.max(0, Math.round((txValue - sanctionedAmount) * 100) / 100);
            if (!Number.isFinite(marginRupees) || marginRupees <= 0) {
              throw new Error("Invalid buyer margin deposit amount on financing request.");
            }
            orderAmountPaise = Math.round(marginRupees * 100);
          }
          resolvedRefId = loan.id;
        }

        if (!Number.isFinite(orderAmountPaise) || orderAmountPaise <= 0) {
          throw new Error(`Invalid server-computed payment amount for ${payment_context}.`);
        }

        const rzpRes = await fetch(`${RAZORPAY_API_BASE}/orders`, {
          method: "POST",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: orderAmountPaise,
            currency: "INR",
            receipt: `agro_${payment_context.slice(0, 6)}_${Date.now()}`.slice(0, 40),
            notes: {
              platform: "AgrowLink",
              payment_context,
              ref_id: resolvedRefId,
              payer_id: callerUser.id,
              ...(extendedDaysNote ? { extended_days: extendedDaysNote } : {}),
            },
          }),
        });

        const rzpOrder = await rzpRes.json();
        if (!rzpRes.ok) {
          throw new Error(rzpOrder.error?.description || `Failed to create Razorpay Order for ${payment_context}.`);
        }

        return new Response(
          JSON.stringify({
            success: true,
            keyId: razorpayKeyId,
            orderId: rzpOrder.id,
            amount: orderAmountPaise,
            currency: "INR",
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Combined Crop + Freight Checkout for an existing reserved/quoted order
      if (existingOrderId) {
        let { data: existingOrder, error: existingErr } = await supabase
          .from("orders")
          .select("*")
          .eq("id", existingOrderId)
          .maybeSingle();

        if (!existingErr && !existingOrder) {
          const byNumber = await supabase
            .from("orders")
            .select("*")
            .eq("order_number", existingOrderId)
            .maybeSingle();
          existingOrder = byNumber.data;
          existingErr = byNumber.error;
        }

        if (existingErr || !existingOrder) {
          throw new Error("Order record not found for combined escrow checkout.");
        }

        if (callerRole !== "admin" && existingOrder.buyer_id && existingOrder.buyer_id !== buyerId) {
          return new Response(
            JSON.stringify({ success: false, error: "Forbidden: You can only pay for your own orders." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (["funded", "held", "escrow_secured", "released"].includes(existingOrder.escrow_status || "")) {
          throw new Error("Escrow for this order is already funded.");
        }
        if (["cancelled", "completed"].includes(existingOrder.status || "")) {
          throw new Error(`Order is ${existingOrder.status} and cannot accept payment.`);
        }

        let { data: linkedDelivery } = await supabase
          .from("deliveries")
          .select("*")
          .eq("order_id", existingOrder.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!linkedDelivery && existingOrder.order_number) {
          const delByNum = await supabase
            .from("deliveries")
            .select("*")
            .eq("order_number", existingOrder.order_number)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          linkedDelivery = delByNum.data;
        }

        const cropAmount = Number(existingOrder.total_amount || 0);
        if (!Number.isFinite(cropAmount) || cropAmount <= 0) {
          throw new Error("Invalid order crop amount.");
        }

        const freightAmount = Number(linkedDelivery?.freight_amount || existingOrder.freight_amount || 0);
        if (existingOrder.status === "awaiting_freight_quote" && !(freightAmount > 0)) {
          throw new Error("Cannot start combined escrow checkout before a transporter freight quote (> ₹0) is recorded.");
        }

        const cropValuePaise = Math.round(cropAmount * 100);
        const buyerCropFeePaise = Math.round(cropValuePaise * 0.0025);
        const sellerCropFeePaise = Math.round(cropValuePaise * 0.0025);
        const freightPaise = Math.round(freightAmount * 100);
        const freightFeePaise = Math.round(freightPaise * 0.0025);
        const totalBuyerPayablePaise = cropValuePaise + buyerCropFeePaise + freightPaise + freightFeePaise;

        const rzpRes = await fetch(`${RAZORPAY_API_BASE}/orders`, {
          method: "POST",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            amount: totalBuyerPayablePaise,
            currency: "INR",
            receipt: `rcpt_${existingOrder.order_number || existingOrder.id}_${Date.now()}`.slice(0, 40),
            notes: {
              platform: "AgrowLink",
              existing_order_id: existingOrder.id,
              order_number: existingOrder.order_number,
              crop_value_inr: cropAmount.toFixed(2),
              freight_inr: freightAmount.toFixed(2),
              total_payable_inr: (totalBuyerPayablePaise / 100).toFixed(2),
            },
          }),
        });

        const rzpOrder = await rzpRes.json();
        if (!rzpRes.ok) {
          throw new Error(rzpOrder.error?.description || "Failed to create Razorpay Order for combined escrow.");
        }

        await supabase
          .from("orders")
          .update({
            razorpay_order_id: rzpOrder.id,
            buyer_fee_amount: buyerCropFeePaise / 100,
            seller_fee_amount: sellerCropFeePaise / 100,
            platform_commission_amount: (buyerCropFeePaise + sellerCropFeePaise) / 100,
            net_seller_amount: (cropValuePaise - sellerCropFeePaise) / 100,
            freight_amount: freightAmount,
            freight_fee_amount: freightFeePaise / 100,
            grand_total_amount: totalBuyerPayablePaise / 100,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existingOrder.id);

        return new Response(
          JSON.stringify({
            success: true,
            keyId: razorpayKeyId,
            orderId: rzpOrder.id,
            existingOrderId: existingOrder.id,
            amount: totalBuyerPayablePaise,
            currency: "INR",
            financials: {
              tradeValue: cropAmount,
              freightAmount,
              buyerFee: (buyerCropFeePaise + freightFeePaise) / 100,
              totalPayable: totalBuyerPayablePaise / 100,
            },
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Issue 9: Reject new order creation without a valid listingId (Remove fallback testing ₹4200 orders)
      if (!listingId) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "A valid listingId is required for order creation. Fallback testing orders are disabled.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Issue 7: Validate listing existence, active status, unit price and stock availability
      const { data: listing, error: listingErr } = await supabase
        .from("listings")
        .select("*")
        .eq("id", listingId)
        .single();

      if (listingErr || !listing) {
        throw new Error("Invalid or nonexistent commodity listing.");
      }

      if (listing.status && listing.status !== "active") {
        throw new Error(`Listing is no longer active for procurement (status: ${listing.status}).`);
      }

      const qty = Number(quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error("Order quantity must be a positive number.");
      }

      const availableQty = Number(listing.quantity);
      if (Number.isFinite(availableQty) && availableQty > 0 && qty > availableQty) {
        throw new Error(`Requested quantity (${qty} ${listing.unit || "kg"}) exceeds available listing stock (${availableQty} ${listing.unit || "kg"}).`);
      }

      const price = Number(listing.price);
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error("Invalid commodity listing unit price.");
      }

      const tradeValueRupees = qty * price;
      const tradeValueInPaise = Math.round(tradeValueRupees * 100);
      const commodity = `${listing.commodity} (${listing.variety || "Grade A"})`;
      const farmerId = listing.farmer_id || "";
      const farmerName = listing.farmer_name || "Verified Producer";

      // Compute 0.25% Buyer Fee & 0.25% Seller Fee in Paise (Authoritative Server-Side Math)
      const buyerFeePaise = Math.round(tradeValueInPaise * 0.0025);
      const sellerFeePaise = Math.round(tradeValueInPaise * 0.0025);
      const totalPlatformFeePaise = buyerFeePaise + sellerFeePaise;
      const totalBuyerPayablePaise = tradeValueInPaise + buyerFeePaise;
      const netFarmerPayoutPaise = tradeValueInPaise - sellerFeePaise;

      const orderReceipt = `rcpt_agro_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

      // Call Razorpay API to create order
      const rzpRes = await fetch(`${RAZORPAY_API_BASE}/orders`, {
        method: "POST",
        headers: {
          Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: totalBuyerPayablePaise,
          currency: "INR",
          receipt: orderReceipt,
          notes: {
            platform: "AgrowLink",
            listing_id: listingId,
            commodity,
            trade_value_inr: (tradeValueInPaise / 100).toFixed(2),
            buyer_fee_inr: (buyerFeePaise / 100).toFixed(2),
            seller_fee_inr: (sellerFeePaise / 100).toFixed(2),
            platform_commission_inr: (totalPlatformFeePaise / 100).toFixed(2),
            net_farmer_payout_inr: (netFarmerPayoutPaise / 100).toFixed(2),
          },
        }),
      });

      const rzpOrder = await rzpRes.json();
      if (!rzpRes.ok) {
        throw new Error(rzpOrder.error?.description || "Failed to create Razorpay Order on payment gateway.");
      }

      // Save authoritative pre-order record in Supabase
      const orderNumber = `#AGM-${Math.floor(1000 + Math.random() * 9000)}`;
      const { error: insertOrderErr } = await supabase.from("orders").insert([
        {
          id: `ord_${Date.now()}`,
          order_number: orderNumber,
          listing_id: listingId,
          buyer_id: buyerId,
          buyer_name: buyerName,
          farmer_id: farmerId || null,
          farmer_name: farmerName,
          commodity,
          quantity: qty,
          unit: listing.unit || "kg",
          price_per_unit: price,
          total_amount: tradeValueInPaise / 100,
          buyer_fee_amount: buyerFeePaise / 100,
          seller_fee_amount: sellerFeePaise / 100,
          platform_commission_amount: totalPlatformFeePaise / 100,
          net_seller_amount: netFarmerPayoutPaise / 100,
          razorpay_order_id: rzpOrder.id,
          escrow_status: "pending",
          settlement_status: "pending_deposit",
          status: "order_placed",
        },
      ]);

      if (insertOrderErr) {
        console.error("Order insertion error:", insertOrderErr);
        throw new Error(`Failed to record order in database: ${insertOrderErr.message}`);
      }

      return new Response(
        JSON.stringify({
          success: true,
          keyId: razorpayKeyId,
          orderId: rzpOrder.id,
          amount: totalBuyerPayablePaise,
          currency: "INR",
          financials: {
            tradeValue: tradeValueInPaise / 100,
            buyerFee: buyerFeePaise / 100,
            totalPayable: totalBuyerPayablePaise / 100,
            sellerFee: sellerFeePaise / 100,
            netFarmerPayout: netFarmerPayoutPaise / 100,
            platformTakeRate: totalPlatformFeePaise / 100,
          },
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // ACTION 2: VERIFY PAYMENT SIGNATURE, CAPTURE, AMOUNT & CREATE TRANSFER
    // =========================================================================
    if (action === "verify_payment") {
      const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        payment_context,
      } = body;

      // Issue 1: Compulsory verification fields (Order ID, Payment ID, Signature are mandatory)
      if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Payment verification parameters missing: razorpay_order_id, razorpay_payment_id, and razorpay_signature are all mandatory.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Issue 1: Unconditional HMAC SHA-256 Signature Verification
      const expectedPayload = `${razorpay_order_id}|${razorpay_payment_id}`;
      const isValid = await verifyHmacSha256(razorpayKeySecret, expectedPayload, razorpay_signature);

      if (!isValid) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Invalid payment signature verification. Potential tampering detected.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Issue 2: Query Razorpay API for Live Capture (No mock_ bypass permitted)
      let payData: any = null;
      try {
        const payRes = await fetch(`${RAZORPAY_API_BASE}/payments/${razorpay_payment_id}`, {
          method: "GET",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
        });

        if (!payRes.ok) {
          const errData = await payRes.json().catch(() => ({}));
          return new Response(
            JSON.stringify({
              success: false,
              error: `Razorpay payment inquiry failed: ${errData.error?.description || payRes.statusText}`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        payData = await payRes.json();
      } catch (apiErr: any) {
        console.error("Payment API verification error:", apiErr);
        return new Response(
          JSON.stringify({ success: false, error: `Payment gateway verification failed: ${apiErr.message}` }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Issue 3: Payment Capture Verification (Strictly captured only) & Order/Payment Binding
      if (payData.status !== "captured") {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Payment is not in captured status on gateway (status: ${payData.status}). Only captured payments can fund escrow.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (payData.id && payData.id !== razorpay_payment_id) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Payment ID mismatch between gateway record and verification request.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (payData.order_id && payData.order_id !== razorpay_order_id) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Payment does not belong to the specified Razorpay order.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Currency & Order ID Validation
      if (payData.currency !== "INR") {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Currency mismatch: expected INR, received ${payData.currency}`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (payData.order_id && payData.order_id !== razorpay_order_id) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Order ID mismatch: gateway payment is linked to ${payData.order_id}, but verification received ${razorpay_order_id}.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Issue 8: Validate Payment Amount Against Authoritative Database Order
      let transferId = null;
      let loanUpdated = false;
      let verifiedLoanId = null;
      let marginUpdated = false;
      let inspectionUpdated = false;
      let verifiedInspectionId = null;
      if (
        !payment_context ||
        payment_context === "order_checkout" ||
        payment_context === "order" ||
        payment_context === "combined_escrow"
      ) {
        const { data: order, error: orderLookupErr } = await supabase
          .from("orders")
          .select("*")
          .eq("razorpay_order_id", razorpay_order_id)
          .maybeSingle();

        if (orderLookupErr || !order) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Associated order record not found in database for razorpay_order_id.",
            }),
            { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Authorize caller to verify this order
        const isCallerAdmin = callerRole === "admin";
        if (!isCallerAdmin && order.buyer_id && order.buyer_id !== callerUser.id) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Forbidden: You are not authorized to verify payment for an order belonging to another user.",
            }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { linkedDelivery, freightAmt, authoritativeTotalPaise } = await computeAuthoritativeOrderTotal(supabase, order);

        if (Math.abs(Number(payData.amount) - authoritativeTotalPaise) > 2) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Payment amount mismatch: expected authoritative order amount of ${authoritativeTotalPaise} paise (₹${(authoritativeTotalPaise / 100).toFixed(2)}), but gateway captured ${payData.amount} paise (₹${(payData.amount / 100).toFixed(2)}).`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // If producer has a linked Razorpay Route account, initialize transfer on_hold
        if (order.farmer_id) {
          const { data: farmerProfile } = await supabase
            .from("profiles")
            .select("route_account_id")
            .eq("id", order.farmer_id)
            .maybeSingle();

          if (farmerProfile?.route_account_id) {
            const netFarmerPaise = Math.round((Number(order.net_seller_amount) || 0) * 100);
            try {
              const transferRes = await fetch(`${RAZORPAY_API_BASE}/orders/${razorpay_order_id}/transfers`, {
                method: "POST",
                headers: {
                  Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  transfers: [
                    {
                      account: farmerProfile.route_account_id,
                      amount: netFarmerPaise,
                      currency: "INR",
                      on_hold: 1, // Locks funds in deferred marketplace settlement until delivery OTP
                      notes: {
                        order_number: order.order_number,
                        type: "milestone_deferred_settlement",
                      },
                    },
                  ],
                }),
              });
              const transferData = await transferRes.json();
              if (transferData?.items?.[0]?.id) {
                transferId = transferData.items[0].id;
              }
            } catch (tErr) {
              console.warn("Route transfer deferral notice:", tErr);
            }
          }
        }

        // Persist verified order funding and atomically unlock linked freight delivery
        await fundOrderAndUnlockDelivery(supabase, {
          order,
          linkedDelivery,
          freightAmt,
          paymentMode: "direct_razorpay",
          paymentMethod: "razorpay_route",
          paymentId: razorpay_payment_id,
          bankUtr: razorpay_payment_id,
          razorpaySignature: razorpay_signature,
          transferId,
        });
      } else if (payment_context === "loan_repayment") {
        // Authoritative Server-Side Loan Repayment & Collateral Lien Release
        const orderRes = await fetch(`${RAZORPAY_API_BASE}/orders/${razorpay_order_id}`, {
          method: "GET",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
        });

        if (!orderRes.ok) {
          const orderErrData = await orderRes.json().catch(() => ({}));
          return new Response(
            JSON.stringify({
              success: false,
              error: `Failed to verify Razorpay loan repayment order: ${orderErrData.error?.description || orderRes.statusText}`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const rzpOrderData = await orderRes.json();
        const orderLoanId = rzpOrderData?.notes?.loan_id || null;
        const orderContext = rzpOrderData?.notes?.payment_context || null;
        const requestedLoanId = body.loan_id || body.loanId || null;

        if (orderContext !== "loan_repayment" || !orderLoanId) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Razorpay order is not bound to an AgrowLink loan repayment.",
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (requestedLoanId && requestedLoanId !== orderLoanId && requestedLoanId !== rzpOrderData?.notes?.request_number) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Loan ID mismatch between verification request and payment order.",
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { data: loan, error: loanLookupErr } = await supabase
          .from("financing_requests")
          .select("*")
          .eq("id", orderLoanId)
          .maybeSingle();

        if (loanLookupErr || !loan) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Associated financing loan record not found for repayment verification.",
            }),
            { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (callerRole !== "admin" && loan.applicant_id && loan.applicant_id !== callerUser.id) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Forbidden: You are not authorized to verify repayment for another user's loan.",
            }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const principal = Number(loan.approved_amount || loan.offered_amount || loan.requested_amount || 0);
        const tenureDays = Number(loan.tenor_days) || (loan.repayment_option === "60_day_extended" ? 60 : 30);
        const monthlyRate = loan.interest_rate ? Number(loan.interest_rate) / 100 : 0.012;
        const interest = Math.round(principal * monthlyRate * (tenureDays / 30));
        const authoritativeDuePaise = Math.round((principal + interest) * 100);

        if (Number(payData.amount) < authoritativeDuePaise - 200) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Repayment amount insufficient: expected at least ${authoritativeDuePaise} paise (₹${(authoritativeDuePaise / 100).toFixed(2)}), but gateway captured ${payData.amount} paise.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const paidRupees = Math.round(Number(payData.amount)) / 100;

        // Prevent transaction ID replay across other financing requests
        const { data: replayLoan } = await supabase
          .from("financing_requests")
          .select("id")
          .eq("repayment_transaction_id", razorpay_payment_id)
          .neq("id", loan.id)
          .limit(1)
          .maybeSingle();

        if (replayLoan) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Duplicate payment reference: this Razorpay payment has already been applied to another loan.",
            }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (["repaid", "settled", "closed"].includes(loan.status || "")) {
          if (loan.repayment_transaction_id && loan.repayment_transaction_id !== razorpay_payment_id) {
            return new Response(
              JSON.stringify({
                success: false,
                error: "This loan has already been repaid with another transaction.",
              }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
          // Idempotent re-verification of the same repayment transaction
        } else {
          if (!["approved", "disbursed", "escrow_secured", "active"].includes(loan.status || "")) {
            return new Response(
              JSON.stringify({
                success: false,
                error: `Loan is not in an active repayable state (status: ${loan.status}).`,
              }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (loan.status === "approved" && !loan.disbursed_at && !loan.escrow_funded) {
            return new Response(
              JSON.stringify({
                success: false,
                error: "Loan has not been disbursed yet and cannot be repaid.",
              }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          const { error: repayRpcErr } = await supabase.rpc("repay_loan_atomic", {
            p_request_id: loan.id,
            p_amount: paidRupees,
            p_principal: principal,
            p_interest: interest,
            p_txn_id: razorpay_payment_id,
            p_method: "razorpay",
            p_notes: `Verified Razorpay loan settlement (Payment ID: ${razorpay_payment_id}, Order ID: ${razorpay_order_id}).`,
          });

          if (repayRpcErr) {
            throw new Error(`Failed to persist verified loan repayment settlement: ${repayRpcErr.message}`);
          }
        }

        // Explicitly invoke collateral release (idempotent with trg_sync_financing_receipt_lien)
        if (loan.receipt_id || loan.receipt_number) {
          const { error: releaseErr } = await supabase.rpc("release_warehouse_receipt_lien_atomic", {
            p_loan_id: loan.id,
            p_receipt_id: loan.receipt_id || loan.receipt_number,
          });
          if (releaseErr) {
            throw new Error(`Failed to release pledged warehouse receipt lien: ${releaseErr.message}`);
          }
        }

        loanUpdated = true;
        verifiedLoanId = loan.id;
      } else if (payment_context === "inspection_fee") {
        // Authoritative Server-Side Lab Inspection Fee Verification & Fee Status Update
        const orderRes = await fetch(`${RAZORPAY_API_BASE}/orders/${razorpay_order_id}`, {
          method: "GET",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
        });

        if (!orderRes.ok) {
          const orderErrData = await orderRes.json().catch(() => ({}));
          return new Response(
            JSON.stringify({
              success: false,
              error: `Failed to verify Razorpay inspection fee order: ${orderErrData.error?.description || orderRes.statusText}`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const rzpOrderData = await orderRes.json();
        const orderInspectionId = rzpOrderData?.notes?.inspection_id || null;
        const orderContext = rzpOrderData?.notes?.payment_context || null;
        const requestedInspectionId = body.inspection_id || body.inspectionId || null;

        if (orderContext !== "inspection_fee" || !orderInspectionId) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Razorpay order is not bound to an AgrowLink inspection fee payment.",
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (
          requestedInspectionId &&
          requestedInspectionId !== orderInspectionId &&
          requestedInspectionId !== rzpOrderData?.notes?.report_number
        ) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Inspection ID mismatch between verification request and payment order.",
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { data: inspection, error: inspLookupErr } = await supabase
          .from("inspections")
          .select("*")
          .eq("id", orderInspectionId)
          .maybeSingle();

        if (inspLookupErr || !inspection) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Associated inspection record not found for fee verification.",
            }),
            { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (callerRole !== "admin" && inspection.buyer_id && inspection.buyer_id !== callerUser.id) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Forbidden: You are not authorized to verify inspection fee payment for another buyer.",
            }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const feeRupees = Number(inspection.inspection_fee) > 0 ? Number(inspection.inspection_fee) : 500;
        const authoritativeFeePaise = Math.round(feeRupees * 100);

        if (Math.abs(Number(payData.amount) - authoritativeFeePaise) > 2) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Inspection fee amount mismatch: expected ${authoritativeFeePaise} paise (₹${feeRupees.toFixed(2)}), but gateway captured ${payData.amount} paise.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const nowIso = new Date().toISOString();
        if (inspection.fee_status !== "paid") {
          const { error: inspUpdateErr } = await supabase
            .from("inspections")
            .update({
              fee_status: "paid",
              fee_paid_at: nowIso,
              fee_payment_id: razorpay_payment_id,
              fee_payment_method: "Razorpay Gateway",
              updated_at: nowIso,
            })
            .eq("id", inspection.id);

          if (inspUpdateErr) {
            throw new Error(`Failed to persist verified inspection fee status: ${inspUpdateErr.message}`);
          }
        }

        inspectionUpdated = true;
        verifiedInspectionId = inspection.id;
      } else if (
        payment_context === "warehouse_rent" ||
        payment_context === "transport_escrow" ||
        payment_context === "institution_disbursement" ||
        payment_context === "margin_deposit"
      ) {
        const orderRes = await fetch(`${RAZORPAY_API_BASE}/orders/${razorpay_order_id}`, {
          method: "GET",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
        });

        if (!orderRes.ok) {
          const orderErrData = await orderRes.json().catch(() => ({}));
          return new Response(
            JSON.stringify({
              success: false,
              error: `Failed to verify Razorpay ${payment_context} order: ${orderErrData.error?.description || orderRes.statusText}`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const rzpOrderData = await orderRes.json();
        const orderContext = rzpOrderData?.notes?.payment_context || null;
        const orderRefId = String(rzpOrderData?.notes?.ref_id || "").trim();

        if (orderContext !== payment_context || !orderRefId) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Razorpay order is not bound to an AgrowLink ${payment_context} payment.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (payment_context === "transport_escrow") {
          const requestedDeliveryId = String(body.delivery_id || body.deliveryId || "").trim();
          let { data: dlv, error: dlvErr } = await supabase
            .from("deliveries")
            .select("*")
            .eq("id", orderRefId)
            .maybeSingle();

          if (!dlvErr && !dlv) {
            const byNum = await supabase
              .from("deliveries")
              .select("*")
              .eq("delivery_number", orderRefId)
              .maybeSingle();
            dlv = byNum.data;
            dlvErr = byNum.error;
          }

          if (dlvErr || !dlv) {
            return new Response(
              JSON.stringify({ success: false, error: "Associated delivery record not found for freight escrow verification." }),
              { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (requestedDeliveryId && requestedDeliveryId !== dlv.id && requestedDeliveryId !== dlv.delivery_number) {
            return new Response(
              JSON.stringify({ success: false, error: "Delivery ID mismatch between verification request and payment order." }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (callerRole !== "admin" && dlv.buyer_id !== callerUser.id && dlv.farmer_id !== callerUser.id && dlv.freight_payer_id !== callerUser.id) {
            return new Response(
              JSON.stringify({ success: false, error: "Forbidden: You are not authorized to fund freight escrow for this delivery." }),
              { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          const baseFare = Number(dlv.freight_base_amount || dlv.freight_amount || 0);
          if (!Number.isFinite(baseFare) || baseFare <= 0) {
            return new Response(
              JSON.stringify({ success: false, error: "Invalid freight amount on delivery record." }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          const consignorFee = Math.round(baseFare * 0.0025 * 100) / 100;
          const totalFreightDeposit = Math.round((baseFare + consignorFee) * 100) / 100;
          const authoritativePaise = Math.round(totalFreightDeposit * 100);

          if (Math.abs(Number(payData.amount) - authoritativePaise) > 2) {
            return new Response(
              JSON.stringify({
                success: false,
                error: `Payment amount mismatch for transport_escrow: expected ${authoritativePaise} paise, captured ${payData.amount} paise.`,
              }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          // Idempotency & Replay Prevention: check if this payment ID was already used
          const { data: existingUtrDelivery } = await supabase
            .from("deliveries")
            .select("id")
            .eq("freight_bank_utr", razorpay_payment_id)
            .neq("id", dlv.id)
            .limit(1)
            .maybeSingle();

          if (existingUtrDelivery) {
            return new Response(
              JSON.stringify({ success: false, error: "Duplicate payment reference: this Razorpay payment has already been applied to another delivery." }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (dlv.freight_escrow_status === "escrow_locked" && dlv.freight_bank_utr === razorpay_payment_id) {
            // Already verified idempotently — skip duplicate DB update
          } else if (["escrow_locked", "released"].includes(dlv.freight_escrow_status || "")) {
            return new Response(
              JSON.stringify({ success: false, error: "Freight escrow for this delivery has already been funded with another payment." }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          } else {
            const paidRupees = Math.round(Number(payData.amount)) / 100;
            const transporterFee = Math.round(baseFare * 0.0025 * 100) / 100;
            const netTransporterPayout = Math.round((baseFare - transporterFee) * 100) / 100;
            const nowIso = new Date().toISOString();

            const { error: dlvUpdateErr } = await supabase
              .from("deliveries")
              .update({
                freight_escrow_status: "escrow_locked",
                freight_payer_id: callerUser.id,
                freight_payer_role: callerRole || "buyer",
                freight_base_amount: baseFare,
                consignor_freight_fee: consignorFee,
                total_freight_payable: paidRupees,
                transporter_commission_fee: transporterFee,
                transporter_net_payout: netTransporterPayout,
                freight_payment_mode: "direct_razorpay",
                freight_bank_utr: razorpay_payment_id,
                freight_deposited_at: nowIso,
                status: "assigned",
                updated_at: nowIso,
              })
              .eq("id", dlv.id)
              .neq("freight_escrow_status", "escrow_locked");

            if (dlvUpdateErr) {
              throw new Error(`Failed to persist verified freight escrow lock: ${dlvUpdateErr.message}`);
            }
          }
        } else if (payment_context === "warehouse_rent") {
          const requestedReceiptId = String(body.receipt_id || body.receiptId || "").trim();
          let { data: wh, error: whErr } = await supabase
            .from("warehouse_receipts")
            .select("id, receipt_number, farmer_id, storage_fee_monthly, total_quantity, assayed_quality, rent_payment_history")
            .eq("id", orderRefId)
            .maybeSingle();

          if (!whErr && !wh) {
            const byNum = await supabase
              .from("warehouse_receipts")
              .select("id, receipt_number, farmer_id, storage_fee_monthly, total_quantity, assayed_quality, rent_payment_history")
              .eq("receipt_number", orderRefId)
              .maybeSingle();
            wh = byNum.data;
            whErr = byNum.error;
          }

          if (whErr || !wh) {
            return new Response(
              JSON.stringify({ success: false, error: "Associated warehouse receipt not found for rent verification." }),
              { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (requestedReceiptId && requestedReceiptId !== wh.id && requestedReceiptId !== wh.receipt_number) {
            return new Response(
              JSON.stringify({ success: false, error: "Receipt ID mismatch between verification request and payment order." }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (callerRole !== "admin" && wh.farmer_id && wh.farmer_id !== callerUser.id) {
            return new Response(
              JSON.stringify({ success: false, error: "Forbidden: You are not authorized to verify rent payment for this storage lot." }),
              { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          const days = Math.round(Number(rzpOrderData?.notes?.extended_days || body.extendedDays || wh.assayed_quality?.storageDays || 30));
          const fallbackMonthly = Number(wh.total_quantity || 0) > 0
            ? Math.round((Number(wh.total_quantity) / 1000) * 350)
            : 700;
          const monthlyRate = Number(wh.storage_fee_monthly || wh.assayed_quality?.quotedMonthlyRent || fallbackMonthly);
          const baseRent = Math.round((monthlyRate / 30) * days);
          const depositorFee = Math.round(baseRent * 0.0025 * 100) / 100;
          const totalDepositorPayable = Math.round((baseRent + depositorFee) * 100) / 100;
          const authoritativePaise = Math.round(totalDepositorPayable * 100);

          if (!Number.isFinite(authoritativePaise) || authoritativePaise <= 0 || Math.abs(Number(payData.amount) - authoritativePaise) > 2) {
            return new Response(
              JSON.stringify({
                success: false,
                error: `Payment amount mismatch for warehouse_rent: expected ${authoritativePaise} paise, captured ${payData.amount} paise.`,
              }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          // Idempotent check: if already recorded in rent_payment_history, return verified cleanly without error
          const history = Array.isArray(wh.rent_payment_history) ? wh.rent_payment_history : [];
          const alreadyRecordedHere = history.some((entry: any) => entry?.transactionRef === razorpay_payment_id);
          if (!alreadyRecordedHere) {
            // Ensure this payment_id was not used on another receipt
            const { data: otherReceipts } = await supabase
              .from("warehouse_receipts")
              .select("id, rent_payment_history")
              .neq("id", wh.id)
              .limit(100);
            const usedElsewhere = Array.isArray(otherReceipts) && otherReceipts.some((r: any) =>
              Array.isArray(r.rent_payment_history) && r.rent_payment_history.some((e: any) => e?.transactionRef === razorpay_payment_id)
            );
            if (usedElsewhere) {
              return new Response(
                JSON.stringify({ success: false, error: "Duplicate payment reference: this Razorpay payment has already been applied to another warehouse receipt." }),
                { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
          }
        } else if (payment_context === "institution_disbursement" || payment_context === "margin_deposit") {
          const requestedLoanId = String(body.loan_id || body.loanId || "").trim();
          let { data: loan, error: loanErr } = await supabase
            .from("financing_requests")
            .select("*")
            .eq("id", orderRefId)
            .maybeSingle();

          if (!loanErr && !loan) {
            const byNum = await supabase
              .from("financing_requests")
              .select("*")
              .eq("request_number", orderRefId)
              .maybeSingle();
            loan = byNum.data;
            loanErr = byNum.error;
          }

          if (loanErr || !loan) {
            return new Response(
              JSON.stringify({ success: false, error: `Associated financing record not found for ${payment_context} verification.` }),
              { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (requestedLoanId && requestedLoanId !== loan.id && requestedLoanId !== loan.request_number) {
            return new Response(
              JSON.stringify({ success: false, error: "Loan ID mismatch between verification request and payment order." }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          const sanctionedAmount = Number(loan.approved_amount || loan.offered_amount || loan.requested_amount || 0);
          let authoritativePaise = 0;

          if (payment_context === "institution_disbursement") {
            const isAssignedFinancier = loan.financier_id
              ? loan.financier_id === callerUser.id
              : callerRole === "financier";
            if (callerRole !== "admin" && !isAssignedFinancier) {
              return new Response(
                JSON.stringify({ success: false, error: "Forbidden: Only the assigned financial institution can verify loan disbursement." }),
                { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
            authoritativePaise = Math.round(sanctionedAmount * 100);
          } else {
            if (callerRole !== "admin" && loan.applicant_id && loan.applicant_id !== callerUser.id) {
              return new Response(
                JSON.stringify({ success: false, error: "Forbidden: You are not authorized to verify margin deposit for another user's loan." }),
                { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }
            const txValue = Number(loan.transaction_value || 0);
            const marginRupees = Math.max(0, Math.round((txValue - sanctionedAmount) * 100) / 100);
            authoritativePaise = Math.round(marginRupees * 100);
          }

          if (!Number.isFinite(authoritativePaise) || authoritativePaise <= 0 || Math.abs(Number(payData.amount) - authoritativePaise) > 2) {
            return new Response(
              JSON.stringify({
                success: false,
                error: `Payment amount mismatch for ${payment_context}: expected ${authoritativePaise} paise, captured ${payData.amount} paise.`,
              }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          // Replay prevention across other financing requests
          const { data: existingLoanPay } = await supabase
            .from("financing_requests")
            .select("id")
            .eq("payment_id", razorpay_payment_id)
            .neq("id", loan.id)
            .limit(1)
            .maybeSingle();

          if (existingLoanPay) {
            return new Response(
              JSON.stringify({ success: false, error: "Duplicate payment reference: this Razorpay payment has already been applied to another loan." }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (
            payment_context === "institution_disbursement" &&
            ["disbursed", "repaid", "settled"].includes(loan.status || "") &&
            loan.payment_id &&
            loan.payment_id !== razorpay_payment_id
          ) {
            return new Response(
              JSON.stringify({ success: false, error: "This loan has already been disbursed with another payment." }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (
            payment_context === "margin_deposit" &&
            loan.margin_paid === true &&
            loan.payment_id &&
            loan.payment_id !== razorpay_payment_id
          ) {
            return new Response(
              JSON.stringify({ success: false, error: "Margin deposit for this loan has already been paid with another payment." }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }

          if (payment_context === "margin_deposit") {
            const paidRupees = Math.round(Number(payData.amount)) / 100;
            const { error: marginRpcErr } = await supabase.rpc("record_buyer_margin_deposit_atomic", {
              p_loan_id: loan.id,
              p_payment_id: razorpay_payment_id,
              p_paid_amount: paidRupees,
              p_notes: `Buyer 20% margin deposit verified (Payment ID: ${razorpay_payment_id}, Order ID: ${razorpay_order_id}).`,
            });

            if (marginRpcErr) {
              throw new Error(`Failed to persist verified margin deposit: ${marginRpcErr.message}`);
            }

            marginUpdated = true;
            verifiedLoanId = loan.id;
          }
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          verified: true,
          transferId,
          loanUpdated,
          marginUpdated,
          loanId: verifiedLoanId,
          inspectionUpdated,
          inspectionId: verifiedInspectionId,
          amount: payData.amount,
          currency: payData.currency,
          status: loanUpdated ? "repaid" : inspectionUpdated ? "fee_paid" : "captured_on_hold",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // ACTION 3: RELEASE ROUTE TRANSFER HOLD (Server-Side delivery_pins Vault & Safe Filters)
    // =========================================================================
    if (action === "release_hold") {
      const { orderNumber, otpCode } = body;

      const cleanOrderRef = String(orderNumber || "").trim();
      if (!cleanOrderRef || cleanOrderRef.length > 100 || !/^[A-Za-z0-9_#-]+$/.test(cleanOrderRef)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Invalid order reference format.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const cleanOtp = String(otpCode || "").trim();
      const isAdmin = callerRole === "admin";
      if (!isAdmin && (!cleanOtp || cleanOtp.length < 4)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Invalid delivery confirmation OTP code format.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Safe parameterized .eq() lookups (no PostgREST .or() string interpolation)
      let { data: order, error: orderErr } = await supabase
        .from("orders")
        .select("*")
        .eq("order_number", cleanOrderRef)
        .maybeSingle();

      if (!orderErr && !order) {
        const byId = await supabase
          .from("orders")
          .select("*")
          .eq("id", cleanOrderRef)
          .maybeSingle();
        order = byId.data;
        orderErr = byId.error;
      }

      if (orderErr || !order) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Order not found for settlement release.",
          }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Look up linked delivery safely via parameterized .eq()
      let { data: delivery, error: dlvErr } = await supabase
        .from("deliveries")
        .select("id, order_id, order_number, status, transporter_id, buyer_id, farmer_id")
        .eq("order_id", order.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!dlvErr && !delivery && order.order_number) {
        const dlvByNum = await supabase
          .from("deliveries")
          .select("id, order_id, order_number, status, transporter_id, buyer_id, farmer_id")
          .eq("order_number", order.order_number)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        delivery = dlvByNum.data;
        dlvErr = dlvByNum.error;
      }

      const isAssignedBuyer = Boolean(order.buyer_id && order.buyer_id === callerUser?.id);
      const isAssignedTransporter = Boolean(delivery?.transporter_id && delivery.transporter_id === callerUser?.id);

      if (!isAdmin && !isAssignedBuyer && !isAssignedTransporter) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Forbidden: You are not authorized to release escrow funds or view settlement details for this order.",
          }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Idempotent return if escrow is already released
      if (order.escrow_status === "released") {
        return new Response(
          JSON.stringify({
            success: true,
            settled: true,
            orderNumber: order.order_number,
            payoutReleased: order.net_seller_amount,
            message: "Escrow was already released previously.",
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (order.escrow_status !== "funded" && order.escrow_status !== "held") {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Cannot release escrow in current state: ${order.escrow_status}. Order funds must be locked in escrow first.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Enforce Delivery OTP verification against private public.delivery_pins vault for non-admin callers
      if (!isAdmin) {
        if (!delivery?.id) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Associated delivery record not found for OTP verification.",
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { data: pinRecord, error: pinErr } = await supabase
          .from("delivery_pins")
          .select("delivery_id, delivery_otp, failed_attempts, locked_until")
          .eq("delivery_id", delivery.id)
          .maybeSingle();

        if (pinErr || !pinRecord || !pinRecord.delivery_otp) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Delivery security PIN record is not initialized for this consignment.",
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const nowMs = Date.now();
        if (pinRecord.locked_until && new Date(pinRecord.locked_until).getTime() > nowMs) {
          return new Response(
            JSON.stringify({
              success: false,
              error: "Security Lockout: Too many invalid Delivery OTP attempts. Please try again after 15 minutes.",
            }),
            { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const expectedOtp = String(pinRecord.delivery_otp).trim();
        if (!constantTimeEqual(expectedOtp, cleanOtp)) {
          const nextAttempts = Number(pinRecord.failed_attempts || 0) + 1;
          const lockedUntilIso = nextAttempts >= 5 ? new Date(nowMs + 15 * 60 * 1000).toISOString() : null;
          const { error: attemptUpdateErr } = await supabase
            .from("delivery_pins")
            .update({
              failed_attempts: nextAttempts,
              locked_until: lockedUntilIso,
              updated_at: new Date(nowMs).toISOString(),
            })
            .eq("delivery_id", delivery.id);

          if (attemptUpdateErr) {
            throw new Error(`Failed to record failed OTP attempt: ${attemptUpdateErr.message}`);
          }

          const remaining = Math.max(0, 5 - nextAttempts);
          return new Response(
            JSON.stringify({
              success: false,
              error: remaining <= 0
                ? "Security Lockout: 5 invalid Delivery OTP attempts. Locked for 15 minutes."
                : `Security Violation: Delivery OTP verification failed. ${remaining} attempt(s) remaining.`,
            }),
            { status: remaining <= 0 ? 429 : 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Reset failed attempts on verified PIN match
        if (Number(pinRecord.failed_attempts || 0) > 0 || pinRecord.locked_until) {
          const { error: resetPinErr } = await supabase
            .from("delivery_pins")
            .update({
              failed_attempts: 0,
              locked_until: null,
              updated_at: new Date(nowMs).toISOString(),
            })
            .eq("delivery_id", delivery.id);

          if (resetPinErr) {
            throw new Error(`Failed to reset delivery PIN lockout state: ${resetPinErr.message}`);
          }
        }
      }

      // Release Razorpay Route hold idempotently (check existing transfer state first to prevent duplicate release calls)
      if (order.razorpay_transfer_id) {
        let alreadyReleasedOnGateway = false;
        const inspectRes = await fetch(`${RAZORPAY_API_BASE}/transfers/${order.razorpay_transfer_id}`, {
          method: "GET",
          headers: {
            Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
            "Content-Type": "application/json",
          },
        });
        if (inspectRes.ok) {
          const transferData = await inspectRes.json().catch(() => null);
          if (transferData && (transferData.on_hold === false || transferData.on_hold === 0)) {
            alreadyReleasedOnGateway = true;
          }
        }

        if (!alreadyReleasedOnGateway) {
          const releaseRes = await fetch(`${RAZORPAY_API_BASE}/transfers/${order.razorpay_transfer_id}`, {
            method: "PATCH",
            headers: {
              Authorization: getRazorpayAuthHeader(razorpayKeyId, razorpayKeySecret),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              on_hold: 0, // Unlocks and settles funds to Farmer's linked account
            }),
          });

          if (!releaseRes.ok) {
            const errData = await releaseRes.json().catch(() => ({}));
            const errMsg = errData.error?.description || releaseRes.statusText || "Gateway transfer release failed";
            throw new Error(`Razorpay transfer release failed: ${errMsg}. Order remains held in escrow.`);
          }
        }
      }

      // Persist order release state with optimistic escrow_status guard and explicit error check
      const nowIso = new Date().toISOString();
      const { error: orderUpdateErr } = await supabase
        .from("orders")
        .update({
          escrow_status: "released",
          settlement_status: "released_to_seller",
          status: "completed",
          updated_at: nowIso,
        })
        .eq("id", order.id)
        .in("escrow_status", ["funded", "held"]);

      if (orderUpdateErr) {
        throw new Error(
          `Escrow transfer was released, but updating order ${order.order_number || order.id} failed: ${orderUpdateErr.message}. Retry release_hold safely to reconcile.`
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          settled: true,
          orderNumber: order.order_number,
          payoutReleased: order.net_seller_amount,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // =========================================================================
    // ACTION 4: AUTHORITATIVE WEBHOOK LISTENER (Mandatory Secret & Signature)
    // =========================================================================
    if (action === "webhook") {
      const webhookSignature = req.headers.get("X-Razorpay-Signature") || "";
      const webhookSecret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET") || "";

      // Issue 5: Webhook signature verification is mandatory
      if (!webhookSecret) {
        return new Response(
          JSON.stringify({ error: "RAZORPAY_WEBHOOK_SECRET is not configured on server" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!webhookSignature) {
        return new Response(
          JSON.stringify({ error: "Missing mandatory X-Razorpay-Signature header" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const isWebhookValid = await verifyHmacSha256(webhookSecret, rawBody, webhookSignature);
      if (!isWebhookValid) {
        return new Response(
          JSON.stringify({ error: "Invalid webhook signature" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const event = body.event;
      if (event === "payment.captured" || event === "order.paid") {
        const paymentEntity = body.payload?.payment?.entity;
        const orderEntity = body.payload?.order?.entity;
        const rzpOrderId = paymentEntity?.order_id || orderEntity?.id;
        const eventNotes = orderEntity?.notes || paymentEntity?.notes || {};

        // Non-marketplace contexts (loan_repayment, inspection_fee) are handled by their dedicated flows
        if (["loan_repayment", "inspection_fee"].includes(eventNotes?.payment_context || "")) {
          return new Response(JSON.stringify({ received: true, ignored: true, reason: "non_order_context" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        if (paymentEntity?.status && event === "payment.captured" && paymentEntity.status !== "captured") {
          return new Response(
            JSON.stringify({
              received: true,
              verified: false,
              funded: false,
              error: `Payment status is ${paymentEntity.status}; only captured payments can fund escrow.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const currency = paymentEntity?.currency || orderEntity?.currency || "INR";
        if (currency !== "INR") {
          return new Response(
            JSON.stringify({
              received: true,
              verified: false,
              funded: false,
              error: `Currency mismatch: expected INR, received ${currency}.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (rzpOrderId) {
          let { data: order } = await supabase
            .from("orders")
            .select("*")
            .eq("razorpay_order_id", rzpOrderId)
            .maybeSingle();

          if (!order && (eventNotes.existing_order_id || eventNotes.order_id || eventNotes.orderId)) {
            const noteOrderId = eventNotes.existing_order_id || eventNotes.order_id || eventNotes.orderId;
            const byId = await supabase.from("orders").select("*").eq("id", noteOrderId).maybeSingle();
            if (byId.data && (!byId.data.razorpay_order_id || byId.data.razorpay_order_id === rzpOrderId)) {
              order = byId.data;
            }
          }

          if (order) {
            const { linkedDelivery, freightAmt, authoritativeTotalPaise } = await computeAuthoritativeOrderTotal(supabase, order);
            const paidPaise = Number(paymentEntity?.amount ?? orderEntity?.amount_paid ?? orderEntity?.amount ?? 0);

            if (
              !Number.isFinite(authoritativeTotalPaise) ||
              authoritativeTotalPaise <= 0 ||
              !Number.isFinite(paidPaise) ||
              paidPaise + 2 < authoritativeTotalPaise
            ) {
              return new Response(
                JSON.stringify({
                  received: true,
                  verified: false,
                  funded: false,
                  error: `Webhook payment amount insufficient: expected at least ${authoritativeTotalPaise} paise (₹${(authoritativeTotalPaise / 100).toFixed(2)}), received ${paidPaise} paise (₹${(paidPaise / 100).toFixed(2)}).`,
                }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
              );
            }

            const bankUtr =
              paymentEntity?.acquirer_data?.bank_transaction_id ||
              paymentEntity?.acquirer_data?.rrn ||
              paymentEntity?.id ||
              null;

            await fundOrderAndUnlockDelivery(supabase, {
              order,
              linkedDelivery,
              freightAmt,
              paymentMode: "direct_razorpay",
              paymentMethod: "razorpay_route",
              paymentId: paymentEntity?.id || null,
              bankUtr,
            });
          }
        }
      } else if (event === "virtual_account.credited") {
        // Smart Collect VAN Bank Transfer Credit (NEFT / RTGS / IMPS)
        const vaEntity = body.payload?.virtual_account?.entity;
        const paymentEntity = body.payload?.payment?.entity;
        const bankTransferEntity = body.payload?.bank_transfer?.entity;
        const vaNotes = vaEntity?.notes || paymentEntity?.notes || bankTransferEntity?.notes || {};
        const targetOrderId = vaNotes.orderId || vaNotes.order_id;
        const targetOrderNumber = vaNotes.orderNumber || vaNotes.order_number;
        const targetVanNumber =
          vaEntity?.receivers?.[0]?.account_number ||
          vaEntity?.account_number ||
          bankTransferEntity?.virtual_account?.receivers?.[0]?.account_number ||
          null;

        const currency = paymentEntity?.currency || bankTransferEntity?.currency || "INR";
        if (currency !== "INR") {
          return new Response(
            JSON.stringify({
              received: true,
              verified: false,
              funded: false,
              error: `VAN currency mismatch: expected INR, received ${currency}.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (paymentEntity?.status && !["captured", "authorized"].includes(paymentEntity.status)) {
          return new Response(
            JSON.stringify({
              received: true,
              verified: false,
              funded: false,
              error: `VAN payment is not settled (status: ${paymentEntity.status}).`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        let order: any = null;
        if (targetOrderId) {
          const { data } = await supabase.from("orders").select("*").eq("id", targetOrderId).maybeSingle();
          order = data;
        }
        if (!order && targetOrderNumber) {
          const { data } = await supabase.from("orders").select("*").eq("order_number", targetOrderNumber).maybeSingle();
          order = data;
        }
        if (!order && targetVanNumber) {
          const { data } = await supabase.from("orders").select("*").eq("virtual_account_number", targetVanNumber).maybeSingle();
          order = data;
        }

        if (!order) {
          return new Response(
            JSON.stringify({
              received: true,
              verified: false,
              funded: false,
              error: "Associated order record not found for VAN credit webhook.",
            }),
            { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { linkedDelivery, freightAmt, authoritativeTotalPaise } = await computeAuthoritativeOrderTotal(supabase, order);
        const paidPaise = Number(paymentEntity?.amount ?? bankTransferEntity?.amount ?? vaEntity?.amount_paid ?? 0);

        if (
          !Number.isFinite(authoritativeTotalPaise) ||
          authoritativeTotalPaise <= 0 ||
          !Number.isFinite(paidPaise) ||
          paidPaise + 2 < authoritativeTotalPaise
        ) {
          return new Response(
            JSON.stringify({
              received: true,
              verified: false,
              funded: false,
              error: `VAN credit amount insufficient: expected at least ${authoritativeTotalPaise} paise (₹${(authoritativeTotalPaise / 100).toFixed(2)}), but received ${paidPaise} paise (₹${(paidPaise / 100).toFixed(2)}). Order and delivery remain pending.`,
            }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Extract authentic bank UTR from acquirer data
        const bankUtr =
          paymentEntity?.acquirer_data?.bank_transaction_id ||
          paymentEntity?.acquirer_data?.rrn ||
          paymentEntity?.acquirer_data?.bank_reference ||
          bankTransferEntity?.utr ||
          paymentEntity?.id ||
          `UTR_${Date.now()}`;

        await fundOrderAndUnlockDelivery(supabase, {
          order,
          linkedDelivery,
          freightAmt,
          paymentMode: "escrow_van",
          paymentMethod: "escrow_van",
          paymentId: paymentEntity?.id || bankUtr,
          bankUtr,
        });
      } else if (event === "transfer.processed") {
        const transferEntity = body.payload?.transfer?.entity;
        const transferId = transferEntity?.id;
        if (transferId) {
          await supabase
            .from("orders")
            .update({
              settlement_status: "released_to_seller",
              updated_at: new Date().toISOString(),
            })
            .eq("razorpay_transfer_id", transferId);
        }
      }

      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
