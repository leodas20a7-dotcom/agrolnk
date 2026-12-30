// @ts-nocheck
// Supabase Edge Function: Admin Direct User Creation, Password Reset & Credential Lookup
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

async function findUserByEmail(supabaseAdmin: any, email: string) {
  // Fast lookup via profiles table first
  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("id, email, role, kyc_status")
    .ilike("email", email)
    .maybeSingle();

  if (prof?.id) {
    return { id: prof.id, email: prof.email || email, role: prof.role || "farmer", kycStatus: prof.kyc_status || "pending" };
  }

  // Fallback: scan Supabase Auth users pages (up to 10 pages x 1000)
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) break;
    const match = data.users.find((u: any) => String(u.email || "").toLowerCase() === email);
    if (match) {
      return {
        id: match.id,
        email: match.email || email,
        role: normalizeRole(match.user_metadata?.role || "farmer"),
        kycStatus: "pending",
      };
    }
    if (data.users.length < 1000) break;
  }

  return null;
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

    // 3. Parse request body & route by action
    const body = await req.json();
    const action = String(body.action || "create").toLowerCase();
    const email = String(body.email || "").trim().toLowerCase();
    const leadId = body.leadId ? String(body.leadId) : null;
    const nowIso = new Date().toISOString();

    // ------------------------------------------------------------------------
    // ACTION: GET SAVED TEMPORARY CREDENTIALS (Admin only)
    // ------------------------------------------------------------------------
    if (action === "get_credentials") {
      let query = supabaseAdmin
        .from("admin_issued_credentials")
        .select("lead_id, user_id, email, temp_password, role, kyc_status, created_at, updated_at");

      if (leadId) {
        query = query.eq("lead_id", leadId);
      } else if (email) {
        query = query.ilike("email", email);
      } else {
        return jsonResponse({ found: false, accountExists: false });
      }

      const { data: saved, error: savedErr } = await query.maybeSingle();
      if (savedErr) {
        console.warn("Credential lookup warning:", savedErr);
      }

      let accountExists = Boolean(saved?.user_id);
      let existingRole = saved?.role || null;
      let existingKyc = saved?.kyc_status || null;
      let existingEmail = saved?.email || email || "";

      if (!accountExists && email) {
        const foundUser = await findUserByEmail(supabaseAdmin, email);
        if (foundUser) {
          accountExists = true;
          existingEmail = foundUser.email;
          existingRole = existingRole || foundUser.role;
          existingKyc = existingKyc || foundUser.kycStatus;
        }
      }

      return jsonResponse({
        found: Boolean(saved?.temp_password),
        accountExists,
        email: existingEmail,
        password: saved?.temp_password || null,
        role: existingRole,
        kycStatus: existingKyc,
        updatedAt: saved?.updated_at || saved?.created_at || null,
      });
    }

    // ------------------------------------------------------------------------
    // ACTION: RESET PASSWORD FOR EXISTING ACCOUNT (Admin only)
    // ------------------------------------------------------------------------
    if (action === "reset_password") {
      const password = String(body.password || "");
      if (!email || !email.includes("@")) {
        return jsonResponse({ error: "Please provide a valid email address." }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: "Password must be at least 6 characters long." }, 400);
      }

      const targetUser = await findUserByEmail(supabaseAdmin, email);
      if (!targetUser) {
        return jsonResponse({ error: "No Auth account found for this email. Use Create Login instead." }, 404);
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(targetUser.id, {
        password,
        email_confirm: true,
      });

      if (updateErr) {
        return jsonResponse({ error: updateErr.message || "Failed to update password." }, 400);
      }

      // Save updated temporary password for quick admin sharing (non-fatal if table not yet created)
      const credKey = leadId || `email:${email}`;
      const { error: credErr } = await supabaseAdmin.from("admin_issued_credentials").upsert(
        {
          lead_id: credKey,
          user_id: targetUser.id,
          email: targetUser.email || email,
          temp_password: password,
          role: targetUser.role || normalizeRole(body.role || "farmer"),
          kyc_status: targetUser.kycStatus || "pending",
          issued_by: authData.user.id,
          updated_at: nowIso,
        },
        { onConflict: "lead_id" }
      );
      if (credErr) {
        console.warn("Saved credential upsert warning:", credErr);
      }

      if (leadId) {
        await supabaseAdmin
          .from("directory_leads")
          .update({ onboarding_status: "onboarded", updated_at: nowIso })
          .eq("id", leadId);
      }

      return jsonResponse({
        success: true,
        userId: targetUser.id,
        email: targetUser.email || email,
        password,
        role: targetUser.role || normalizeRole(body.role || "farmer"),
        kycStatus: targetUser.kycStatus || "pending",
        savedForShare: !credErr,
        updatedAt: nowIso,
        message: "Password updated! You can copy and share the new credentials right away.",
      });
    }

    // ------------------------------------------------------------------------
    // ACTION: CREATE NEW ACCOUNT (Default, email auto-confirmed)
    // ------------------------------------------------------------------------
    const password = String(body.password || "");
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const companyName = String(body.companyName || name || "").trim();
    const state = String(body.state || "").trim();
    const district = String(body.district || "").trim();
    const address = String(body.address || "").trim();
    const role = normalizeRole(body.role || "farmer");
    const kycStatus = body.kycStatus === "verified" ? "verified" : "pending";

    if (!email || !email.includes("@")) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400);
    }
    if (password.length < 6) {
      return jsonResponse({ error: "Password must be at least 6 characters long." }, 400);
    }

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
        return jsonResponse({ error: "An account with this email already exists. Use Reset Password instead.", code: "EMAIL_EXISTS" }, 409);
      }
      return jsonResponse({ error: msg }, 400);
    }

    const newUserId = created.user.id;

    // Upsert profile row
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

    // Store issued temporary password in admin-only table (non-fatal if table not yet created)
    const credKey = leadId || `email:${email}`;
    const { error: credErr } = await supabaseAdmin.from("admin_issued_credentials").upsert(
      {
        lead_id: credKey,
        user_id: newUserId,
        email,
        temp_password: password,
        role,
        kyc_status: kycStatus,
        issued_by: authData.user.id,
        created_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "lead_id" }
    );
    if (credErr) {
      console.warn("Saved credential upsert warning:", credErr);
    }

    // Mark directory lead as onboarded if leadId provided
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
      password,
      role,
      kycStatus,
      savedForShare: !credErr,
      updatedAt: nowIso,
      message: "Account created and email auto-confirmed. User can log in immediately.",
    });
  } catch (err) {
    return jsonResponse({ error: err?.message || "Unexpected server error" }, 500);
  }
});
