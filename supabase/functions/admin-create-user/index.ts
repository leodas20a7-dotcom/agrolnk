// @ts-nocheck
// Supabase Edge Function: Admin Direct User Creation, Password Reset & Credential Lookup
// Supports BOTH Email+Phone logins AND Phone-Only logins (for rural farmers without email).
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

const PHONE_EMAIL_DOMAIN = "phone.agrowlink.in";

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

function cleanIndianPhone(raw: unknown): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 10) return "";
  return digits.slice(-10);
}

function isPlaceholderPhoneEmail(email: unknown): boolean {
  return new RegExp(`^\\d{10}@${PHONE_EMAIL_DOMAIN.replace(/\./g, "\\.")}$`, "i").test(
    String(email || "").trim()
  );
}

async function findUserByEmail(supabaseAdmin: any, email: string) {
  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("id, email, phone, role, kyc_status")
    .ilike("email", email)
    .maybeSingle();

  if (prof?.id) {
    return {
      id: prof.id,
      email: prof.email || email,
      phone: cleanIndianPhone(prof.phone),
      role: prof.role || "farmer",
      kycStatus: prof.kyc_status || "pending",
    };
  }

  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) break;
    const match = data.users.find((u: any) => String(u.email || "").toLowerCase() === email);
    if (match) {
      return {
        id: match.id,
        email: match.email || email,
        phone: cleanIndianPhone(match.user_metadata?.phone),
        role: normalizeRole(match.user_metadata?.role || "farmer"),
        kycStatus: "pending",
      };
    }
    if (data.users.length < 1000) break;
  }

  return null;
}

