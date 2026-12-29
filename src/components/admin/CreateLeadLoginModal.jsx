import React, { useState, useEffect } from 'react';
import { X, KeyRound, Copy, Check, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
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

export default function CreateLeadLoginModal({ isOpen, lead, onClose, onCreated }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('farmer');
  const [kycStatus, setKycStatus] = useState('pending');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createdResult, setCreatedResult] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen && lead) {
      setEmail((lead.email || '').trim().toLowerCase());
      setPassword(generatePassword());
      setRole(mapDirectoryRole(lead.agrowlink_role));
      setKycStatus('pending');
      setError('');
      setCreatedResult(null);
      setCopied(false);
    }
  }, [isOpen, lead]);

  if (!isOpen || !lead) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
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
        throw new Error(fnError.message || 'Could not create login account.');
      }
      if (data?.error) {
        throw new Error(data.error);
      }

      setCreatedResult({
        email: cleanEmail,
        password,
        role,
        kycStatus,
      });
      if (onCreated) onCreated(lead.id, cleanEmail);
    } catch (err) {
      setError(err?.message || 'Failed to create login. Make sure the admin-create-user Edge Function is deployed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!createdResult) return;
    const text = [
      `AgrowLink Login Credentials`,
      `Website: https://agrowlink.in`,
      `Email: ${createdResult.email}`,
      `Password: ${createdResult.password}`,
      `Role: ${createdResult.role}`,
      `(No email verification needed — you can log in directly.)`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full overflow-hidden border border-[#E5EDE8] shadow-2xl text-left">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5EDE8]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#EBF5F0] text-[#0B3326]">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B3326]">Create Direct Login</h3>
              <p className="text-[11px] text-[#566861] truncate max-w-[240px]">
                {lead.organisation_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#566861] hover:text-[#0B3326] hover:bg-[#F8FAF8] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {createdResult ? (
          <div className="p-6 space-y-4">
            <div className="text-center space-y-1.5">
              <div className="w-11 h-11 rounded-full bg-[#EBF5F0] text-[#10B981] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h4 className="text-base font-bold text-[#0B3326]">Login Created!</h4>
              <p className="text-xs text-[#566861]">
                Email is auto-confirmed — user can log in immediately without email verification.
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#566861]">Email:</span>
                <span className="font-mono font-bold text-[#0B3326] break-all">{createdResult.email}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#566861]">Password:</span>
                <span className="font-mono font-bold text-[#0B3326]">{createdResult.password}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#566861]">Role:</span>
                <span className="font-bold text-[#0B3326] capitalize">{createdResult.role}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#566861]">KYC Status:</span>
                <span className="font-bold text-[#0B3326] capitalize">{createdResult.kycStatus}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={handleCopyCredentials} className="cursor-pointer">
                {copied ? <Check className="w-3.5 h-3.5 mr-1 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                {copied ? 'Copied!' : 'Copy Login Details'}
              </Button>
              <Button variant="primary" size="sm" onClick={onClose} className="cursor-pointer">
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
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
              Email verification will be <strong>skipped automatically</strong> so this partner can log in immediately and the directory record will be marked <strong>Onboarded</strong>.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving} className="cursor-pointer">
                {saving ? 'Creating...' : 'Create Login'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
