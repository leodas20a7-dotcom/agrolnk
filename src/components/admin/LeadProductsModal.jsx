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

const UNIT_OPTIONS = ['Quintal', 'kg', 'Ton', 'Bag (50kg)', 'Crate', 'Piece'];
const MAX_IMAGES = 4;

const EMPTY_FORM = {
  product_name: '',
  variety: '',
  price: '',
  price_unit: 'Quintal',
  volume: '',
  volume_unit: 'Quintal',
  image_urls: [],
  notes: '',
};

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
    setEditingId(prod.id);
    setForm({
      product_name: prod.product_name || '',
      variety: prod.variety || '',
      price: prod.price !== null && prod.price !== undefined ? String(prod.price) : '',
      price_unit: prod.price_unit || 'Quintal',
      volume: prod.volume !== null && prod.volume !== undefined ? String(prod.volume) : '',
      volume_unit: prod.volume_unit || 'Quintal',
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

    setSaving(true);
    try {
      const payload = {
        lead_id: lead.id,
        product_name: cleanName,
        variety: form.variety.trim() || null,
        price: priceVal,
        price_unit: form.price_unit || 'Quintal',
        volume: volumeVal,
        volume_unit: form.volume_unit || 'Quintal',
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

  const handleDelete = async (prodId, prodName) => {
    if (!window.confirm(`Delete draft product "${prodName || 'this product'}"?`)) return;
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
      toast.success('Draft product removed.');
    } catch (err) {
      setError(err?.message || 'Failed to delete product.');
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
                      onClick={() => handleDelete(prod.id, prod.product_name)}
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

      {/* Full image preview overlay */}
      {previewImg && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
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
