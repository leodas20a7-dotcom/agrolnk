// @ts-nocheck
// Supabase Edge Function: Admin Direct User Creation (No Email Verification)
// Strictly verifies the caller is an authenticated Admin before using the Service Role key.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeRole(rawRole: string): string {
  const r = String(rawRole || "").toLowerCase();
  if (r.includes("processor")) return "processor";
  if (r.includes("buyer") || r.includes("trader")) return "buyer";
  if (r.includes("transport")) return "transporter";
  if (r.includes("warehouse") || r.includes("cold")) return "warehouse";
  if (r.includes("financ") || r.includes("bank") || r.includes("nbfc")) return "financier";
  return "farmer";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server configuration missing" }, 500);
    }

    // 1. Authenticate caller via JWT
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Missing authorization header" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData?.user) {
      return jsonResponse({ error: "Unauthorized session" }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 2. Verify caller is an Admin in profiles table
    const { data: callerProfile, error: callerErr } = await supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (callerErr || !callerProfile || String(callerProfile.role || "").toLowerCase() !== "admin") {
      return jsonResponse({ error: "Admin privileges required" }, 403);
    }

    // 3. Parse and validate request body
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const companyName = String(body.companyName || name || "").trim();
    const state = String(body.state || "").trim();
    const district = String(body.district || "").trim();
    const address = String(body.address || "").trim();
    const role = normalizeRole(body.role || "farmer");
    const kycStatus = body.kycStatus === "verified" ? "verified" : "pending";
    const leadId = body.leadId || null;

    if (!email || !email.includes("@")) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400);
    }
    if (password.length < 6) {
      return jsonResponse({ error: "Password must be at least 6 characters long." }, 400);
    }

    // 4. Create Auth user with email_confirm: true (no email verification needed)
    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        name: name || companyName || "AgrowLink Partner",
        role,
        phone,
        company_name: companyName,
        created_by_admin: authData.user.id,
      },
    });

    if (createErr || !created?.user) {
      const msg = createErr?.message || "Failed to create login account.";
      if (msg.toLowerCase().includes("already") || msg.toLowerCase().includes("registered")) {
        return jsonResponse({ error: "An account with this email already exists." }, 409);
      }
      return jsonResponse({ error: msg }, 400);
    }

    const newUserId = created.user.id;
    const nowIso = new Date().toISOString();

    // 5. Upsert profile row
    const { error: profErr } = await supabaseAdmin.from("profiles").upsert(
      {
        id: newUserId,
        email,
        name: name || companyName || "AgrowLink Partner",
        phone,
        role,
        company_name: companyName,
        state,
        district,
        address,
        kyc_status: kycStatus,
        updated_at: nowIso,
        meta: {
          orgName: companyName,
          createdByAdmin: authData.user.id,
          createdFromDirectoryLeadId: leadId,
          emailAutoConfirmed: true,
        },
      },
      { onConflict: "id" }
    );

    if (profErr) {
      console.warn("Profile upsert warning:", profErr);
    }

    // 6. Mark directory lead as onboarded if leadId provided
    if (leadId) {
      const { error: leadErr } = await supabaseAdmin
        .from("directory_leads")
        .update({
          onboarding_status: "onboarded",
          email,
          phone: phone || undefined,
          address: address || undefined,
          updated_at: nowIso,
        })
        .eq("id", leadId);

      if (leadErr) {
        console.warn("Directory lead update warning:", leadErr);
      }
    }

    return jsonResponse({
      success: true,
      userId: newUserId,
      email,
      role,
      kycStatus,
      message: "Account created and email auto-confirmed. User can log in immediately.",
    });
  } catch (err) {
    return jsonResponse({ error: err?.message || "Unexpected server error" }, 500);
  }
});
