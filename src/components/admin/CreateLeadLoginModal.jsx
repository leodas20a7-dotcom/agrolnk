import React, { useState, useEffect } from 'react';
import {
  X,
  KeyRound,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Eye,
  EyeOff,
  Share2,
  RotateCcw,
  Loader2,
  Mail,
  Phone,
} from 'lucide-react';
import Button from '../ui/Button';
import { supabase } from '../../lib/supabase';

function mapDirectoryRole(rawRole) {
  const r = String(rawRole || '').toLowerCase();
  if (r.includes('processor')) return 'processor';
  if (r.includes('buyer') || r.includes('trader')) return 'buyer';
  if (r.includes('transport')) return 'transporter';
  if (r.includes('warehouse') || r.includes('cold')) return 'warehouse';
  if (r.includes('financ') || r.includes('bank') || r.includes('nbfc')) return 'financier';
  return 'farmer';
}

function generatePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let pwd = 'Agro@';
  for (let i = 0; i < 6; i++) {
    pwd += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pwd;
}

function cleanPhone10(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.slice(-10);
}

function isPlaceholderPhoneEmail(email) {
  return /^\d{10}@phone\.agrowlink\.in$/i.test(String(email || '').trim());
}

function buildWhatsAppUrl(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

async function extractFunctionError(fnError, fallback) {
  if (!fnError) return fallback;
  try {
    if (fnError.context && typeof fnError.context.json === 'function') {
      const body = await fnError.context.json();
      if (body) return body;
    }
  } catch {
    // ignore JSON parse failure
  }
  return { error: fnError.message || fallback };
}

export default function CreateLeadLoginModal({ isOpen, lead, onClose, onCreated }) {
  // mode: 'loading' | 'create' | 'share' | 'reset'
  const [mode, setMode] = useState('create');
  // loginType: 'email' (supports BOTH email & phone) | 'phone' (no real email required)
  const [loginType, setLoginType] = useState('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('farmer');
  const [kycStatus, setKycStatus] = useState('pending');
  const [showPassword, setShowPassword] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');
  const [credentials, setCredentials] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen || !lead) return;

    let active = true;
    const rawLeadEmail = (lead.email || '').trim().toLowerCase();
    const hasRealEmail = rawLeadEmail.includes('@') && !isPlaceholderPhoneEmail(rawLeadEmail);
    const cleanLeadPhone = cleanPhone10(lead.phone);

    setEmail(hasRealEmail ? rawLeadEmail : '');
    setPhone(cleanLeadPhone);
    setLoginType(hasRealEmail ? 'email' : cleanLeadPhone ? 'phone' : 'email');
    setPassword(generatePassword());
    setRole(mapDirectoryRole(lead.agrowlink_role));
    setKycStatus('pending');
    setShowPassword(true);
    setError('');
    setInfoNotice('');
    setCredentials(null);
    setCopied(false);

    const isLikelyExisting = lead.onboarding_status === 'onboarded' || Boolean(rawLeadEmail) || Boolean(cleanLeadPhone);
    if (!isLikelyExisting) {
      setMode('create');
      return;
    }

    setMode('loading');
    (async () => {
      try {
        const { data, error: fnError } = await supabase.functions.invoke('admin-create-user', {
          body: {
            action: 'get_credentials',
            leadId: lead.id,
            email: hasRealEmail ? rawLeadEmail : '',
            phone: cleanLeadPhone,
          },
        });
        if (!active) return;
        if (fnError) {
          setMode('create');
          return;
        }

        const respEmail = data?.email || rawLeadEmail;
        const respPhone = cleanPhone10(data?.phone || cleanLeadPhone);
        const phoneOnlyFlag = Boolean(data?.isPhoneOnly || isPlaceholderPhoneEmail(respEmail));

        if (data?.found && data?.password) {
          setCredentials({
            email: respEmail,
            phone: respPhone,
            isPhoneOnly: phoneOnlyFlag,
            password: data.password,
            role: data.role || mapDirectoryRole(lead.agrowlink_role),
            kycStatus: data.kycStatus || 'pending',
            updatedAt: data.updatedAt || null,
          });
          setEmail(phoneOnlyFlag ? '' : respEmail);
          setPhone(respPhone);
          setMode('share');
        } else if (data?.accountExists) {
          setEmail(phoneOnlyFlag ? '' : respEmail);
          setPhone(respPhone);
          setLoginType(phoneOnlyFlag ? 'phone' : 'email');
          setRole(data.role || mapDirectoryRole(lead.agrowlink_role));
          setInfoNotice(
            'This account already exists, but its password was not saved earlier. Set a new password below to enable 1-click Copy & Share anytime.'
          );
          setMode('reset');
        } else {
          setMode('create');
        }
      } catch {
        if (active) setMode('create');
      }
    })();

    return () => {
      active = false;
    };
  }, [isOpen, lead]);

  if (!isOpen || !lead) return null;

  const getShareText = (creds) => {
    if (!creds) return '';
    const lines = [
      `AgrowLink Login Credentials`,
      `Organisation: ${lead.organisation_name || ''}`,
      `Website: https://agrowlink.in/#/login`,
    ];
    if (creds.isPhoneOnly) {
      lines.push(`Mobile Number: ${creds.phone || cleanPhone10(lead.phone)}`);
      lines.push(`Password: ${creds.password}`);
      lines.push(`Role: ${creds.role}`);
      lines.push(`(Log in with your 10-digit mobile number & password — no email needed!)`);
    } else {
      lines.push(`Email: ${creds.email}`);
      if (creds.phone) lines.push(`Mobile Number: ${creds.phone}`);
      lines.push(`Password: ${creds.password}`);
      lines.push(`Role: ${creds.role}`);
      lines.push(
        creds.phone
          ? `(You can log in using either your email or mobile number + password — no email verification needed!)`
          : `(No email verification needed — you can log in directly.)`
      );
    }
    return lines.filter(Boolean).join('\n');
  };

  const handleCopyCredentials = async () => {
    if (!credentials) return;
    try {
      await navigator.clipboard.writeText(getShareText(credentials));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not copy automatically. Please copy the details manually.');
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');

    const isPhoneOnly = loginType === 'phone';
    const cleanEmail = isPhoneOnly ? '' : email.trim().toLowerCase();
    const cleanPhone = cleanPhone10(phone);

    if (isPhoneOnly) {
      if (cleanPhone.length !== 10) {
        setError('Please enter a valid 10-digit mobile number.');
        return;
      }
    } else {
      if (!cleanEmail || !cleanEmail.includes('@')) {
        setError('Please enter a valid email address (or switch to Phone Only).');
        return;
      }
      if (phone.trim() && cleanPhone.length !== 10) {
        setError('Mobile number must be 10 digits (or leave it empty).');
        return;
      }
    }

    if (!password || password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSaving(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke('admin-create-user', {
        body: {
          action: 'create',
          phoneOnly: isPhoneOnly,
          leadId: lead.id,
          email: cleanEmail,
          phone: cleanPhone,
          password,
          name: lead.contact_name || lead.contact_person || lead.organisation_name || 'AgrowLink Partner',
          companyName: lead.organisation_name || '',
          state: lead.state || '',
          district: lead.district || '',
          address: lead.address || '',
          role,
          kycStatus,
        },
      });

      if (fnError) {
        const errBody = await extractFunctionError(fnError, 'Could not create login account.');
        const msg = errBody?.error || 'Could not create login account.';
        if (errBody?.code === 'EMAIL_EXISTS' || errBody?.code === 'PHONE_EXISTS' || msg.toLowerCase().includes('already exists')) {
          if (errBody?.isPhoneOnly) {
            setEmail('');
          } else if (errBody?.email && !isPlaceholderPhoneEmail(errBody.email)) {
            setEmail(errBody.email);
          }
          if (errBody?.phone) setPhone(cleanPhone10(errBody.phone));
          setLoginType(errBody?.isPhoneOnly ? 'phone' : loginType);
          setInfoNotice(msg);
          setMode('reset');
          return;
        }
        throw new Error(msg);
      }

      if (data?.error) {
        if (data.code === 'EMAIL_EXISTS' || data.code === 'PHONE_EXISTS' || data.error.toLowerCase().includes('already exists')) {
          if (data?.isPhoneOnly) {
            setEmail('');
          } else if (data?.email && !isPlaceholderPhoneEmail(data.email)) {
            setEmail(data.email);
          }
          if (data?.phone) setPhone(cleanPhone10(data.phone));
          setLoginType(data?.isPhoneOnly ? 'phone' : loginType);
          setInfoNotice(data.error);
          setMode('reset');
          return;
        }
        throw new Error(data.error);
      }

      const finalPhoneOnly = Boolean(data?.isPhoneOnly || isPhoneOnly);
      const finalEmail = data?.email || cleanEmail;
      const finalPhone = cleanPhone10(data?.phone || cleanPhone);

      setCredentials({
        email: finalEmail,
        phone: finalPhone,
        isPhoneOnly: finalPhoneOnly,
        password,
        role,
        kycStatus,
        updatedAt: data?.updatedAt || new Date().toISOString(),
      });
      setInfoNotice(
        data?.savedForShare === false
          ? 'Login created! Run admin_issued_credentials SQL in Supabase to save passwords for future viewing.'
          : finalPhoneOnly
            ? 'Phone login created! User can log in using their 10-digit mobile number & password.'
            : finalPhone
              ? 'Login created! User can log in using either Email or Mobile Number + password.'
              : 'Login created and saved! Email is auto-confirmed — ready to share.'
      );
      setMode('share');
      // Only pass a real email to parent state (never expose internal @phone.agrowlink.in)
      onCreated?.(lead.id, finalPhoneOnly ? '' : finalEmail, false, finalPhone);
    } catch (err) {
      setError(err?.message || 'Failed to create login. Make sure the admin-create-user Edge Function is updated.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = cleanPhone10(phone);

    if (!cleanEmail && cleanPhone.length !== 10) {
      setError('Please provide an email address or 10-digit mobile number.');
      return;
    }
    if (!password || password.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }

    setSaving(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke('admin-create-user', {
        body: {
          action: 'reset_password',
          leadId: lead.id,
          email: cleanEmail,
          phone: cleanPhone,
          password,
          role,
        },
      });

      if (fnError) {
        const errBody = await extractFunctionError(fnError, 'Could not reset password.');
        throw new Error(errBody?.error || 'Could not reset password.');
      }
      if (data?.error) {
        throw new Error(data.error);
      }

      const finalPhoneOnly = Boolean(data?.isPhoneOnly || isPlaceholderPhoneEmail(data?.email));
      const finalEmail = data?.email || cleanEmail;
      const finalPhone = cleanPhone10(data?.phone || cleanPhone);

      setCredentials({
        email: finalEmail,
        phone: finalPhone,
        isPhoneOnly: finalPhoneOnly,
        password,
        role: data?.role || role,
        kycStatus: data?.kycStatus || kycStatus,
        updatedAt: data?.updatedAt || new Date().toISOString(),
      });
      setInfoNotice(
        data?.savedForShare === false
          ? 'Password updated! Run admin_issued_credentials SQL in Supabase to save it for future viewing.'
          : 'Password updated and saved! You can copy & share it anytime.'
      );
      setMode('share');
      onCreated?.(lead.id, finalPhoneOnly ? '' : finalEmail, true, finalPhone);
    } catch (err) {
      setError(err?.message || 'Failed to reset password.');
    } finally {
      setSaving(false);
    }
  };

  const whatsappTargetPhone = credentials?.phone || phone || lead.phone;
  const whatsappUrl = credentials ? buildWhatsAppUrl(whatsappTargetPhone, getShareText(credentials)) : null;
  const headerTitle =
    mode === 'share'
      ? 'Credentials & Share'
      : mode === 'reset'
        ? 'Reset Password'
        : mode === 'loading'
          ? 'Checking Account...'
          : 'Create Direct Login';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-md w-full overflow-hidden border border-[#E5EDE8] shadow-2xl text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5EDE8]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-[#EBF5F0] text-[#0B3326] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#0B3326]">{headerTitle}</h3>
              <p className="text-[11px] text-[#566861] truncate max-w-[240px]">
                {lead.organisation_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#566861] hover:text-[#0B3326] hover:bg-[#F8FAF8] cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* LOADING */}
        {mode === 'loading' && (
          <div className="p-10 flex flex-col items-center justify-center gap-2.5 text-xs text-[#566861]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B3326]" />
            <span>Loading saved login status...</span>
          </div>
        )}

        {/* SHARE / VIEW SAVED CREDENTIALS */}
        {mode === 'share' && credentials && (
          <div className="p-6 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {infoNotice ? (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{infoNotice}</span>
              </div>
            ) : (
              <div className="text-center space-y-1">
                <div className="w-10 h-10 rounded-full bg-[#EBF5F0] text-[#10B981] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <p className="text-xs text-[#566861]">
                  Ready to copy and share with this partner anytime.
                </p>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-2 text-xs">
              {!credentials.isPhoneOnly && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[#566861] shrink-0">Email:</span>
                  <span className="font-mono font-bold text-[#0B3326] break-all text-right">{credentials.email}</span>
                </div>
              )}
              {(credentials.phone || credentials.isPhoneOnly) && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[#566861] shrink-0">Mobile Number:</span>
                  <span className="font-mono font-bold text-[#0B3326]">
                    {credentials.phone || cleanPhone10(lead.phone)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center gap-2">
                <span className="text-[#566861] shrink-0">Password:</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-[#0B3326]">
                    {showPassword ? credentials.password : '••••••••••'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1 rounded-md hover:bg-white text-[#566861] hover:text-[#0B3326] cursor-pointer"
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-[#566861] shrink-0">Login Method:</span>
                <span className="font-bold text-emerald-700">
                  {credentials.isPhoneOnly
                    ? 'Mobile Number Only'
                    : credentials.phone
                      ? 'Email or Mobile'
                      : 'Email'}
                </span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-[#566861] shrink-0">Role:</span>
                <span className="font-bold text-[#0B3326] capitalize">{credentials.role}</span>
              </div>
              {credentials.updatedAt && (
                <div className="flex justify-between items-center gap-2 pt-1.5 border-t border-[#E5EDE8]">
                  <span className="text-[#566861] text-[10px]">Issued / Updated:</span>
                  <span className="text-[10px] font-medium text-[#566861]">
                    {new Date(credentials.updatedAt).toLocaleString('en-IN')}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={handleCopyCredentials}
                className="w-full justify-center bg-[#0B3326] text-white cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 mr-1.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5 mr-1.5" />}
                {copied ? 'Copied!' : 'Copy Details'}
              </Button>
              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share WhatsApp</span>
                </a>
              ) : (
                <Button variant="outline" size="sm" onClick={onClose} className="w-full justify-center cursor-pointer">
                  Done
                </Button>
              )}
            </div>

            <p className="text-[10px] text-[#566861] bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              <strong>Admin-only temporary password.</strong> If the user changes their password via Forgot Password, click <strong>Reset Password</strong> below to issue a new one.
            </p>

            <div className="flex items-center justify-between pt-1 border-t border-[#E5EDE8]">
              <button
                type="button"
                onClick={() => {
                  setPassword(generatePassword());
                  setError('');
                  setInfoNotice('');
                  setMode('reset');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B3326] hover:text-emerald-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Password</span>
              </button>
              <Button variant="ghost" size="sm" onClick={onClose} className="cursor-pointer">
                Close
              </Button>
            </div>
          </div>
        )}

        {/* RESET PASSWORD */}
        {mode === 'reset' && (
          <form onSubmit={handleResetPassword} className="p-6 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {infoNotice && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoNotice}</span>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#14211D]">
                {loginType === 'phone' || (!email && phone) ? 'Account Mobile Number' : 'Account Email'}
              </label>
              <input
                type="text"
                readOnly
                value={email || phone}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 border border-[#E5EDE8] text-xs font-mono font-bold text-[#566861]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#14211D]">New Password *</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="flex-1 px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-mono font-bold text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
                <button
                  type="button"
                  onClick={() => setPassword(generatePassword())}
                  title="Generate new password"
                  className="px-3 rounded-xl border border-[#E5EDE8] bg-white text-[#566861] hover:text-[#0B3326] hover:bg-[#F8FAF8] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <p className="text-[11px] text-[#566861] bg-[#EBF5F0] border border-[#10B981]/30 rounded-xl px-3 py-2">
              Immediately updates this account&apos;s password and saves it for <strong>1-click Copy &amp; Share</strong>. The old password will stop working.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              {credentials ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setError('');
                    setInfoNotice('');
                    setMode('share');
                  }}
                >
                  Back
                </Button>
              ) : (
                <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="primary" size="sm" disabled={saving} className="bg-[#0B3326] text-white cursor-pointer">
                {saving ? 'Updating...' : 'Update & Share'}
              </Button>
            </div>
          </form>
        )}

        {/* CREATE NEW ACCOUNT */}
        {mode === 'create' && (
          <form onSubmit={handleCreate} className="p-6 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Login Method Toggle */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F2F6F4] border border-[#E5EDE8]">
              <button
                type="button"
                onClick={() => {
                  setLoginType('email');
                  setError('');
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  loginType === 'email'
                    ? 'bg-[#0B3326] text-white shadow-xs'
                    : 'text-[#566861] hover:text-[#0B3326]'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email + Phone</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginType('phone');
                  setError('');
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  loginType === 'phone'
                    ? 'bg-[#0B3326] text-white shadow-xs'
                    : 'text-[#566861] hover:text-[#0B3326]'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Phone Only</span>
              </button>
            </div>

            {loginType === 'email' ? (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#14211D]">Login Email *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="partner@company.com"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-medium text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#14211D]">
                    Mobile Number <span className="font-normal text-[#566861]">(optional — lets user log in with phone too)</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-mono font-bold text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#14211D]">Mobile Number (10 digits) *</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="e.g., 9666850240"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-mono font-bold text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
                <p className="text-[10px] text-[#566861]">
                  No email needed — user logs in using this 10-digit mobile number + password.
                </p>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold text-[#14211D]">Password *</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="flex-1 px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-mono font-bold text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
                <button
                  type="button"
                  onClick={() => setPassword(generatePassword())}
                  title="Generate new password"
                  className="px-3 rounded-xl border border-[#E5EDE8] bg-white text-[#566861] hover:text-[#0B3326] hover:bg-[#F8FAF8] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#14211D]">Platform Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-medium text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                >
                  <option value="farmer">Farmer / FPO</option>
                  <option value="buyer">Buyer / Trader</option>
                  <option value="processor">Food Processor</option>
                  <option value="transporter">Transporter</option>
                  <option value="warehouse">Warehouse</option>
                  <option value="financier">Financier</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[#14211D]">Initial KYC</label>
                <select
                  value={kycStatus}
                  onChange={(e) => setKycStatus(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs font-medium text-[#14211D] focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                >
                  <option value="pending">Pending Review</option>
                  <option value="verified">Verified</option>
                </select>
              </div>
            </div>

            <p className="text-[11px] text-[#566861] bg-[#EBF5F0] border border-[#10B981]/30 rounded-xl px-3 py-2">
              {loginType === 'phone' ? (
                <>
                  <strong>Phone-only login:</strong> User signs in immediately using their <strong>10-digit mobile number + password</strong>. Saved for quick <strong>Copy &amp; Share</strong>.
                </>
              ) : (
                <>
                  Email verification is <strong>skipped automatically</strong>. If a mobile number is entered, the user can sign in with <strong>either Email or Mobile Number</strong>.
                </>
              )}
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving} className="bg-[#0B3326] text-white cursor-pointer">
                {saving ? 'Creating...' : 'Create Login'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
