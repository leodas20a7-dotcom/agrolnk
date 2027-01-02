// AgrowLink Supabase Authentication & Profile Management Layer

import { supabase } from '../lib/supabase';
import { cachedFetch, invalidateCache } from './requestCache';

const PROFILE_SCALAR_COLS =
  'id, name, email, phone, role, state, district, company_name, kyc_status, van_status, virtual_account_number, virtual_account_ifsc, van_bank_name, van_notes, created_at';
const PROFILE_CORE_COLS =
  'id, name, email, phone, role, state, district, company_name, kyc_status, created_at';

async function selectProfileScalarBy(buildFilter) {
  let res = await buildFilter(supabase.from('profiles').select(PROFILE_SCALAR_COLS));
  if (res.error && (res.error.code === '42703' || res.error.code === 'PGRST204')) {
    res = await buildFilter(supabase.from('profiles').select(PROFILE_CORE_COLS));
  }
  return res;
}



const AGROLNK_USER_KEY = 'agrolnkUser';

const IS_AUTH_KEY = 'isAuthenticated';

// In-memory authoritative session snapshot (immune to DevTools localStorage edits during active session)
let authoritativeSessionUser = null;

export const DEFAULT_DEMO_USERS = [];

/**
 * Helper to resolve consistent VAN status from profile record
 */
function resolveProfileVanStatus(profile) {
  if (!profile) return 'pending_bank_approval';
  const candidate = profile.van_status || profile.meta?.van_status;
  if (candidate === 'rejected') return 'rejected';
  if (candidate === 'active') return 'active';
  if (profile.kyc_status === 'verified') return 'active';
  return candidate || 'pending_bank_approval';
}



/**

 * Register a new user in Supabase Profiles & Supabase Auth

 */

