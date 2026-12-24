import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  X,
  FileText,
  CheckCircle2,
  AlertCircle,
  Upload,
  Sparkles,
  Trash2,
} from 'lucide-react';
import Button from '../ui/Button';
import { supabase } from '../../lib/supabase';
import { getListingDraft } from '../../utils/listings';
import { compressImageToFile, compressImageToBase64 } from '../../utils/imageUpload';
import { invalidateCache } from '../../utils/requestCache';

const ROLE_DOC_CHECKLISTS = {
  farmer: [
    {
      key: 'aadhaar',
      type: 'Aadhaar / Identity Document',
      label: 'Aadhaar / Government ID',
      required: true,
      placeholder: '12 digit Aadhaar number',
      helper: 'Exactly 12 digits (e.g. 1234 5678 9012)',
    },
    {
      key: 'pan',
      type: 'PAN Card (Business / Personal)',
      label: 'PAN Card',
      required: true,
      placeholder: 'e.g. ABCDE1234F',
      helper: '10 characters (e.g. ABCDE1234F)',
    },
    {
      key: 'bank',
      type: 'Bank Proof (Cancelled Cheque / Passbook)',
      label: 'Bank Account Proof (Cancelled Cheque / Passbook)',
      required: true,
      placeholder: 'Bank Account Number',
      helper: 'Shows Account No. & IFSC clearly',
    },
    {
      key: 'land_or_fpo',
      type: 'FPO Registration / Land Record / Patta',
      label: 'Farmer ID / FPO Certificate / Land Record',
      required: false,
      placeholder: 'Registration / Patta / Survey No.',
      helper: 'Optional — builds buyer & lender trust',
    },
    {
      key: 'gst',
      type: 'GSTIN Registration Certificate',
      label: 'GSTIN Certificate',
      required: false,
      placeholder: '15 character GSTIN (if registered)',
      helper: 'Optional — 15 characters (e.g. 33AAACA1122P1Z5)',
    },
  ],
  buyer: [
    {
      key: 'aadhaar',
      type: 'Aadhaar / Identity Document',
      label: 'Authorized Person Aadhaar / ID',
      required: true,
      placeholder: '12 digit Aadhaar number',
      helper: 'Exactly 12 digits (e.g. 1234 5678 9012)',
    },
    {
      key: 'pan',
      type: 'PAN Card (Business / Personal)',
      label: 'Business / Personal PAN Card',
      required: true,
      placeholder: 'e.g. ABCDE1234F',
      helper: '10 characters (e.g. ABCDE1234F)',
    },
    {
      key: 'gst',
      type: 'GSTIN Registration Certificate',
      label: 'GSTIN Registration Certificate',
      required: true,
      placeholder: '15 character GSTIN number',
      helper: '15 characters (e.g. 33AAACA1122P1Z5)',
    },
    {
      key: 'bank',
      type: 'Bank Proof (Cancelled Cheque / Passbook)',
      label: 'Bank Account Proof (Cancelled Cheque / Passbook)',
      required: true,
      placeholder: 'Bank Account Number',
      helper: 'Shows Account No. & IFSC clearly',
    },
    {
      key: 'fssai',
      type: 'FSSAI / Business License',
      label: 'FSSAI / APMC / Business License',
      required: false,
      placeholder: 'License number (if applicable)',
      helper: 'Optional — recommended for food buyers',
    },
  ],
  transporter: [
    {
      key: 'dl',
      type: 'Commercial Driving License (DL)',
      label: 'Commercial Driving License (DL)',
      required: true,
      placeholder: 'e.g. TN28 20180001234',
      helper: 'State code + DL number',
    },
    {
      key: 'rc',
      type: 'Vehicle Registration Certificate (RC)',
      label: 'Vehicle RC Book',
      required: true,
      placeholder: 'e.g. TN 28 AB 4092',
      helper: 'State code + Series + 4 digits',
    },
    {
      key: 'permit',
      type: 'All India / State Goods Transport Permit',
      label: 'Goods Carriage / Transport Permit',
      required: true,
      placeholder: 'e.g. TN/PERMIT/2024/991',
      helper: 'National or State carriage permit',
    },
    {
      key: 'bank',
      type: 'Bank Proof (Cancelled Cheque / Passbook)',
      label: 'Bank Account Proof (Cancelled Cheque / Passbook)',
      required: true,
      placeholder: 'Bank Account Number',
      helper: 'For freight payout settlement',
    },
    {
      key: 'insurance',
      type: 'Goods-in-Transit Cargo Insurance',
      label: 'Cargo / Vehicle Insurance Policy',
      required: false,
      placeholder: 'Policy number',
      helper: 'Optional — preferred for high-value loads',
    },
  ],
  warehouse: [
    {
      key: 'wdra',
      type: 'WDRA / Warehouse Accreditation',
      label: 'WDRA Accreditation Certificate',
      required: true,
      placeholder: 'WDRA registration code',
      helper: 'Accreditation / Warehouse license number',
    },
    {
      key: 'gst',
      type: 'GST / Commercial Storage License',
      label: 'GSTIN / Commercial Storage License',
      required: true,
      placeholder: '15 character GSTIN or License No.',
      helper: '15 characters if GSTIN',
    },
    {
      key: 'bank',
      type: 'Bank Proof (Cancelled Cheque / Passbook)',
      label: 'Bank Account Proof (Cancelled Cheque / Passbook)',
      required: true,
      placeholder: 'Bank Account Number',
      helper: 'For storage fee payouts',
    },
    {
      key: 'insurance',
      type: 'Storage Facility Insurance / FSSAI',
      label: 'Facility Insurance / FSSAI License',
      required: false,
      placeholder: 'Policy / FSSAI number',
      helper: 'Optional — recommended for cold storages',
    },
  ],
  financier: [
    {
      key: 'rbi',
      type: 'RBI / NBFC License or Bank Authorization',
      label: 'RBI / NBFC License or Branch Auth Letter',
      required: true,
      placeholder: 'License / Authorization Ref No.',
      helper: 'Official lending authorization',
    },
    {
      key: 'pan',
      type: 'PAN Card (Business / Personal)',
      label: 'Institution PAN Card',
      required: true,
      placeholder: 'e.g. ABCDE1234F',
      helper: '10 characters (e.g. ABCDE1234F)',
    },
    {
      key: 'gst',
      type: 'GSTIN Registration Certificate',
      label: 'GSTIN Registration Certificate',
      required: true,
      placeholder: '15 character GSTIN number',
      helper: '15 characters (e.g. 33AAACA1122P1Z5)',
    },
    {
      key: 'officer_id',
      type: 'Authorized Officer ID Card',
      label: 'Authorized Officer ID / Official Card',
      required: false,
      placeholder: 'Employee / Officer ID',
      helper: 'Optional — speeds up lender approval',
    },
  ],
};

