import React, { useState } from 'react';
import ExcelJS from 'exceljs';
import { Upload, Download, X, CheckCircle2, AlertCircle, FileSpreadsheet } from 'lucide-react';
import Button from '../ui/Button';
import { supabase } from '../../lib/supabase';
import { toast } from '../../context/ToastContext';

export default function DirectoryBulkUploadModal({ isOpen, onClose, onImported }) {
  const [parsedType, setParsedType] = useState(null); // 'leads' | 'warehouses'
  const [validRows, setValidRows] = useState([]);
  const [invalidCount, setInvalidCount] = useState(0);
  const [fileName, setFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  if (!isOpen) return null;

  const handleDownloadTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    const ws1 = wb.addWorksheet('Leads Template');
    const h1 = ['Lead ID', 'Organisation Name', 'AgrowLink Role', 'Category', 'Registration No.', 'State', 'District', 'City / Village', 'Address', 'Commodities', 'Contact Person', 'Phone', 'Email', 'Priority'];
    ws1.addRow(h1);
    ws1.addRow(['DEMO-FPO-001', 'Kaveri Delta Farmers Producer Co Ltd', 'Seller', 'FPO', 'U01100TN2024PTC000101', 'Tamil Nadu', 'Thanjavur', 'Kumbakonam', '12 Main Road, Kumbakonam, Thanjavur', 'Paddy, Pulses', 'Senthil Kumar', '+919876543210', 'kaverideltafpo@example.com', 'High']);

    const ws2 = wb.addWorksheet('Warehouses Template');
    const h2 = ['Facility ID', 'Facility Name', 'Category', 'Storage Type', 'State', 'District', 'Address', 'Capacity (MT)'];
    ws2.addRow(h2);
    ws2.addRow(['wh_demo_001', 'Cauvery Agro Godown', 'Private - Dry Godown', 'Dry', 'Tamil Nadu', 'Tiruchirappalli', 'Thuvakudi Industrial Estate, Trichy', 2500]);

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'AgrowLink_Directory_Bulk_Upload_Template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);
      const ws = wb.worksheets[0];
      if (!ws || ws.rowCount < 2) {
        toast.error('The uploaded sheet is empty.');
        return;
      }

      const headers = [];
      ws.getRow(1).eachCell((cell, colNumber) => {
        headers[colNumber] = String(cell.value || '').trim();
      });

      const raw = [];
      for (let rIdx = 2; rIdx <= ws.rowCount; rIdx++) {
        const row = ws.getRow(rIdx);
        const obj = {};
        let hasVal = false;
        headers.forEach((h, cIdx) => {
          if (!h) return;
          const v = row.getCell(cIdx).value;
          const str = v && typeof v === 'object' && v.text ? v.text : (v ?? '');
          if (String(str).trim() !== '') hasVal = true;
          obj[h] = str;
        });
        if (hasVal) raw.push(obj);
      }

      if (raw.length === 0) {
        toast.error('The uploaded sheet has no data rows.');
        return;
      }

      const keys = Object.keys(raw[0]).map((k) => k.toLowerCase());
      const isWarehouseSheet = keys.some((k) => k.includes('facility name') || k.includes('capacity'));

      const good = [];
      let bad = 0;

      if (isWarehouseSheet) {
        setParsedType('warehouses');
        raw.forEach((r, idx) => {
          const name = String(r['Facility Name'] || r['name'] || '').trim();
          const state = String(r['State'] || r['state'] || '').trim();
          if (!name || !state) {
            bad += 1;
            return;
          }
          const storageType = String(r['Storage Type'] || r['storage_type'] || 'Dry').toLowerCase();
          const isCold = storageType.includes('cold');
          const cap = Number(r['Capacity (MT)'] || r['capacity_total'] || 1000) || 1000;
          const id = String(r['Facility ID'] || r['id'] || `wh_bulk_${Date.now()}_${idx}`).trim();
          good.push({
            id,
            name,
            operator_name: String(r['Category'] || r['category'] || (isCold ? 'Cold Storage' : 'Warehouse / Godown')).trim(),
            state,
            district: String(r['District'] || r['district'] || '').trim(),
            address: String(r['Address'] || r['address'] || '').trim(),
            capacity_total: cap,
            capacity_available: cap,
            unit: 'MT',
            is_cold_storage: isCold,
            temperature_range: isCold ? '0°C to +15°C' : 'Ambient (Dry)',
          });
        });
      } else {
        setParsedType('leads');
        raw.forEach((r, idx) => {
          const org = String(r['Organisation Name'] || r['organisation_name'] || '').trim();
          const state = String(r['State'] || r['state'] || '').trim();
          if (!org || !state) {
            bad += 1;
            return;
          }
          const id = String(r['Lead ID'] || r['lead_id'] || r['id'] || `AL-BULK-${Date.now()}-${idx}`).trim();
          good.push({
            id,
            organisation_name: org,
            agrowlink_role: String(r['AgrowLink Role'] || r['agrowlink_role'] || 'Seller').trim(),
            category: String(r['Category'] || r['category'] || '').trim() || null,
            registration_number: String(r['Registration No.'] || r['registration_number'] || '').trim() || null,
            state,
            district: String(r['District'] || r['district'] || '').trim() || null,
            city_village: String(r['City / Village'] || r['city_village'] || '').trim() || null,
            address: String(r['Address'] || r['address'] || '').trim() || null,
            commodities: String(r['Commodities'] || r['commodities'] || '').trim() || null,
            contact_name: String(r['Contact Person'] || r['contact_name'] || '').trim() || null,
            phone: String(r['Phone'] || r['phone'] || '').trim() || null,
            email: String(r['Email'] || r['email'] || '').trim() || null,
            logo_url: String(r['Logo URL'] || r['logo_url'] || '').trim() || null,
            priority: String(r['Priority'] || r['priority'] || 'Medium').trim(),
            onboarding_status: 'directory',
          });
        });
      }

      setValidRows(good);
      setInvalidCount(bad);
    } catch (err) {
      toast.error(err?.message || 'Unable to parse Excel file.');
    }
  };

  const handleImport = async () => {
    if (validRows.length === 0) return;
    setIsImporting(true);
    try {
      const table = parsedType === 'warehouses' ? 'warehouses' : 'directory_leads';
      const batchSize = 200;
      for (let i = 0; i < validRows.length; i += batchSize) {
        const chunk = validRows.slice(i, i + batchSize);
        const { error } = await supabase.from(table).upsert(chunk, { onConflict: 'id' });
        if (error) throw error;
      }
      toast.success(`Imported ${validRows.length} ${parsedType === 'warehouses' ? 'warehouses' : 'leads'} successfully!`);
      setValidRows([]);
      setFileName('');
      onImported?.();
      onClose();
    } catch (err) {
      toast.error(err?.message || 'Bulk import failed.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
      <div className="bg-white rounded-3xl p-6 max-w-2xl w-full border border-[#E5EDE8] shadow-2xl space-y-5 text-left">
        <div className="flex items-center justify-between pb-3 border-b border-[#E5EDE8]">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#10B981]" />
            <h3 className="text-base font-extrabold text-[#0B3326]">Bulk Import Directory (Excel / CSV)</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full text-[#566861] hover:bg-[#F2FBF6] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#F8FAF8] border border-[#E5EDE8] text-xs">
          <div>
            <span className="font-bold text-[#0B3326] block">Need the exact column format?</span>
            <span className="text-[#566861]">Download the 2-tab sample template (Leads &amp; Warehouses).</span>
          </div>
          <Button variant="outline" size="sm" onClick={handleDownloadTemplate} icon={Download} iconPosition="left" className="text-xs font-bold shrink-0 cursor-pointer">
            Download Template
          </Button>
        </div>

        <label className="block border-2 border-dashed border-[#CBD7D0] hover:border-[#10B981] rounded-2xl p-6 text-center cursor-pointer transition-colors bg-white">
          <Upload className="w-6 h-6 text-[#10B981] mx-auto mb-2" />
          <span className="text-xs font-bold text-[#0B3326] block">
            {fileName ? `Selected: ${fileName}` : 'Click to choose .xlsx or .csv file'}
          </span>
          <span className="text-[11px] text-[#566861]">Auto-detects Leads vs. Warehouses from headers</span>
          <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="hidden" />
        </label>

        {validRows.length > 0 && (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Ready to import {validRows.length} {parsedType === 'warehouses' ? 'Warehouses' : 'Leads'}
              </span>
              {invalidCount > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                  <AlertCircle className="w-3.5 h-3.5" /> {invalidCount} skipped (missing Name or State)
                </span>
              )}
            </div>
            <div className="max-h-44 overflow-auto border border-[#E5EDE8] rounded-xl">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-[#0B3326] text-white sticky top-0">
                  <tr>
                    <th className="py-2 px-3">ID</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3">Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EDE8]">
                  {validRows.slice(0, 8).map((r) => (
                    <tr key={r.id}>
                      <td className="py-1.5 px-3 font-mono">{r.id}</td>
                      <td className="py-1.5 px-3 font-semibold">{r.organisation_name || r.name}</td>
                      <td className="py-1.5 px-3">{[r.district, r.state].filter(Boolean).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5EDE8]">
          <Button variant="outline" size="sm" onClick={onClose} className="text-xs cursor-pointer">
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={validRows.length === 0 || isImporting}
            onClick={handleImport}
            className="text-xs font-bold bg-[#0B3326] hover:bg-[#144B3A] text-white cursor-pointer"
          >
            {isImporting ? 'Importing...' : `Confirm & Import (${validRows.length})`}
          </Button>
        </div>
      </div>
    </div>
  );
}