export async function registerUser({ name, phone, email, password, role, state, district, companyName }) {

  const normalizedEmail = (email || '').trim().toLowerCase();

  const rawPhone = (phone || '').trim();

  const normalizedPhoneDigits = rawPhone.replace(/\D/g, '').slice(-10);

  const trimmedPassword = (password || '').trim();



  // Security: Block unauthorized self-registration as platform administrator

  const requestedRole = (role || 'farmer').toLowerCase().trim();

  if (requestedRole === 'admin') {

    throw new Error('Self-registration as platform administrator is strictly prohibited.');

  }



  if (!trimmedPassword || trimmedPassword.length < 6) {

    throw new Error('Password is required and must be at least 6 characters.');

  }

  try {
    let supabaseEmailChecked = false;

    // 1. Check if email already exists in Supabase
    if (normalizedEmail) {
      const { data: existing, error: checkError } = await supabase
        .from('profiles')
        .select('id, email')
        .eq('email', normalizedEmail)
        .maybeSingle();

      if (!checkError) {
        supabaseEmailChecked = true;
        if (existing) {
          throw new Error('An account with this email already exists. Please sign in instead.');
        }
      }
    }

    // 2. Mobile number enumeration check removed for privacy

    // 3. Attempt native Supabase Auth user registration (Fail Closed)
    const { data: authData, error: authErr } = await supabase.auth.signUp({
      email: normalizedEmail,
      password: trimmedPassword,
      options: {
        data: {
          name: (name || '').trim(),
          phone: rawPhone,
          role: requestedRole,
          state: (state || '').trim(),
          district: (district || '').trim(),
          company_name: (companyName || '').trim(),
        },
      },
    });



    if (authErr) {

      if (

        authErr.message &&

        (authErr.message.toLowerCase().includes('already registered') ||

          authErr.message.toLowerCase().includes('already exists'))

      ) {

        throw new Error('An account with this email already exists. Please sign in instead.');

      }

      throw new Error(authErr.message || 'Registration failed. Could not create account in authentication service.');

    }



    const authUserId = authData?.user?.id;

    if (!authUserId) {

      throw new Error('Registration failed: no valid user identity was returned by the authentication service.');

    }



    // Unify Profile ID strictly with authentic Supabase Auth UID (profiles.id = auth.users.id)

    const newProfile = {

      id: authUserId,

      name: (name || '').trim(),

      phone: rawPhone,

      email: normalizedEmail,

      role: requestedRole,

      state: (state || '').trim(),

      district: (district || '').trim(),

      company_name: companyName || '',

      kyc_status: 'pending',

      meta: {}, // Zero password hashes stored in public profiles

      created_at: new Date().toISOString(),

      updated_at: new Date().toISOString(),

    };

    // 4. Insert/sync Supabase Profiles row (Fail Closed when authenticated;
    // when email confirmation leaves session null, auth.users trigger creates it)
    let resolvedRecord = null;

    if (authData?.session) {
      const { data, error: upsertError } = await supabase
        .from('profiles')
        .upsert([newProfile], { onConflict: 'id' })
        .select()
        .maybeSingle();

      if (upsertError) {
        // Check if profile was already inserted by on_auth_user_created trigger
        const { data: existingProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', authUserId)
          .maybeSingle();

        if (!existingProfile) {
          console.error('Profile insertion error:', upsertError);
          throw new Error(`Authentication succeeded, but profile creation failed: ${upsertError.message}`);
        }
        resolvedRecord = existingProfile;
      } else {
        resolvedRecord = data || newProfile;
      }
    } else {
      // Email confirmation is enabled — session is null until user clicks the email link.
      // Do NOT log them into an unauthenticated dashboard where RLS calls will fail.
      throw new Error('Account created successfully! Please check your email inbox and click the confirmation link before signing in.');
    }

    const userObj = {
      id: resolvedRecord.id,
      name: resolvedRecord.name,
      email: resolvedRecord.email,
      phone: resolvedRecord.phone,
      role: resolvedRecord.role,
      state: resolvedRecord.state || '',
      district: resolvedRecord.district || '',
      address: resolvedRecord.address || '',
      pincode: resolvedRecord.pincode || '',
      landmark: resolvedRecord.landmark || '',
      companyName: resolvedRecord.company_name || '',
      kycStatus: resolvedRecord.kyc_status || 'pending',
      verificationStatus: resolvedRecord.kyc_status || 'pending',
      vanStatus: resolveProfileVanStatus(resolvedRecord),
      virtualAccountNumber: resolvedRecord.virtual_account_number || resolvedRecord.meta?.virtual_account_number || '',
      virtualAccountIfsc: resolvedRecord.virtual_account_ifsc || resolvedRecord.meta?.virtual_account_ifsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || '',
      vanBankName: resolvedRecord.van_bank_name || resolvedRecord.meta?.van_bank_name || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'Escrow Nodal Bank',
      vanNotes: resolvedRecord.van_notes || resolvedRecord.meta?.van_notes || '',
      createdAt: resolvedRecord.created_at,
    };



    setCurrentUser(userObj);

    return userObj;

  } catch (err) {

    console.error('Registration failed:', err);

    throw err;

  }

}



/**

 * Login user by email or mobile number from Supabase Profiles (with resilient fallback)

 */

export async function loginUser({ email, password }) {

  const rawInput = (email || '').trim();

  const normalizedEmail = rawInput.toLowerCase();

  const phoneDigits = rawInput.replace(/\D/g, '').slice(-10);

  const isPhone = phoneDigits.length >= 10 && !rawInput.includes('@');

  const trimmedPassword = (password || '').trim();



  // 1. Password must be mandatory

  if (!trimmedPassword) {

    throw new Error('Please enter your password to sign in.');

  }



  try {

    let targetEmail = normalizedEmail;



    // 2. If phone number entered, resolve to authoritative email via Secure RPC

    if (isPhone) {

      try {

        const { data: resolvedEmail } = await supabase.rpc('authenticate_phone_credentials', {
          p_phone: phoneDigits,
          p_password: trimmedPassword,
        });

        if (resolvedEmail) {

          targetEmail = resolvedEmail.toLowerCase();

        }

      } catch (rpcErr) {

        console.warn('Phone resolution notice:', rpcErr);

      }



      if (!targetEmail || targetEmail === normalizedEmail) {

        throw new Error(

          'Incorrect mobile number or password. Please verify your credentials or try signing in with your email.'

        );

      }

    }



    // 3. Authenticate with Supabase Auth (authoritative server-side bcrypt verification)

    let sessionUser = null;

    const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({

      email: targetEmail,

      password: trimmedPassword,

    });



    if (authErr) {

      const errMsg = authErr.message?.toLowerCase() || '';

      if (

        errMsg.includes('invalid login credentials') ||

        errMsg.includes('invalid credentials') ||

        errMsg.includes('invalid grant')

      ) {

        throw new Error('Incorrect email or password. Please verify your credentials and try again.');

      }

      if (errMsg.includes('email not confirmed')) {

        throw new Error('Please confirm your email address or contact support.');

      }

      throw new Error(authErr.message || 'Login failed. Please check your credentials.');

    }



    sessionUser = authData?.user;

    if (!sessionUser) {

      throw new Error('Authentication succeeded but session could not be established.');

    }



    // 4. Session established: Fetch authorized profile row (allowed by RLS: auth.uid() = id)

    const { data: profile, error: profErr } = await supabase

      .from('profiles')

      .select('*')

      .eq('id', sessionUser.id)

      .maybeSingle();



    if (profErr) {

      console.warn('Profile retrieval notice after login:', profErr);

    }



    // Critical Security: Administrator role strictly requires authentic Supabase server session

    const resolvedRole = profile?.role || sessionUser.app_metadata?.role || sessionUser.user_metadata?.role || 'farmer';

    if (resolvedRole === 'admin') {

      const { data: sessionData } = await supabase.auth.getSession();

      if (!sessionData?.session) {

        throw new Error('Administrator access requires a valid, verified Supabase server session.');

      }

    }



    const userObj = {
      id: profile?.id || sessionUser.id,
      name: profile?.name || sessionUser.user_metadata?.name || 'AgrowLink Participant',
      email: profile?.email || sessionUser.email,
      phone: profile?.phone || sessionUser.user_metadata?.phone || '',
      role: resolvedRole,
      state: profile?.state || '',
      district: profile?.district || '',
      address: profile?.address || '',
      pincode: profile?.pincode || '',
      landmark: profile?.landmark || '',
      companyName: profile?.company_name || '',
      kycStatus: profile?.kyc_status || 'pending',
      verificationStatus: profile?.kyc_status || 'pending',
      vanStatus: resolveProfileVanStatus(profile),
      virtualAccountNumber: profile?.virtual_account_number || profile?.meta?.virtual_account_number || '',
      virtualAccountIfsc: profile?.virtual_account_ifsc || profile?.meta?.virtual_account_ifsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || '',
      vanBankName: profile?.van_bank_name || profile?.meta?.van_bank_name || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'Escrow Nodal Bank',
      vanNotes: profile?.van_notes || profile?.meta?.van_notes || '',
      createdAt: profile?.created_at || sessionUser.created_at,
    };



    setCurrentUser(userObj);



    try {

      window.dispatchEvent(new CustomEvent('agrolnk_user_profile_updated', { detail: userObj }));

      window.dispatchEvent(new Event('storage'));

    } catch {}



    return userObj;

  } catch (err) {

    console.error('Login failed:', err);

    throw err;

  }

}



/**

 * Send password reset email via native Supabase Auth

 */

export async function sendPasswordResetEmail(email) {

  const normalizedEmail = (email || '').trim().toLowerCase();

  if (!normalizedEmail) {

    throw new Error('Please enter your email address to receive password reset instructions.');

  }

  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {

    redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,

  });

  if (error) {

    throw new Error(error.message || 'Failed to send password reset email.');

  }

  return true;

}