function getRoleChecklist(roleRaw) {
  const role = String(roleRaw || 'farmer').toLowerCase();
  if (role.includes('processor') || role.includes('buyer') || role.includes('trader')) {
    return ROLE_DOC_CHECKLISTS.buyer;
  }
  if (role.includes('transport')) {
    return ROLE_DOC_CHECKLISTS.transporter;
  }
  if (role.includes('warehouse') || role.includes('cold')) {
    return ROLE_DOC_CHECKLISTS.warehouse;
  }
  if (role.includes('financ') || role.includes('bank') || role.includes('nbfc')) {
    return ROLE_DOC_CHECKLISTS.financier;
  }
  return ROLE_DOC_CHECKLISTS.farmer;
}

function getRoleDisplayLabel(roleRaw) {
  const role = String(roleRaw || 'farmer').toLowerCase();
  if (role.includes('processor')) return 'Food Processor';
  if (role.includes('buyer') || role.includes('trader')) return 'Buyer / Trader';
  if (role.includes('transport')) return 'Transporter';
  if (role.includes('warehouse') || role.includes('cold')) return 'Warehouse / Cold Storage';
  if (role.includes('financ')) return 'Financier (Bank / NBFC)';
  return 'Farmer / FPO';
}

function validateDocNumber(type, rawValue) {
  const cleanNum = String(rawValue || '').trim();
  if (!cleanNum) return 'Document / ID number is required.';

  if (type === 'Commercial Driving License (DL)') {
    const cleanDl = cleanNum.replace(/[\s-]/g, '');
    if (cleanDl.length < 9 || cleanDl.length > 20) {
      return 'Enter a valid Driving License number (9 to 20 characters).';
    }
    return '';
  }
  if (type === 'Vehicle Registration Certificate (RC)') {
    const cleanRc = cleanNum.replace(/[\s-]/g, '').toUpperCase();
    if (!/^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(cleanRc)) {
      return 'Enter a valid Vehicle RC number (e.g. TN 28 AB 4092).';
    }
    return '';
  }
  if (type === 'Aadhaar / Identity Document') {
    const digitsOnly = cleanNum.replace(/[\s-]/g, '');
    if (!/^\d{12}$/.test(digitsOnly)) {
      return 'Aadhaar number must be exactly 12 digits (e.g. 1234 5678 9012).';
    }
    return '';
  }
  if (type === 'GSTIN Registration Certificate') {
    const upper = cleanNum.toUpperCase();
    const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    if (!gstinRegex.test(upper)) {
      return 'Enter a valid 15-character GSTIN (e.g. 33AAACA1122P1Z5).';
    }
    return '';
  }
  if (type === 'PAN Card (Business / Personal)') {
    const upper = cleanNum.toUpperCase();
    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
    if (!panRegex.test(upper)) {
      return 'Enter a valid 10-character PAN (e.g. ABCDE1234F).';
    }
    return '';
  }

  if (cleanNum.length < 6 || cleanNum.length > 35) {
    return 'Number must be between 6 and 35 characters.';
  }
  return '';
}

