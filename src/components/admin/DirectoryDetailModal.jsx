import React, { useState, useEffect } from 'react';
import { X, Pencil, Save, Globe, Phone, Mail, MapPin, Building2, CheckCircle2 } from 'lucide-react';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import { supabase } from '../../lib/supabase';
import { toast } from '../../context/ToastContext';

export default function DirectoryDetailModal({ isOpen, onClose, item, isWarehouse, tableName = 'directory_leads', onUpdated }) {
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});

  useEffect(() => {
    if (item) {
      setForm({ ...item });
      setIsEditing(false);
    }
  }, [item, isOpen]);

  if (!isOpen || !item) return null;

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (isWarehouse) {
        const payload = {
          name: form.name || '',
          operator_name: form.operator_name || null,
          state: form.state || null,
          district: form.district || null,
          address: form.address || null,
          capacity_total: form.capacity_total !== '' && form.capacity_total !== null ? Number(form.capacity_total) : 0,
          unit: form.unit || 'MT',
          is_cold_storage: Boolean(form.is_cold_storage),
          remarks: form.remarks || null,
        };
        const { error } = await supabase.from('warehouses').update(payload).eq('id', item.id);
        if (error) throw error;
        toast.success('Warehouse details updated');
        onUpdated?.({ ...item, ...payload }, true);
      } else {
        const payload = {
          organisation_name: form.organisation_name || '',
          agrowlink_role: form.agrowlink_role || 'Seller',
          category: form.category || null,
          priority: form.priority || null,
          state: form.state || null,
          district: form.district || null,
          address: form.address || null,
          commodities: form.commodities || null,
          registration_number: form.registration_number || null,
          contact_name: form.contact_name || null,
          phone: form.phone || null,
          email: form.email || null,
          logo_url: form.logo_url || null,
          onboarding_status: form.onboarding_status || 'directory',
        };
        const { error } = await supabase.from(tableName).update(payload).eq('id', item.id);
        if (error) throw error;
        toast.success('Organisation details updated');
        onUpdated?.({ ...item, ...payload }, false);
      }
      setIsEditing(false);
    } catch (err) {
      console.error('Update failed:', err);
      toast.error(err.message || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  const title = isWarehouse ? item.name : item.organisation_name;

  const renderField = (label, field, { type = 'text', options = null, fullWidth = false, isLink = false } = {}) => {
    const value = isEditing ? (form[field] ?? '') : (item[field] ?? '');
    return (
      <div className={fullWidth ? 'sm:col-span-2' : ''}>
        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#566861] mb-1">
          {label}
        </label>
        {isEditing ? (
          type === 'textarea' ? (
            <textarea
              rows={2}
              value={value}
              onChange={(e) => handleChange(field, e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#CBD7D0] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 bg-white text-[#14211D]"
            />
          ) : type === 'select' && options ? (
            <select
              value={value}
              onChange={(e) => handleChange(field, e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#CBD7D0] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 bg-white text-[#14211D]"
            >
              {options.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          ) : type === 'boolean' ? (
            <select
              value={value ? 'true' : 'false'}
              onChange={(e) => handleChange(field, e.target.value === 'true')}
              className="w-full px-3 py-2 text-sm border border-[#CBD7D0] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 bg-white text-[#14211D]"
            >
              <option value="false">Dry Storage</option>
              <option value="true">Cold Storage</option>
            </select>
          ) : (
            <input
              type={type}
              value={value}
              onChange={(e) => handleChange(field, e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#CBD7D0] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 bg-white text-[#14211D]"
            />
          )
        ) : (
          <div className="text-sm font-medium text-[#14211D] bg-[#F8FAF8] border border-[#E5EDE8] rounded-lg px-3 py-2 min-h-[38px] flex items-center break-words">
            {type === 'boolean' ? (
              value ? 'Cold Storage' : 'Dry Storage'
            ) : isLink && value ? (
              <a
                href={String(value).startsWith('http') ? value : `https://${value}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 hover:underline flex items-center gap-1.5 break-all"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                {value}
              </a>
            ) : (
              value || <span className="text-[#8FA39B] italic">Not provided</span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-[#DCE5DF] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 bg-[#0B3326] text-white">
          <div className="flex items-center gap-3 min-w-0">
            {!isWarehouse && item.logo_url ? (
              <img
                src={item.logo_url}
                alt={title}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                className="w-11 h-11 rounded-xl object-contain bg-white p-1 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5 text-emerald-200" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate">{title}</h2>
              <div className="flex items-center gap-2 text-xs text-emerald-100/90 mt-0.5 flex-wrap">
                <span className="font-mono">{item.id}</span>
                <span>•</span>
                <Badge variant="emerald" size="xs">
                  {isWarehouse ? 'Warehouse' : (item.agrowlink_role || 'Directory')}
                </Badge>
                {!isWarehouse && item.onboarding_status && (
                  <Badge
                    variant={item.onboarding_status === 'onboarded' ? 'emerald' : item.onboarding_status === 'contacted' ? 'amber' : 'secondary'}
                    size="xs"
                  >
                    {item.onboarding_status}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isEditing && (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/15 text-white/80 hover:text-white transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4">
          {isWarehouse ? (
            <>
              {renderField('Facility Name', 'name', { fullWidth: true })}
              {renderField('Operator Name', 'operator_name')}
              {renderField('Storage Type', 'is_cold_storage', { type: 'boolean' })}
              {renderField('State', 'state')}
              {renderField('District', 'district')}
              {renderField('Total Capacity', 'capacity_total', { type: 'number' })}
              {renderField('Unit', 'unit')}
              {renderField('Full Address', 'address', { type: 'textarea', fullWidth: true })}
              {renderField('Remarks', 'remarks', { type: 'textarea', fullWidth: true })}
            </>
          ) : (
            <>
              {renderField('Organisation Name', 'organisation_name', { fullWidth: true })}
              {renderField('AgrowLink Role', 'agrowlink_role', {
                type: 'select',
                options: (() => {
                  const base = [
                    { value: 'Seller', label: 'Seller / FPO' },
                    { value: 'Buyer', label: 'Buyer / Trader' },
                    { value: 'Financier', label: 'Financier' },
                    { value: 'Transporter', label: 'Transporter' },
                    { value: 'Partner / referrer (no platform role)', label: 'Partner / Referrer (Excluded)' },
                  ];
                  const cur = form.agrowlink_role;
                  if (cur && !base.some((o) => o.value === cur)) {
                    base.push({ value: cur, label: cur });
                  }
                  return base;
                })(),
              })}
              {renderField('Category', 'category')}
              {renderField('Priority', 'priority', {
                type: 'select',
                options: [
                  { value: '', label: 'None' },
                  { value: 'High', label: 'High' },
                  { value: 'Medium', label: 'Medium' },
                  { value: 'Low', label: 'Low' },
                ],
              })}
              {renderField('Onboarding Status', 'onboarding_status', {
                type: 'select',
                options: [
                  { value: 'directory', label: 'Directory' },
                  { value: 'contacted', label: 'Contacted' },
                  { value: 'onboarded', label: 'Onboarded' },
                ],
              })}
              {renderField('State', 'state')}
              {renderField('District', 'district')}
              {renderField('Full Address', 'address', { type: 'textarea', fullWidth: true })}
              {renderField('Commodities / Services', 'commodities', { fullWidth: true })}
              {renderField('Registration Number', 'registration_number')}
              {renderField('Contact Person', 'contact_name')}
              {renderField('Phone Number', 'phone')}
              {renderField('Email Address', 'email')}
              {renderField('Logo URL', 'logo_url', { isLink: true })}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#F8FAF8] border-t border-[#E5EDE8] flex items-center justify-end gap-2">
          {isEditing ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setForm({ ...item });
                  setIsEditing(false);
                }}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSave}
                disabled={saving}
                className="bg-[#0B3326] text-white"
              >
                <Save className="w-3.5 h-3.5 mr-1.5" />
                {saving ? 'Saving...' : 'Save Changes'}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