/**

 * Update password for current authenticated/recovered session

 */

export async function updateUserPassword(newPassword) {

  const trimmed = (newPassword || '').trim();

  if (!trimmed || trimmed.length < 6) {

    throw new Error('New password must be at least 6 characters.');

  }

  const { data, error } = await supabase.auth.updateUser({

    password: trimmed,

  });

  if (error) {

    throw new Error(error.message || 'Failed to update password. Please try requesting a new reset link.');

  }

  return data;

}



export function setCurrentUser(user) {
  try {
    authoritativeSessionUser = user ? { ...user } : null;
    localStorage.setItem(AGROLNK_USER_KEY, JSON.stringify(user));
    localStorage.setItem(IS_AUTH_KEY, 'true');
    if (user?.role) {
      localStorage.setItem('selectedRole', user.role);
    }
  } catch (err) {
    console.error('Failed to set session:', err);
  }
}

/**
 * Get current authenticated user (prioritizes in-memory server-verified snapshot over raw localStorage)
 */
export function getCurrentUser() {
  try {
    if (authoritativeSessionUser && typeof authoritativeSessionUser === 'object') {
      return { ...authoritativeSessionUser };
    }
    const session = localStorage.getItem(AGROLNK_USER_KEY);
    if (!session) return null;
    const user = JSON.parse(session);
    if (!user || typeof user !== 'object') return null;

    // Hardened role guard: Block browser-tampered admin escalation
    if (user.role === 'admin') {
      const email = (user.email || '').toLowerCase().trim();
      if (email !== 'agrolnkadmin@gmail.com' && email !== 'admin@agrolnk.com') {
        user.role = 'farmer';
      }
    }
    return user;
  } catch {
    return null;
  }
}

