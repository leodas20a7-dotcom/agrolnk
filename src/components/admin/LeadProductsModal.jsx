import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Package,
  Plus,
  Pencil,
  Trash2,
  Upload,
  Loader2,
  AlertCircle,
  Save,
  Image as ImageIcon,
} from 'lucide-react';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import { supabase } from '../../lib/supabase';
import { uploadProduceImage } from '../../utils/imageUpload';
import { toast } from '../../context/ToastContext';

const UNIT_OPTIONS = ['Quintal', 'kg', 'Ton', 'Bag', 'Crate', 'Piece'];
const BAG_WEIGHT_PRESETS = [25, 40, 50, 60, 75, 100];
const MAX_IMAGES = 4;

const EMPTY_FORM = {
  product_name: '',
  variety: '',
  price: '',
  price_unit: 'Quintal',
  volume: '',
  volume_unit: 'Quintal',
  bag_weight_kg: '50',
  image_urls: [],
  notes: '',
};

function parseUnitString(rawUnit) {
  const s = String(rawUnit || 'Quintal').trim();
  const bagMatch = s.match(/^bag(?:\s*\(\s*(\d+(?:\.\d+)?)\s*kg\s*\))?$/i);
  if (bagMatch) {
    return { baseUnit: 'Bag', bagWeightKg: bagMatch[1] || '' };
  }
  return { baseUnit: s || 'Quintal', bagWeightKg: '' };
}

function formatUnitWithBagWeight(baseUnit, bagWeightKg) {
  if (baseUnit === 'Bag') {
    const kg = Number(bagWeightKg);
    if (!Number.isNaN(kg) && kg > 0) {
      return `Bag (${kg} kg)`;
    }
    return 'Bag';
  }
  return baseUnit || 'Quintal';
}

function getPriceEquivalentText(priceVal, priceUnitStr) {
  const p = Number(priceVal);
  if (priceVal === '' || priceVal === null || priceVal === undefined || Number.isNaN(p) || p <= 0) {
    return null;
  }
  const parsed = parseUnitString(priceUnitStr);
  if (parsed.baseUnit !== 'Bag') return null;
  const kg = Number(parsed.bagWeightKg);
  if (Number.isNaN(kg) || kg <= 0) return null;
  const perKg = p / kg;
  const perQtl = perKg * 100;
  return `≈ ₹${perKg.toLocaleString('en-IN', { maximumFractionDigits: 2 })}/kg • ₹${Math.round(perQtl).toLocaleString('en-IN')}/Qtl`;
}

function getVolumeEquivalentText(volumeVal, volumeUnitStr) {
  const v = Number(volumeVal);
  if (volumeVal === '' || volumeVal === null || volumeVal === undefined || Number.isNaN(v) || v <= 0) {
    return null;
  }
  const parsed = parseUnitString(volumeUnitStr);
  if (parsed.baseUnit !== 'Bag') return null;
  const kg = Number(parsed.bagWeightKg);
  if (Number.isNaN(kg) || kg <= 0) return null;
  const totalKg = v * kg;
  const totalQtl = totalKg / 100;
  return `Total: ${totalKg.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg (${totalQtl.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Qtl)`;
}

