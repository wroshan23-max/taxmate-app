// V91 — TaxMate Books: backup & data safety card (Plan tab)
import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, Download, FileSpreadsheet, Upload, Loader2, Lock, CloudUpload, KeyRound } from 'lucide-react';
import { downloadBackupJson, downloadBackupXlsx, readBackupFile, restorePlan, restoreBackup } from '../../lib/booksBackup';

export default function BooksBackupCard({ db, client, clientId, admin, locked, onReload }) {
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null);
  const fileRef = useRef(null);
  const who = { ...client, full_name: client?.full_name };

  const pickFile = async (file) => {
    try {
      const o = await readBackupFile(file);
      const p = restorePlan(o, db, { clientId, admin });
      if (p.otherClient && !admin) throw new Error('This backup belongs to another person — it cannot be restored here.');
      setPlan({ ...p, file: file.name, backup: o });
    } catch (e) { toast.error(e.message); }
  };
  const restore = async () => {
    setBusy(true);
    try {
      const r = await restoreBackup(plan, clientId, { settings: plan.settingsMissing ? plan.backup.settings : null, v89: db.v89 !== false });
      toast.success(`Restored ${r.accounts} account(s) and ${r.entries} entr${r.entries === 1 ? 'y' : 'ies'}`);
      setPlan(null); await onReload();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };

  return (
    <div className="card p-4">
      <div className="mb-2 flex items-center gap-2"><ShieldCheck size={16} className="text-emerald-600" /><b className="flex-1 text-primary-900">Backup & data safety <span className="text-xs font-normal text-gray-500">· දත්ත ආරක්ෂාව</span></b></div>
      <ul className="mb-3 space-y-1.5 text-xs text-gray-600">
        <li className="flex gap-2"><Lock size={13} className="mt-0.5 flex-shrink-0 text-emerald-600" /><span>Only <b>you and TaxMate</b> can see your books — every record is locked to your login. Data travels encrypted (HTTPS) and is stored encrypted. · ඔබේ දත්ත ඔබට සහ TaxMate ට පමණයි.</span></li>
        <li className="flex gap-2"><CloudUpload size={13} className="mt-0.5 flex-shrink-0 text-emerald-600" /><span>TaxMate makes an <b>automatic backup every night</b> and keeps 30 daily and 12 monthly copies. · සෑම රාත්‍රියකම ස්වයංක්‍රීය උපස්ථ පිටපතක්.</span></li>
        <li className="flex gap-2"><KeyRound size={13} className="mt-0.5 flex-shrink-0 text-emerald-600" /><span>Keep your own copy too — download it below (all years). · ඔබටම පිටපතක් බාගත කරගන්න.</span></li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { const n = downloadBackupJson(db, who); toast.success(`Backup downloaded — ${n.entries} entries, ${n.accounts} accounts`); }} className="btn-primary text-xs"><Download size={13} /> Download backup (.json)</button>
        <button type="button" onClick={() => downloadBackupXlsx(db, who)} className="btn-secondary text-xs"><FileSpreadsheet size={13} /> All years to Excel</button>
        {!locked && <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary text-xs"><Upload size={13} /> Restore from a backup</button>}
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <p className="mt-2 text-[11px] text-gray-500">The .json file can be restored here later; the Excel file is for reading. Keep them in Google Drive, OneDrive or email them to yourself. Bill photos stay in My Documents.</p>
      {plan && (
        <div className="mt-3 space-y-2 rounded-xl border border-primary-200 bg-primary-50/50 p-3 text-sm">
          <div className="font-semibold text-primary-900">Restore from {plan.file}</div>
          {plan.otherClient && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">This backup was made for another client{plan.backup.client?.name ? ` (${plan.backup.client.name})` : ''}. As TaxMate you can still restore it into this client's books — check first.</p>}
          {plan.accounts.length || plan.entries.length ? (
            <p className="text-xs text-gray-700">It will <b>add back {plan.accounts.length} account(s) and {plan.entries.length} entr{plan.entries.length === 1 ? 'y' : 'ies'}</b> that are not in your books now. Nothing you have now is changed or deleted.{plan.settingsMissing ? ' Your budgets, goals and repeating entries will also come back.' : ''}</p>
          ) : <p className="text-xs text-gray-700">Everything in this backup is already in your books — nothing to restore.</p>}
          {plan.skippedLocked > 0 && <p className="text-[11px] text-gray-500">{plan.skippedLocked} entr{plan.skippedLocked === 1 ? 'y is' : 'ies are'} in a year shared with TaxMate (locked) and will be skipped — ask TaxMate.</p>}
          <div className="flex gap-2">
            {(plan.accounts.length > 0 || plan.entries.length > 0) && <button type="button" disabled={busy} onClick={restore} className="btn-primary text-xs">{busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Restore</button>}
            <button type="button" disabled={busy} onClick={() => setPlan(null)} className="btn-secondary text-xs">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