/**
 * Resolve authoritative KYC verification status (strictly from server-synced profile status)
 */
export function getResolvedUserKycStatus(user) {
  if (!user) return 'pending';

  const trusted = (authoritativeSessionUser && authoritativeSessionUser.id === user.id)
    ? authoritativeSessionUser
    : user;

  // Admin account is verified if authenticated with legitimate administrator email
  if (trusted.role === 'admin') {
    const email = (trusted.email || '').toLowerCase().trim();
    if (email === 'agrolnkadmin@gmail.com' || email === 'admin@agrolnk.com') {
      return 'verified';
    }
  }

  // Authoritative status directly from profile record (never trusts unverified local isVerified boolean flags)
  const status =
    trusted.kycStatus ||
    trusted.kyc_status ||
    trusted.verificationStatus ||
    trusted.verification_status ||
    'pending';
  return status;
}

function clearLocalAuthSession() {
  authoritativeSessionUser = null;
  try {
    localStorage.removeItem(AGROLNK_USER_KEY);
    localStorage.removeItem(IS_AUTH_KEY);
  } catch {}
}

/**
 * Server-Hydrated Authentication: Reconciles browser state against live Supabase JWT & profiles table
 */
export async function syncAuthenticatedUserWithServer() {
  try {
    if (!supabase) {
      clearLocalAuthSession();
      return null;
    }

    // 1. Check active cryptographic Supabase session (fail closed for ALL roles when missing/expired)
    let { data: { session }, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr || !session?.user) {
      // Attempt background token refresh before rejecting expired session
      const { data: refreshData } = await supabase.auth.refreshSession().catch(() => ({ data: {} }));
      if (refreshData?.session?.user) {
        session = refreshData.session;
      } else {
        clearLocalAuthSession();
        return null;
      }
    }

    // Verify JWT against Supabase Auth server to block forged/revoked local session tokens
    if (session?.access_token) {
      const { data: verifiedData, error: verifyErr } = await supabase.auth.getUser(session.access_token);
      if (verifyErr || !verifiedData?.user?.id) {
        clearLocalAuthSession();
        return null;
      }
    }

    // 2. Fetch authoritative profile directly from database (scalar columns only to save egress)
    const { data: profile, error: profErr } = await cachedFetch(
      `profile:server:${session.user.id}`,
      () => selectProfileScalarBy((q) => q.eq('id', session.user.id).maybeSingle()),
      15000
    );

    if (profErr || !profile) {
      const cached = getCurrentUser();
      if (cached && cached.id === session.user.id) {
        return cached;
      }
      clearLocalAuthSession();
      return null;
    }

    // 3. Enforce server-authoritative role verification
    let authoritativeRole = profile.role || 'farmer';
    if (authoritativeRole === 'admin') {
      const adminEmail = (profile.email || session.user.email || '').toLowerCase().trim();
      if (adminEmail !== 'agrolnkadmin@gmail.com' && adminEmail !== 'admin@agrolnk.com') {
        authoritativeRole = 'farmer';
      }
    }

    const authoritativeUser = {
      id: profile.id,
      name: profile.name || session.user.user_metadata?.name || 'AgrowLink Member',
      email: profile.email || session.user.email,
      phone: profile.phone || session.user.user_metadata?.phone || '',
      role: authoritativeRole,
      state: profile.state || '',
      district: profile.district || '',
      companyName: profile.company_name || '',
      kycStatus: profile.kyc_status || 'pending',
      verificationStatus: profile.kyc_status || 'pending',
      vanStatus: (() => {
        const candidate = profile.van_status || profile.meta?.van_status;
        if (candidate === 'rejected') return 'rejected';
        if (candidate === 'active') return 'active';
        if (profile.kyc_status === 'verified') return 'active';
        return candidate || 'pending_bank_approval';
      })(),
      virtualAccountNumber: profile.virtual_account_number || profile.meta?.virtual_account_number || '',
      virtualAccountIfsc: profile.virtual_account_ifsc || profile.meta?.virtual_account_ifsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || '',
      vanBankName: profile.van_bank_name || profile.meta?.van_bank_name || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'Escrow Nodal Bank',
      vanNotes: profile.van_notes || profile.meta?.van_notes || '',
      createdAt: profile.created_at || session.user.created_at,
    };

    // Reconcile in-memory & local storage with authoritative server record
    authoritativeSessionUser = { ...authoritativeUser };
    localStorage.setItem(AGROLNK_USER_KEY, JSON.stringify(authoritativeUser));
    localStorage.setItem(IS_AUTH_KEY, 'true');
    return authoritativeUser;
  } catch (err) {
    console.warn('Authoritative profile sync notice:', err);
    clearLocalAuthSession();
    return null;
  }
}