async function findUserByPhone(supabaseAdmin: any, phone10: string) {
  if (!phone10 || phone10.length !== 10) return null;

  // 1. Check synthetic phone auth email directly (fastest exact hit)
  const syntheticEmail = `${phone10}@${PHONE_EMAIL_DOMAIN}`;
  const bySynthetic = await findUserByEmail(supabaseAdmin, syntheticEmail);
  if (bySynthetic) return bySynthetic;

  // 2. Check profiles whose stored phone ends with those 10 digits
  const { data: candidates } = await supabaseAdmin
    .from("profiles")
    .select("id, email, phone, role, kyc_status")
    .ilike("phone", `%${phone10}%`)
    .limit(10);

  if (Array.isArray(candidates)) {
    const exact = candidates.find((p: any) => cleanIndianPhone(p.phone) === phone10);
    if (exact?.id) {
      return {
        id: exact.id,
        email: exact.email || "",
        phone: phone10,
        role: exact.role || "farmer",
        kycStatus: exact.kyc_status || "pending",
      };
    }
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
    const rawEmail = String(body.email || "").trim().toLowerCase();
    const rawPhone = String(body.phone || "").trim();
    const phone10 = cleanIndianPhone(rawPhone);
    const phoneOnly = Boolean(body.phoneOnly);
    const leadId = body.leadId ? String(body.leadId) : null;
    const nowIso = new Date().toISOString();

    // ------------------------------------------------------------------------
    // ACTION: GET SAVED TEMPORARY CREDENTIALS (Admin only)
    // ------------------------------------------------------------------------
    if (action === "get_credentials") {
      let saved = null;
      if (leadId) {
        const { data } = await supabaseAdmin
          .from("admin_issued_credentials")
          .select("lead_id, user_id, email, temp_password, role, kyc_status, created_at, updated_at")
          .eq("lead_id", leadId)
          .maybeSingle();
        saved = data || null;
      }
      if (!saved && rawEmail) {
        const { data } = await supabaseAdmin
          .from("admin_issued_credentials")
          .select("lead_id, user_id, email, temp_password, role, kyc_status, created_at, updated_at")
          .ilike("email", rawEmail)
          .maybeSingle();
        saved = data || null;
      }
      if (!saved && phone10) {
        const { data } = await supabaseAdmin
          .from("admin_issued_credentials")
          .select("lead_id, user_id, email, temp_password, role, kyc_status, created_at, updated_at")
          .ilike("email", `${phone10}@${PHONE_EMAIL_DOMAIN}`)
          .maybeSingle();
        saved = data || null;
      }

      let accountExists = Boolean(saved?.user_id);
      let existingRole = saved?.role || null;
      let existingKyc = saved?.kyc_status || null;
      let existingEmail = saved?.email || rawEmail || "";
      let existingPhone = phone10;

      if (!accountExists && rawEmail) {
        const foundUser = await findUserByEmail(supabaseAdmin, rawEmail);
        if (foundUser) {
          accountExists = true;
          existingEmail = foundUser.email;
          existingPhone = foundUser.phone || existingPhone;
          existingRole = existingRole || foundUser.role;
          existingKyc = existingKyc || foundUser.kycStatus;
        }
      }

      if (!accountExists && phone10) {
        const foundByPhone = await findUserByPhone(supabaseAdmin, phone10);
        if (foundByPhone) {
          accountExists = true;
          existingEmail = foundByPhone.email;
          existingPhone = foundByPhone.phone || existingPhone;
          existingRole = existingRole || foundByPhone.role;
          existingKyc = existingKyc || foundByPhone.kycStatus;
        }
      }

      return jsonResponse({
        found: Boolean(saved?.temp_password),
        accountExists,
        email: existingEmail,
        phone: existingPhone,
        isPhoneOnly: isPlaceholderPhoneEmail(existingEmail),
        password: saved?.temp_password || null,
        role: existingRole,
        kycStatus: existingKyc,
        updatedAt: saved?.updated_at || saved?.created_at || null,
      });
    }

    // ------------------------------------------------------------------------
    // ACTION: RESET PASSWORD FOR EXISTING ACCOUNT (Email OR Phone)
    // ------------------------------------------------------------------------
    if (action === "reset_password") {
      const password = String(body.password || "").trim();
      if (!rawEmail && !phone10) {
        return jsonResponse({ error: "Please provide a valid email address or 10-digit mobile number." }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: "Password must be at least 6 characters long." }, 400);
      }

      let targetUser = null;
      if (rawEmail && rawEmail.includes("@")) {
        targetUser = await findUserByEmail(supabaseAdmin, rawEmail);
      }
      if (!targetUser && phone10) {
        targetUser = await findUserByPhone(supabaseAdmin, phone10);
      }

      if (!targetUser) {
        return jsonResponse({ error: "No Auth account found for this email/phone. Use Create Login instead." }, 404);
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(targetUser.id, {
        password,
        email_confirm: true,
      });

      if (updateErr) {
        return jsonResponse({ error: updateErr.message || "Failed to update password." }, 400);
      }

      const effectiveEmail = targetUser.email || rawEmail;
      const effectivePhone = targetUser.phone || phone10;
      const placeholder = isPlaceholderPhoneEmail(effectiveEmail);

      // Save updated temporary password for quick admin sharing
      const credKey = leadId || (placeholder ? `phone:${effectivePhone}` : `email:${effectiveEmail}`);
      const { error: credErr } = await supabaseAdmin.from("admin_issued_credentials").upsert(
        {
          lead_id: credKey,
          user_id: targetUser.id,
          email: effectiveEmail,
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
        const leadUpdate: Record<string, unknown> = {
          onboarding_status: "onboarded",
          updated_at: nowIso,
        };
        if (effectivePhone) leadUpdate.phone = effectivePhone;
        await supabaseAdmin.from("directory_leads").update(leadUpdate).eq("id", leadId);
      }

      return jsonResponse({
        success: true,
        userId: targetUser.id,
        email: effectiveEmail,
        phone: effectivePhone,
        isPhoneOnly: placeholder,
        password,
        role: targetUser.role || normalizeRole(body.role || "farmer"),
        kycStatus: targetUser.kycStatus || "pending",
        savedForShare: !credErr,
        updatedAt: nowIso,
        message: "Password updated! You can copy and share the new credentials right away.",
      });
    }

    // ------------------------------------------------------------------------
    // ACTION: CREATE NEW ACCOUNT (Supports BOTH Email+Phone AND Phone-Only)
    // ------------------------------------------------------------------------
    const password = String(body.password || "").trim();
    const name = String(body.name || "").trim();
    const companyName = String(body.companyName || name || "").trim();
    const state = String(body.state || "").trim();
    const district = String(body.district || "").trim();
    const address = String(body.address || "").trim();
    const role = normalizeRole(body.role || "farmer");
    const kycStatus = body.kycStatus === "verified" ? "verified" : "pending";

    if (password.length < 6) {
      return jsonResponse({ error: "Password must be at least 6 characters long." }, 400);
    }

    let authEmail = rawEmail;
    let isPhoneLogin = false;

    if (phoneOnly || !authEmail) {
      if (phone10.length !== 10) {
        return jsonResponse({ error: "Please enter a valid 10-digit mobile number." }, 400);
      }
      // Prevent duplicate account for the same 10-digit mobile number
      const existingByPhone = await findUserByPhone(supabaseAdmin, phone10);
      if (existingByPhone) {
        return jsonResponse(
          {
            error: "An account with this mobile number already exists. Use Reset Password instead.",
            code: "PHONE_EXISTS",
            email: existingByPhone.email,
            phone: phone10,
            isPhoneOnly: isPlaceholderPhoneEmail(existingByPhone.email),
          },
          409
        );
      }
      authEmail = `${phone10}@${PHONE_EMAIL_DOMAIN}`;
      isPhoneLogin = true;
    } else if (!authEmail.includes("@")) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400);
    }

    const storedPhone = phone10 || rawPhone;

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: authEmail,
      password,
      email_confirm: true,
      user_metadata: {
        name: name || companyName || "AgrowLink Partner",
        role,
        phone: storedPhone,
        company_name: companyName,
        phone_only_login: isPhoneLogin,
        created_by_admin: authData.user.id,
      },
    });

    if (createErr || !created?.user) {
      const msg = createErr?.message || "Failed to create login account.";
      if (msg.toLowerCase().includes("already") || msg.toLowerCase().includes("registered")) {
        return jsonResponse(
          {
            error: isPhoneLogin
              ? "An account with this mobile number already exists. Use Reset Password instead."
              : "An account with this email already exists. Use Reset Password instead.",
            code: isPhoneLogin ? "PHONE_EXISTS" : "EMAIL_EXISTS",
            email: authEmail,
            phone: storedPhone,
            isPhoneOnly: isPhoneLogin,
          },
          409
        );
      }
      return jsonResponse({ error: msg }, 400);
    }

    const newUserId = created.user.id;

    // Upsert profile row (phone stored as clean 10 digits so authenticate_phone_credentials matches)
    const { error: profErr } = await supabaseAdmin.from("profiles").upsert(
      {
        id: newUserId,
        email: authEmail,
        name: name || companyName || "AgrowLink Partner",
        phone: storedPhone,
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
          phoneOnlyLogin: isPhoneLogin,
        },
      },
      { onConflict: "id" }
    );
    if (profErr) {
      console.warn("Profile upsert warning:", profErr);
    }

    // Store issued temporary password in admin-only table
    const credKey = leadId || (isPhoneLogin ? `phone:${phone10}` : `email:${authEmail}`);
    const { error: credErr } = await supabaseAdmin.from("admin_issued_credentials").upsert(
      {
        lead_id: credKey,
        user_id: newUserId,
        email: authEmail,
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

    // Mark directory lead as onboarded WITHOUT polluting directory_leads.email with synthetic @phone.agrowlink.in
    if (leadId) {
      const leadUpdate: Record<string, unknown> = {
        onboarding_status: "onboarded",
        updated_at: nowIso,
      };
      if (!isPhoneLogin) leadUpdate.email = authEmail;
      if (storedPhone) leadUpdate.phone = storedPhone;
      if (address) leadUpdate.address = address;

      const { error: leadErr } = await supabaseAdmin
        .from("directory_leads")
        .update(leadUpdate)
        .eq("id", leadId);

      if (leadErr) {
        console.warn("Directory lead update warning:", leadErr);
      }
    }

    return jsonResponse({
      success: true,
      userId: newUserId,
      email: authEmail,
      phone: storedPhone,
      isPhoneOnly: isPhoneLogin,
      password,
      role,
      kycStatus,
      savedForShare: !credErr,
      updatedAt: nowIso,
      message: isPhoneLogin
        ? "Phone login created! User can sign in with their 10-digit mobile number and password."
        : "Account created and email auto-confirmed. User can log in with email or mobile number.",
    });
  } catch (err) {
    return jsonResponse({ error: err?.message || "Unexpected server error" }, 500);
  }
});