export default function VerificationRequiredModal({
  isOpen,
  onClose,
  currentUser,
  role: roleProp,
  actionName = 'post listings or trade',
  draftProduce = null,
  onSuccess,
  onSubmitted,
}) {
  const effectiveRole = roleProp || currentUser?.role || currentUser?.userRole || 'farmer';
  const checklist = useMemo(() => getRoleChecklist(effectiveRole), [effectiveRole]);
  const roleLabel = useMemo(() => getRoleDisplayLabel(effectiveRole), [effectiveRole]);

  const [docEntries, setDocEntries] = useState({});
  const [businessName, setBusinessName] = useState(
    currentUser?.companyName || currentUser?.orgName || currentUser?.farmName || ''
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submittedCount, setSubmittedCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  if (!isOpen) return null;

  const updateEntry = (key, patch) => {
    setDocEntries((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || { number: '', file: null, fileName: '', fileFormat: '' }), ...patch },
    }));
  };

  const clearEntryFile = (key) => {
    updateEntry(key, { file: null, fileName: '', fileFormat: '' });
    setFieldErrors((prev) => ({ ...prev, [`${key}_file`]: '' }));
  };

  const handleFileChange = (key, e) => {
    setErrorMessage('');
    setFieldErrors((prev) => ({ ...prev, [`${key}_file`]: '' }));
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 50 * 1024 * 1024) {
      setFieldErrors((prev) => ({
        ...prev,
        [`${key}_file`]: 'File exceeds 50MB limit. Please upload a smaller file.',
      }));
      return;
    }

    const lower = file.name.toLowerCase();
    let fmt = '';
    if (lower.endsWith('.pdf')) {
      fmt = 'PDF';
    } else if (lower.match(/\.(jpg|jpeg|png|webp)$/)) {
      fmt = 'IMAGE';
    } else {
      setFieldErrors((prev) => ({
        ...prev,
        [`${key}_file`]: 'Invalid format. Please upload a PDF, PNG, or JPG file.',
      }));
      return;
    }

    updateEntry(key, { file, fileName: file.name, fileFormat: fmt });
  };

  const validateForm = () => {
    const errors = {};

    // Entity / Business Name
    if (!businessName.trim()) {
      errors.businessName = 'Entity / Farm / Business Name is required.';
    } else if (businessName.trim().length < 3) {
      errors.businessName = 'Entity / Business Name must be at least 3 characters.';
    }

    // Validate each document slot
    checklist.forEach((doc) => {
      const entry = docEntries[doc.key] || {};
      const hasNumber = Boolean(String(entry.number || '').trim());
      const hasFile = Boolean(entry.file && entry.fileName);
      const shouldValidate = doc.required || hasNumber || hasFile;

      if (!shouldValidate) return;

      const numErr = validateDocNumber(doc.type, entry.number);
      if (numErr) errors[`${doc.key}_number`] = numErr;

      if (!hasFile) {
        errors[`${doc.key}_file`] = doc.required
          ? `Please upload ${doc.label} (PDF, PNG, or JPG).`
          : 'Please attach the file for this optional document, or clear the number.';
      }
    });

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const uploadSingleDocument = async (doc, entry, safeUserId) => {
    const selectedFileObj = entry.file;
    let publicFileUrl = '';
    let fileDataUrl = '';
    let formattedFileSize = '0.1 MB';

    let uploadObj = selectedFileObj;
    const isImage = selectedFileObj.type?.startsWith('image/');
    if (isImage) {
      try {
        const compressed = await compressImageToFile(selectedFileObj, {
          maxWidth: 1200,
          maxHeight: 1200,
          quality: 0.78,
        });
        if (compressed?.file) {
          uploadObj = compressed.file;
        }
      } catch {}
    }

    const timestamp = Date.now();
    const safeDocName = uploadObj.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${safeUserId}/kyc_${doc.key}_${timestamp}_${safeDocName}`;
    formattedFileSize = `${(uploadObj.size / (1024 * 1024)).toFixed(1)} MB`;

    try {
      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from('proof')
        .upload(storagePath, uploadObj, {
          cacheControl: '3600',
          upsert: true,
          contentType: uploadObj.type || undefined,
        });

      if (!uploadErr && uploadData) {
        publicFileUrl = storagePath;
      }
    } catch (storageEx) {
      console.warn('Storage service upload notice:', storageEx);
    }

    if (!publicFileUrl) {
      if (isImage) {
        try {
          fileDataUrl = await compressImageToBase64(selectedFileObj, 800, 0.65);
        } catch {}
      } else if (selectedFileObj.size <= 250 * 1024) {
        try {
          fileDataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result || '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(selectedFileObj);
          });
        } catch {}
      } else {
        throw new Error(
          `Upload failed for "${doc.label}". Please retry or upload a JPG/PNG image or smaller PDF (< 250 KB).`
        );
      }
    }

    return {
      type: doc.type,
      number: entry.number.trim().toUpperCase(),
      fileName: entry.fileName,
      format: entry.fileFormat || 'PDF',
      fileSize: formattedFileSize,
      status: 'pending',
      fileUrl: publicFileUrl || fileDataUrl || '',
    };
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!validateForm()) {
      setErrorMessage('Please complete all required documents and fix any highlighted fields.');
      return;
    }

    setIsSubmitting(true);

    try {
      const safeUserId = (currentUser?.id || 'usr').replace(/[^a-zA-Z0-9_-]/g, '_');
      const docsToUpload = checklist.filter((doc) => {
        const entry = docEntries[doc.key];
        return entry && entry.file && String(entry.number || '').trim();
      });

      const uploadedDocuments = [];
      for (const doc of docsToUpload) {
        const uploaded = await uploadSingleDocument(doc, docEntries[doc.key], safeUserId);
        uploadedDocuments.push(uploaded);
      }

      const submittedSummary = uploadedDocuments
        .map((d) => `${d.type} (${d.number})`)
        .join(', ');

      const submittedAt = new Date().toISOString();
      const orgName = businessName.trim();
      const auditNotes = `Submitted ${uploadedDocuments.length} document(s) for ${roleLabel} verification: ${submittedSummary}.`;

      // Sync submission with Supabase Database (profiles table)
      try {
        const userId = currentUser?.id;
        const userEmail = currentUser?.email;
        if (userId || userEmail) {
          const { data: existingProf } = await supabase
            .from('profiles')
            .select('meta')
            .or(`id.eq.${userId},email.eq.${userEmail}`)
            .maybeSingle();

          const existingMeta = existingProf?.meta || {};
          const mergedMeta = {
            ...existingMeta,
            documents: uploadedDocuments,
            orgName,
            auditNotes,
            submittedAt,
          };

          const kycUpdatePayload = {
            kyc_status: 'pending',
            company_name: orgName,
            meta: mergedMeta,
            updated_at: submittedAt,
          };

          const { data: updatedRows, error: dbErr } = await supabase
            .from('profiles')
            .update(kycUpdatePayload)
            .or(`id.eq.${userId},email.eq.${userEmail}`)
            .select('id');

          if ((dbErr || !Array.isArray(updatedRows) || updatedRows.length === 0) && userId) {
            await supabase
              .from('profiles')
              .upsert(
                {
                  id: userId,
                  name: currentUser?.name || orgName || 'Partner',
                  email: (userEmail || '').trim().toLowerCase(),
                  phone: currentUser?.phone || '',
                  role: currentUser?.role || 'farmer',
                  ...kycUpdatePayload,
                },
                { onConflict: 'id' }
              );
          }

          if (dbErr) console.warn('Supabase KYC document sync notice:', dbErr);
        }
      } catch (dbEx) {
        console.warn('Supabase update notice:', dbEx);
      }

      // Update current user cached status
      try {
        const cached = localStorage.getItem('agrolnkUser');
        if (cached) {
          const parsed = JSON.parse(cached);
          parsed.kycStatus = 'pending';
          localStorage.setItem('agrolnkUser', JSON.stringify(parsed));
        }
      } catch {}

      invalidateCache('profile:', 'admin:');
      window.dispatchEvent(new Event('agrolnk_kyc_updated'));
      setSubmittedCount(uploadedDocuments.length);
      setIsSubmitted(true);
      if (onSuccess) onSuccess();
      if (onSubmitted) onSubmitted();
    } catch (err) {
      console.error('Failed to submit verification:', err);
      setErrorMessage(err?.message || 'Failed to save submission. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const requiredDocsCount = checklist.filter((d) => d.required).length;
  const completedRequiredCount = checklist.filter((d) => {
    if (!d.required) return false;
    const entry = docEntries[d.key];
    return entry && entry.file && String(entry.number || '').trim();
  }).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-[#E5EDE8] shadow-2xl text-left animate-in fade-in zoom-in-95 duration-200">
        {/* Fixed Header */}
        <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-[#E5EDE8] bg-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B3326]">
                Admin Verification Required
              </h3>
              <p className="text-[11px] text-[#566861]">
                {roleLabel} KYC Checklist — {completedRequiredCount}/{requiredDocsCount} required ready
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

        {isSubmitted ? (
          <div className="flex-1 overflow-y-auto px-6 py-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-[#EBF5F0] text-[#10B981] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h4 className="text-base font-bold text-[#0B3326]">
              {submittedCount} Document{submittedCount === 1 ? '' : 's'} Submitted for Review!
            </h4>
            <p className="text-xs text-[#566861] max-w-sm mx-auto">
              Your complete {roleLabel} KYC package has been submitted to Admin. You will receive the Verified Badge once approved.
            </p>

            {(draftProduce || (currentUser?.id && getListingDraft(currentUser.id))) && (
              <div className="p-3.5 rounded-2xl bg-[#EBF5F0] border border-[#10B981]/40 text-left space-y-1.5 animate-in fade-in">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B3326]">
                  <Sparkles className="w-4 h-4 text-[#10B981]" />
                  <span>Produce Draft Safely Preserved!</span>
                </div>
                <p className="text-[11px] text-[#2D5A47] leading-relaxed">
                  Your listing draft for{' '}
                  <strong className="text-[#0B3326]">
                    {draftProduce?.commodity ||
                      getListingDraft(currentUser?.id)?.formData?.commodity ||
                      'Produce Lot'}{' '}
                    ({draftProduce?.quantity || getListingDraft(currentUser?.id)?.formData?.quantity || ''}{' '}
                    {draftProduce?.unit || getListingDraft(currentUser?.id)?.formData?.unit || 'kg'})
                  </strong>{' '}
                  has been saved. As soon as Admin approves your verification, you can publish it in 1 click without re-entering any data.
                </p>
              </div>
            )}

            <div className="pt-2">
              <Button variant="primary" size="md" onClick={onClose} className="w-full cursor-pointer">
                Got It, Thanks
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-1">
                <span className="font-bold block">Why are multiple documents required?</span>
                <p className="text-[11px] text-amber-800">
                  To prevent fraud and enable safe escrow payouts, please upload the required documents below before you can {actionName}. Accepted formats: PDF, PNG, JPG.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Entity / Business Name */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#14211D] flex items-center gap-1">
                  <span>Entity / Farm / Business Name</span>
                  <span className="text-red-500 font-bold">*</span>
                </label>
                <input
                  type="text"
                  value={businessName}
                  onChange={(e) => {
                    setBusinessName(e.target.value);
                    if (fieldErrors.businessName) {
                      setFieldErrors((prev) => ({ ...prev, businessName: '' }));
                    }
                  }}
                  placeholder="e.g. Vel Organic Farms Pvt Ltd"
                  className={`w-full px-3 py-2.5 rounded-xl bg-[#F8FAF8] border text-xs font-medium text-[#14211D] focus:outline-none focus:ring-2 ${
                    fieldErrors.businessName
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-[#E5EDE8] focus:ring-[#10B981]'
                  }`}
                />
                {fieldErrors.businessName && (
                  <span className="text-[11px] text-red-600 font-semibold block mt-0.5">
                    {fieldErrors.businessName}
                  </span>
                )}
              </div>

              {/* Role-based Document Checklist */}
              <div className="space-y-3 pb-1">
                {checklist.map((doc, idx) => {
                  const entry = docEntries[doc.key] || {};
                  const numErr = fieldErrors[`${doc.key}_number`];
                  const fileErr = fieldErrors[`${doc.key}_file`];
                  const isComplete = Boolean(entry.file && String(entry.number || '').trim());

                  return (
                    <div
                      key={doc.key}
                      className={`p-3.5 rounded-2xl border space-y-2.5 transition-colors ${
                        numErr || fileErr
                          ? 'bg-red-50/30 border-red-200'
                          : isComplete
                          ? 'bg-[#EBF5F0]/50 border-[#10B981]/40'
                          : 'bg-[#F8FAF8] border-[#E5EDE8]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-white border border-[#E5EDE8] text-[10px] font-bold text-[#0B3326] flex items-center justify-center shrink-0">
                            {isComplete ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                            ) : (
                              idx + 1
                            )}
                          </span>
                          <div>
                            <div className="text-xs font-bold text-[#0B3326] flex items-center gap-1.5 flex-wrap">
                              <span>{doc.label}</span>
                              {doc.required ? (
                                <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                                  Required
                                </span>
                              ) : (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 text-[#566861]">
                                  Optional
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-[#566861]">{doc.helper}</span>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <input
                            type="text"
                            value={entry.number || ''}
                            onChange={(e) => {
                              updateEntry(doc.key, { number: e.target.value });
                              if (numErr) {
                                setFieldErrors((prev) => ({ ...prev, [`${doc.key}_number`]: '' }));
                              }
                            }}
                            placeholder={doc.placeholder}
                            className={`w-full px-3 py-2 rounded-xl bg-white border text-xs font-medium text-[#14211D] focus:outline-none focus:ring-2 ${
                              numErr
                                ? 'border-red-400 focus:ring-red-400'
                                : 'border-[#E5EDE8] focus:ring-[#10B981]'
                            }`}
                          />
                          {numErr && (
                            <span className="text-[10px] text-red-600 font-semibold block mt-0.5">
                              {numErr}
                            </span>
                          )}
                        </div>

                        <div>
                          <div className="flex items-center gap-1.5">
                            <label
                              className={`flex-1 flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-dashed hover:border-[#10B981] cursor-pointer transition-colors min-w-0 ${
                                fileErr ? 'border-red-400' : 'border-[#E5EDE8]'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 text-[11px] min-w-0">
                                {entry.fileName ? (
                                  <FileText className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                                )}
                                <span className="text-[#566861] font-medium truncate">
                                  {entry.fileName || 'Upload PDF / Image'}
                                </span>
                              </div>
                              {entry.fileName && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0 ml-1">
                                  {entry.fileFormat}
                                </span>
                              )}
                              <input
                                type="file"
                                accept=".pdf,.png,.jpg,.jpeg"
                                onChange={(e) => handleFileChange(doc.key, e)}
                                className="hidden"
                              />
                            </label>
                            {entry.fileName && (
                              <button
                                type="button"
                                onClick={() => clearEntryFile(doc.key)}
                                title="Remove file"
                                className="p-2 rounded-xl bg-white border border-[#E5EDE8] text-[#566861] hover:text-red-600 hover:border-red-200 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {fileErr && (
                            <span className="text-[10px] text-red-600 font-semibold block mt-0.5">
                              {fileErr}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Fixed Footer */}
            <div className="shrink-0 flex items-center justify-end gap-2.5 px-6 py-4 bg-white border-t border-[#E5EDE8]">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="accent"
                size="md"
                disabled={isSubmitting}
                className="text-xs font-bold"
              >
                {isSubmitting
                  ? 'Uploading & Submitting...'
                  : `Submit KYC (${completedRequiredCount}/${requiredDocsCount} Required)`}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