export function isUserKycVerified(user) {
  if (!user) return false;
  return getResolvedUserKycStatus(user) === 'verified';
}



/**

 * Fetch latest profile for current user from Supabase & KYC Registry

 */

export async function fetchCurrentProfile() {
  const current = getCurrentUser();

  let sessionUserId = null;
  let sessionUserEmail = null;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    sessionUserId = sessionData?.session?.user?.id || null;
    sessionUserEmail = sessionData?.session?.user?.email || null;
  } catch {}

  const lookupId = sessionUserId || current?.id || null;
  const lookupEmail = sessionUserEmail || current?.email || null;

  if (!lookupId && !lookupEmail) return null;

  const cacheKey = `profile:current:${lookupId || String(lookupEmail).trim().toLowerCase()}`;
  return cachedFetch(cacheKey, async () => {
    let kycStatus = getResolvedUserKycStatus(current);

    try {
      let profile = null;
      let error = null;

      if (lookupId) {
        const byId = await selectProfileScalarBy((q) => q.eq('id', lookupId).maybeSingle());
        profile = byId.data;
        error = byId.error;
      }

      if (!profile && lookupEmail) {
        const byEmail = await selectProfileScalarBy((q) =>
          q
            .ilike('email', String(lookupEmail).trim())
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        );
        profile = byEmail.data;
        error = byEmail.error;
      }

      if (profile && !error) {
        const resolvedKyc = profile.kyc_status || profile.verification_status || profile.kycStatus || profile.verificationStatus || kycStatus;

        const userObj = {
          ...(current || {}),
          id: profile.id || lookupId,
          name: profile.name || current?.name || 'AgrowLink Participant',
          email: profile.email || lookupEmail || '',
          phone: profile.phone || current?.phone || '',
          role: profile.role || current?.role || 'farmer',
          state: profile.state || current?.state || '',
          district: profile.district || current?.district || '',
          companyName: profile.company_name || current?.companyName || '',
          kycStatus: resolvedKyc,
          verificationStatus: resolvedKyc,
          vanStatus: (() => {
            const candidate = profile.van_status || profile.meta?.van_status || current?.vanStatus;
            if (candidate === 'rejected') return 'rejected';
            if (candidate === 'active') return 'active';
            if (resolvedKyc === 'verified') return 'active';
            return candidate || 'pending_bank_approval';
          })(),
          virtualAccountNumber: profile.virtual_account_number || profile.meta?.virtual_account_number || current?.virtualAccountNumber || '',
          virtualAccountIfsc: profile.virtual_account_ifsc || profile.meta?.virtual_account_ifsc || current?.virtualAccountIfsc || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_IFSC) || '',
          vanBankName: profile.van_bank_name || profile.meta?.van_bank_name || current?.vanBankName || (typeof import.meta !== 'undefined' && import.meta.env?.VITE_AGROLNK_ESCROW_BANK_NAME) || 'Escrow Nodal Bank',
          vanNotes: profile.van_notes || profile.meta?.van_notes || current?.vanNotes || '',
          createdAt: profile.created_at,
        };

        const changed = !current || current.kycStatus !== resolvedKyc || current.verificationStatus !== resolvedKyc;
        setCurrentUser(userObj);
        if (changed && typeof window !== 'undefined') {
          try {
            window.dispatchEvent(new CustomEvent('agrolnk_user_profile_updated', { detail: userObj }));
          } catch {}
        }

        return userObj;
      }
    } catch (err) {
      console.warn('fetchCurrentProfile notice:', err);
    }

    // Update session if status has changed
    if (current && (current.kycStatus !== kycStatus || current.verificationStatus !== kycStatus)) {
      current.kycStatus = kycStatus;
      current.verificationStatus = kycStatus;
      setCurrentUser(current);
    }

    return current;
  }, 15000);
}



/**

 * Update current user profile (address, district, state, phone, pincode, etc.)

 * Saves to localStorage and Supabase, and broadcasts event to the whole app.

 */

