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
      if (body?.error) return body.error;
    }
  } catch {
    // ignore JSON parse failure
  }
  return fnError.message || fallback;
}

export default function CreateLeadLoginModal({ isOpen, lead, onClose, onCreated }) {
  // mode: 'loading' | 'create' | 'share' | 'reset'
  const [mode, setMode] = useState('create');
  const [email, setEmail] = useState('');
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
    const cleanLeadEmail = (lead.email || '').trim().toLowerCase();
    setEmail(cleanLeadEmail);
    setPassword(generatePassword());
    setRole(mapDirectoryRole(lead.agrowlink_role));
    setKycStatus('pending');
    setShowPassword(true);
    setError('');
    setInfoNotice('');
    setCredentials(null);
    setCopied(false);

    // Check if credentials already exist for this lead/email
    const isLikelyExisting = lead.onboarding_status === 'onboarded' || Boolean(cleanLeadEmail);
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
            email: cleanLeadEmail,
          },
        });
        if (!active) return;
        if (fnError) {
          // Edge function may not be redeployed yet — fall back smoothly
          setMode('create');
          return;
        }

        if (data?.found && data?.password) {
          setCredentials({
            email: data.email || cleanLeadEmail,
            password: data.password,
            role: data.role || mapDirectoryRole(lead.agrowlink_role),
            kycStatus: data.kycStatus || 'pending',
            updatedAt: data.updatedAt || null,
          });
          setEmail(data.email || cleanLeadEmail);
          setMode('share');
        } else if (data?.accountExists) {
          setEmail(data.email || cleanLeadEmail);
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
    return [
      `AgrowLink Login Credentials`,
      `Organisation: ${lead.organisation_name || ''}`,
      `Website: https://agrowlink.in`,
      `Email: ${creds.email}`,
      `Password: ${creds.password}`,
      `Role: ${creds.role}`,
      `(No email verification needed — you can log in directly.)`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleCopyCredentials = async () => {
    if (!credentials) return;
    try {
      await navigator.clipboard.writeText(getShareText(credentials));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not copy automatically. Please copy the email and password manually.');
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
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
          leadId: lead.id,
          email: cleanEmail,
          password,
          name: lead.contact_name || lead.contact_person || lead.organisation_name || 'AgrowLink Partner',
          phone: lead.phone || '',
          companyName: lead.organisation_name || '',
          state: lead.state || '',
          district: lead.district || '',
          address: lead.address || '',
          role,
          kycStatus,
        },
      });

      if (fnError) {
        const msg = await extractFunctionError(fnError, 'Could not create login account.');
        if (msg.toLowerCase().includes('already exists')) {
          setEmail(cleanEmail);
          setInfoNotice('This email already has a login account. Set a new password below to reset and share.');
          setMode('reset');
          return;
        }
        throw new Error(msg);
      }
      if (data?.error) {
        if (data.code === 'EMAIL_EXISTS' || data.error.toLowerCase().includes('already exists')) {
          setEmail(cleanEmail);
          setInfoNotice('This email already has a login account. Set a new password below to reset and share.');
          setMode('reset');
          return;
        }
        throw new Error(data.error);
      }

      setCredentials({
        email: cleanEmail,
        password,
        role,
        kycStatus,
        updatedAt: data?.updatedAt || new Date().toISOString(),
      });
      setInfoNotice(
        data?.savedForShare === false
          ? 'Login created! Run the admin_issued_credentials SQL in Supabase to save passwords for future viewing.'
          : 'Login created and saved! Email is auto-confirmed — ready to share.'
      );
      setMode('share');
      if (onCreated) onCreated(lead.id, cleanEmail, false);
    } catch (err) {
      setError(err?.message || 'Failed to create login. Make sure the admin-create-user Edge Function is deployed.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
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
          password,
          role,
        },
      });

      if (fnError) {
        throw new Error(await extractFunctionError(fnError, 'Could not reset password.'));
      }
      if (data?.error) {
        throw new Error(data.error);
      }

      setCredentials({
        email: data?.email || cleanEmail,
        password,
        role: data?.role || role,
        kycStatus: data?.kycStatus || kycStatus,
        updatedAt: data?.updatedAt || new Date().toISOString(),
      });
      setInfoNotice(
        data?.savedForShare === false
          ? 'Password updated! Run the admin_issued_credentials SQL in Supabase to save it for future viewing.'
          : 'Password updated and saved! You can copy & share it anytime.'
      );
      setMode('share');
      if (onCreated) onCreated(lead.id, cleanEmail, true);
    } catch (err) {
      setError(err?.message || 'Failed to reset password.');
    } finally {
      setSaving(false);
    }
  };

  const whatsappUrl = credentials ? buildWhatsAppUrl(lead.phone, getShareText(credentials)) : null;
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
              <div className="flex justify-between items-center gap-2">
                <span className="text-[#566861] shrink-0">Email:</span>
                <span className="font-mono font-bold text-[#0B3326] break-all text-right">{credentials.email}</span>
              </div>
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
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onClose}
                  className="w-full justify-center cursor-pointer"
                >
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
              <label className="text-xs font-bold text-[#14211D]">Account Email</label>
              <input
                type="email"
                readOnly
                value={email}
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
              Email verification will be <strong>skipped automatically</strong>, the lead will be marked <strong>Onboarded</strong>, and credentials will be saved for quick <strong>Copy &amp; Share</strong>.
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