export default function LeadProductsModal({ isOpen, lead, currentUser, onClose, onCountChange }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [error, setError] = useState('');

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteProd, setConfirmDeleteProd] = useState(null);
  const [previewImg, setPreviewImg] = useState(null);
  const fileInputRef = useRef(null);

  const previewObjectRef = useRef(0);

  const loadProducts = async (targetLeadId, reqId) => {
    if (!targetLeadId) return;
    setLoading(true);
    setError('');
    setTableMissing(false);
    try {
      const { data, error: fetchErr } = await supabase
        .from('directory_lead_products')
        .select('*')
        .eq('lead_id', targetLeadId)
        .order('created_at', { ascending: false });

      if (reqId !== previewObjectRef.current) return;

      if (fetchErr) {
        if (
          fetchErr.code === '42P01' ||
          fetchErr.code === 'PGRST205' ||
          String(fetchErr.message || '').toLowerCase().includes('directory_lead_products')
        ) {
          setTableMissing(true);
          setProducts([]);
          return;
        }
        throw fetchErr;
      }

      const list = Array.isArray(data) ? data : [];
      setProducts(list);
      onCountChange?.(targetLeadId, list.length);
    } catch (err) {
      if (reqId !== previewObjectRef.current) return;
      setError(err?.message || 'Failed to load draft products.');
    } finally {
      if (reqId === previewObjectRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (isOpen && lead?.id) {
      const reqId = ++previewObjectRef.current;
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      setPreviewImg(null);
      setError('');
      setUploading(false);
      setSaving(false);
      setDeletingId(null);
      setConfirmDeleteProd(null);
      loadProducts(lead.id, reqId);
    }
    return () => {
      previewObjectRef.current += 1;
    };
  }, [isOpen, lead?.id]);

  if (!isOpen || !lead) return null;

  const openAddForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError('');
    setShowForm(true);
  };

  const openEditForm = (prod) => {
    const parsedPrice = parseUnitString(prod.price_unit);
    const parsedVol = parseUnitString(prod.volume_unit);
    const resolvedBagKg = parsedPrice.bagWeightKg || parsedVol.bagWeightKg || '50';
    setEditingId(prod.id);
    setForm({
      product_name: prod.product_name || '',
      variety: prod.variety || '',
      price: prod.price !== null && prod.price !== undefined ? String(prod.price) : '',
      price_unit: parsedPrice.baseUnit,
      volume: prod.volume !== null && prod.volume !== undefined ? String(prod.volume) : '',
      volume_unit: parsedVol.baseUnit,
      bag_weight_kg: resolvedBagKg,
      image_urls: Array.isArray(prod.image_urls) ? prod.image_urls : [],
      notes: prod.notes || '',
    });
    setError('');
    setShowForm(true);
  };

  const handleImagePick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    const remaining = MAX_IMAGES - form.image_urls.length;
    if (remaining <= 0) {
      toast.error(`Maximum ${MAX_IMAGES} photos per product.`);
      return;
    }

    const batch = files.slice(0, remaining);
    setUploading(true);
    setError('');
    try {
      const uploaded = [];
      for (const file of batch) {
        if (!file.type.startsWith('image/')) {
          toast.error(`"${file.name}" is not an image file.`);
          continue;
        }
        const url = await uploadProduceImage(file, 'listings');
        if (url) uploaded.push(url);
      }
      if (uploaded.length > 0) {
        setForm((prev) => ({ ...prev, image_urls: [...prev.image_urls, ...uploaded] }));
      }
    } catch (err) {
      setError(err?.message || 'Failed to upload image.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = (idx) => {
    setForm((prev) => ({
      ...prev,
      image_urls: prev.image_urls.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');

    const cleanName = form.product_name.trim();
    if (!cleanName) {
      setError('Please enter a product name.');
      return;
    }

    const priceVal = form.price.trim() === '' ? null : Number(form.price);
    if (priceVal !== null && (Number.isNaN(priceVal) || priceVal < 0)) {
      setError('Price must be a valid non-negative number.');
      return;
    }

    const volumeVal = form.volume.trim() === '' ? null : Number(form.volume);
    if (volumeVal !== null && (Number.isNaN(volumeVal) || volumeVal < 0)) {
      setError('Volume must be a valid non-negative number (or leave blank if unknown).');
      return;
    }

    const usesBag = form.price_unit === 'Bag' || form.volume_unit === 'Bag';
    const bagKgVal = Number(form.bag_weight_kg);
    if (usesBag && (String(form.bag_weight_kg || '').trim() === '' || Number.isNaN(bagKgVal) || bagKgVal <= 0)) {
      setError('Please enter how many kg equal 1 Bag (e.g., 50 or 75).');
      return;
    }

    setSaving(true);
    try {
      const finalPriceUnit = formatUnitWithBagWeight(form.price_unit, form.bag_weight_kg);
      const finalVolumeUnit = formatUnitWithBagWeight(form.volume_unit, form.bag_weight_kg);
      const payload = {
        lead_id: lead.id,
        product_name: cleanName,
        variety: form.variety.trim() || null,
        price: priceVal,
        price_unit: finalPriceUnit,
        volume: volumeVal,
        volume_unit: finalVolumeUnit,
        image_urls: form.image_urls,
        notes: form.notes.trim() || null,
        updated_at: new Date().toISOString(),
      };

      if (editingId) {
        const { data, error: updErr } = await supabase
          .from('directory_lead_products')
          .update(payload)
          .eq('id', editingId)
          .select('*')
          .single();
        if (updErr) throw updErr;
        setProducts((prev) => prev.map((p) => (p.id === editingId ? data : p)));
        toast.success('Draft product updated.');
      } else {
        const { data, error: insErr } = await supabase
          .from('directory_lead_products')
          .insert({
            ...payload,
            status: 'draft',
            created_by: currentUser?.id || null,
          })
          .select('*')
          .single();
        if (insErr) throw insErr;
        const nextList = [data, ...products];
        setProducts(nextList);
        onCountChange?.(lead.id, nextList.length);
        toast.success('Draft product saved.');
      }

      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (err) {
      setError(err?.message || 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDeleteProd?.id) return;
    const prodId = confirmDeleteProd.id;
    setDeletingId(prodId);
    setError('');
    try {
      const { error: delErr } = await supabase
        .from('directory_lead_products')
        .delete()
        .eq('id', prodId);
      if (delErr) throw delErr;
      const nextList = products.filter((p) => p.id !== prodId);
      setProducts(nextList);
      onCountChange?.(lead.id, nextList.length);
      setConfirmDeleteProd(null);
      toast.success('Draft product removed.');
    } catch (err) {
      const msg = err?.message || 'Failed to delete product.';
      setError(msg);
      toast.error(msg);
      setConfirmDeleteProd(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-2xs p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-[#DCE5DF] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 px-6 py-4 bg-[#0B3326] text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5 text-emerald-200" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">Onboarding Draft Products</h2>
              <p className="text-[11px] text-emerald-100/90 truncate">
                {lead.organisation_name} • {lead.id}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white/80 hover:text-white cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
          <div className="p-3 rounded-xl bg-[#EBF5F0] border border-[#10B981]/30 text-[11px] text-[#0B3326]">
            Saved strictly as <strong>onboarding drafts</strong> — not shown on the live Marketplace until KYC is verified and you publish them. Leave <strong>Volume blank</strong> if the seller hasn&apos;t shared stock quantity yet.
          </div>

          {tableMissing && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <strong>Setup needed:</strong> Run{' '}
                <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">
                  supabase/create_directory_lead_products.sql
                </code>{' '}
                in Supabase SQL Editor first to enable saving draft products.
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Add / Edit Form */}
          {showForm && (
            <form
              onSubmit={handleSave}
              className="p-4 rounded-2xl bg-[#F8FAF8] border border-[#DCE5DF] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B3326]">
                  {editingId ? 'Edit Draft Product' : 'Add Draft Product'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                    setForm(EMPTY_FORM);
                  }}
                  className="text-[11px] font-semibold text-[#566861] hover:text-[#0B3326] cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#14211D] mb-1">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.product_name}
                    onChange={(e) => setForm((p) => ({ ...p, product_name: e.target.value }))}
                    placeholder="e.g., Red Gram / Turmeric / Cashew"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#14211D] mb-1">
                    Variety / Grade <span className="font-normal text-[#566861]">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={form.variety}
                    onChange={(e) => setForm((p) => ({ ...p, variety: e.target.value }))}
                    placeholder="e.g., Grade A, Salem Gold"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#14211D] mb-1">
                    Price (₹) <span className="font-normal text-[#566861]">(optional)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={form.price}
                      onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                      placeholder="e.g., 10500"
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    <select
                      value={form.price_unit}
                      onChange={(e) => setForm((p) => ({ ...p, price_unit: e.target.value }))}
                      className="w-28 px-2 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D]"
                    >
                      {UNIT_OPTIONS.map((u) => (
                        <option key={u} value={u}>/{u}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#14211D] mb-1">
                    Available Volume <span className="font-normal text-[#566861]">(leave empty if unknown)</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={form.volume}
                      onChange={(e) => setForm((p) => ({ ...p, volume: e.target.value }))}
                      placeholder="Optional"
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    <select
                      value={form.volume_unit}
                      onChange={(e) => setForm((p) => ({ ...p, volume_unit: e.target.value }))}
                      className="w-28 px-2 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D]"
                    >
                      {UNIT_OPTIONS.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Dynamic Bag Weight Input + Live Conversion Preview */}
              {(form.price_unit === 'Bag' || form.volume_unit === 'Bag') && (() => {
                const livePriceUnit = formatUnitWithBagWeight(form.price_unit, form.bag_weight_kg);
                const liveVolUnit = formatUnitWithBagWeight(form.volume_unit, form.bag_weight_kg);
                const priceEq = getPriceEquivalentText(form.price, livePriceUnit);
                const volEq = getVolumeEquivalentText(form.volume, liveVolUnit);
                return (
                  <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-amber-900">
                        1 Bag is equal to how many kg? *
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0.1"
                          step="any"
                          value={form.bag_weight_kg}
                          onChange={(e) => setForm((p) => ({ ...p, bag_weight_kg: e.target.value }))}
                          placeholder="e.g., 75"
                          className="w-20 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-bold text-[#14211D] text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="text-xs font-bold text-amber-900">kg</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-amber-800/80 mr-0.5">Quick select:</span>
                      {BAG_WEIGHT_PRESETS.map((kg) => {
                        const active = Number(form.bag_weight_kg) === kg;
                        return (
                          <button
                            key={kg}
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, bag_weight_kg: String(kg) }))}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#0B3326] text-white border-[#0B3326]'
                                : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                            }`}
                          >
                            {kg} kg
                          </button>
                        );
                      })}
                    </div>

                    {(priceEq || volEq) && (
                      <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-[#0B3326]">
                        {priceEq && <span>{priceEq}</span>}
                        {volEq && <span>{volEq}</span>}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Photo Upload */}
              <div>
                <label className="block text-[11px] font-bold text-[#14211D] mb-1.5">
                  Product Photos <span className="font-normal text-[#566861]">(max {MAX_IMAGES})</span>
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  {form.image_urls.map((url, idx) => (
                    <div
                      key={`${url.slice(0, 24)}-${idx}`}
                      className="relative w-16 h-16 rounded-xl overflow-hidden border border-[#CBD7D0] bg-white shrink-0"
                    >
                      <img src={url} alt={`Product ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(idx)}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-red-600 cursor-pointer"
                        aria-label="Remove image"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {form.image_urls.length < MAX_IMAGES && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-16 h-16 rounded-xl border-2 border-dashed border-[#CBD7D0] hover:border-emerald-600 bg-white flex flex-col items-center justify-center gap-1 text-[#566861] hover:text-emerald-700 cursor-pointer transition-colors disabled:opacity-60"
                    >
                      {uploading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <Upload className="w-4 h-4" />
                          <span className="text-[9px] font-bold">Upload</span>
                        </>
                      )}
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handleImagePick}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#14211D] mb-1">
                  Notes <span className="font-normal text-[#566861]">(optional — harvest timing, MOQ, packaging)</span>
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="e.g., Fresh harvest, 50kg jute bags, volume confirmed on call"
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD7D0] bg-white text-xs text-[#14211D] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                    setForm(EMPTY_FORM);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={saving || uploading}
                  className="bg-[#0B3326] text-white cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 mr-1.5" />
                  {saving ? 'Saving...' : editingId ? 'Update Draft' : 'Save Draft'}
                </Button>
              </div>
            </form>
          )}

          {/* Saved Product List */}
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#566861]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading draft products...</span>
            </div>
          ) : products.length === 0 && !showForm && !tableMissing ? (
            <div className="py-10 text-center space-y-2 border border-dashed border-[#DCE5DF] rounded-2xl bg-[#F8FAF8]/60">
              <ImageIcon className="w-8 h-8 text-[#8FA39B] mx-auto" />
              <p className="text-xs font-semibold text-[#566861]">
                No draft products saved for this organisation yet.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={openAddForm}
                className="bg-[#0B3326] text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add First Product
              </Button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {products.map((prod) => (
                <div
                  key={prod.id}
                  className="p-3.5 rounded-2xl bg-white border border-[#E5EDE8] hover:border-[#CBD7D0] transition-colors flex flex-col sm:flex-row gap-3 justify-between"
                >
                  <div className="flex gap-3 min-w-0">
                    {Array.isArray(prod.image_urls) && prod.image_urls.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(prod.image_urls[0])}
                        className="w-16 h-16 rounded-xl overflow-hidden border border-[#E5EDE8] shrink-0 cursor-pointer hover:opacity-90"
                        title="Click to enlarge"
                      >
                        <img
                          src={prod.image_urls[0]}
                          alt={prod.product_name}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-[#F8FAF8] border border-[#E5EDE8] flex items-center justify-center shrink-0 text-[#8FA39B]">
                        <ImageIcon className="w-5 h-5" />
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-[#0B3326] truncate">
                          {prod.product_name}
                        </h4>
                        {prod.variety && (
                          <span className="text-[11px] text-[#566861] font-medium">
                            ({prod.variety})
                          </span>
                        )}
                        <Badge
                          variant={prod.status === 'published' ? 'emerald' : 'secondary'}
                          size="xs"
                        >
                          {prod.status === 'published' ? 'Published' : 'Draft'}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-3 flex-wrap text-xs">
                        <span className="font-bold text-[#14211D]">
                          {prod.price !== null && prod.price !== undefined
                            ? `₹${Number(prod.price).toLocaleString('en-IN')} / ${prod.price_unit || 'Quintal'}`
                            : 'Price pending'}
                        </span>
                        <span className="text-[#CBD7D0]">•</span>
                        {prod.volume !== null && prod.volume !== undefined ? (
                          <span className="text-[#0B3326] font-semibold">
                            {Number(prod.volume).toLocaleString('en-IN')} {prod.volume_unit || 'Quintal'}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                            Volume pending
                          </span>
                        )}
                      </div>

                      {(() => {
                        const eqPrice = getPriceEquivalentText(prod.price, prod.price_unit);
                        const eqVol = getVolumeEquivalentText(prod.volume, prod.volume_unit);
                        if (!eqPrice && !eqVol) return null;
                        return (
                          <div className="flex items-center gap-x-3 gap-y-0.5 flex-wrap text-[10px] font-semibold text-emerald-800">
                            {eqPrice && <span>{eqPrice}</span>}
                            {eqVol && <span>{eqVol}</span>}
                          </div>
                        );
                      })()}

                      {prod.notes && (
                        <p className="text-[11px] text-[#566861] line-clamp-2">{prod.notes}</p>
                      )}

                      {Array.isArray(prod.image_urls) && prod.image_urls.length > 1 && (
                        <div className="flex items-center gap-1.5 pt-1">
                          {prod.image_urls.map((url, idx) => (
                            <button
                              key={`${prod.id}-img-${idx}`}
                              type="button"
                              onClick={() => setPreviewImg(url)}
                              className="w-8 h-8 rounded-md overflow-hidden border border-[#E5EDE8] cursor-pointer hover:border-emerald-600"
                            >
                              <img src={url} alt="" className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-end gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditForm(prod)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE5DF] text-[11px] font-bold text-[#0B3326] hover:bg-[#F2FBF6] cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === prod.id}
                      onClick={() => setConfirmDeleteProd(prod)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-[11px] font-bold text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      {deletingId === prod.id ? '...' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="shrink-0 px-6 py-3.5 bg-[#F8FAF8] border-t border-[#E5EDE8] flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#566861]">
            {products.length} {products.length === 1 ? 'product' : 'products'} saved
          </span>
          <div className="flex items-center gap-2">
            {!showForm && !tableMissing && (
              <Button
                variant="primary"
                size="sm"
                onClick={openAddForm}
                className="bg-[#0B3326] text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Product
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={onClose} className="cursor-pointer">
              Close
            </Button>
          </div>
        </div>
      </div>

      {/* Custom Delete Confirmation Popup */}
      {confirmDeleteProd && (
        <div
          className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-2xs flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            if (!deletingId) setConfirmDeleteProd(null);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-[#DCE5DF] w-full max-w-sm p-6 space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-extrabold text-[#0B3326]">Delete Draft Product?</h3>
              <p className="text-xs text-[#566861] leading-relaxed">
                Are you sure you want to remove{' '}
                <strong className="text-[#14211D]">&ldquo;{confirmDeleteProd.product_name}&rdquo;</strong>
                ? This draft and its attached photos will be deleted from this lead.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDeleteProd(null)}
                className="flex-1 justify-center cursor-pointer"
              >
                Cancel
              </Button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleDeleteConfirmed}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
              >
                {deletingId ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full image preview overlay */}
      {previewImg && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setPreviewImg(null);
          }}
        >
          <button
            type="button"
            onClick={() => setPreviewImg(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImg}
            alt="Product preview"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