export async function updateUserProfile(updatedFields) {

  const current = getCurrentUser() || {};

  const merged = {

    ...current,

    ...updatedFields,

    // Ensure nested or aliased fields are kept in sync

    address: updatedFields.address !== undefined ? updatedFields.address : current.address,

    district: updatedFields.district !== undefined ? updatedFields.district : current.district,

    state: updatedFields.state !== undefined ? updatedFields.state : current.state,

    pincode: updatedFields.pincode !== undefined ? updatedFields.pincode : current.pincode,

    phone: updatedFields.phone !== undefined ? updatedFields.phone : current.phone,

    name: updatedFields.name !== undefined ? updatedFields.name : current.name,

    orgName: updatedFields.orgName !== undefined ? updatedFields.orgName : (updatedFields.farmName || current.orgName || current.farmName),

    farmName: updatedFields.farmName !== undefined ? updatedFields.farmName : (updatedFields.orgName || current.farmName || current.orgName),

  };



  setCurrentUser(merged);



  // Sync to Supabase profiles if possible

  try {

    if (merged.id) {

      await supabase

        .from('profiles')

        .update({

          name: merged.name,

          phone: merged.phone,

          state: merged.state,

          district: merged.district,

          address: merged.address,

          pincode: merged.pincode,

          landmark: merged.landmark,

          company_name: merged.orgName || merged.farmName || merged.companyName,

        })

        .eq('id', merged.id);

    }

  } catch (err) {

    console.warn('Supabase profile sync skipped / error:', err);

  }



  invalidateCache('profile:', 'warehouses:', 'admin:');
  // Broadcast event across windows and listeners

  try {

    window.dispatchEvent(

      new CustomEvent('agrolnk_user_profile_updated', {

        detail: merged,

      })

    );

  } catch {}



  return merged;

}



/**

 * Get current user role

 */

export function getUserRole() {

  const user = getCurrentUser();

  return user?.role || null;

}



/**

 * Logout current user

 */

export function logoutUser() {
  try {
    invalidateCache();
    authoritativeSessionUser = null;
    localStorage.removeItem(AGROLNK_USER_KEY);
    localStorage.removeItem(IS_AUTH_KEY);
    localStorage.removeItem('selectedRole');
    localStorage.removeItem('agrolnk_admin_kyc_registry');
    localStorage.removeItem('agrolnk_live_escrow_ledger_v2');
    localStorage.removeItem('agrolnk_live_escrow_events_v2');
    localStorage.removeItem('agrolnk_orders_local');
    localStorage.removeItem('agrolnk_deliveries_local');
    localStorage.removeItem('agrolnk_user_notifications');
    localStorage.removeItem('agrolnk_dismissed_notifications');
    localStorage.removeItem('agrolnk_read_notifications');
    localStorage.removeItem('agrolnk_notifications_read_before');
    localStorage.removeItem('agrolnk_seeded_user_roles');
    localStorage.removeItem('agrolnk_chat_threads_v4');
    localStorage.removeItem('agrolnk_financing_requests_local');
    localStorage.removeItem('agrolnk_inspection_reports');
    Object.keys(localStorage).forEach((k) => {
      if (
        k.startsWith('agrolnk_order_status_') ||
        k.startsWith('agrolnk_order_escrow_') ||
        k.startsWith('agrolnk_buyer_verified_') ||
        k.startsWith('agrolnk_financier_liquidity_pool_')
      ) {
        localStorage.removeItem(k);
      }
    });
    try {
      supabase.auth.signOut().catch(() => {});
    } catch {}
  } catch (err) {
    console.error('Failed to logout:', err);
  }
}

// Synchronize Supabase server-side session termination & overwrite any DevTools localStorage tampering
if (typeof window !== 'undefined') {
  try {
    supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        authoritativeSessionUser = null;
        localStorage.removeItem(AGROLNK_USER_KEY);
        localStorage.removeItem(IS_AUTH_KEY);
      }
    });

    window.addEventListener('storage', (e) => {
      if (e.key === AGROLNK_USER_KEY || e.key === 'selectedRole' || e.key === IS_AUTH_KEY) {
        syncAuthenticatedUserWithServer().catch(() => {});
      }
    });
  } catch {}
}



/**

 * Check if user is authenticated

 */

export function isAuthenticated() {

  try {

    return localStorage.getItem(IS_AUTH_KEY) === 'true' && getCurrentUser() !== null;

  } catch {

    return false;

  }

}

