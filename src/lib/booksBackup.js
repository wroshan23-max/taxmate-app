// ═══════════════════════════════════════════════════════════════════════════
//  V91 — TaxMate Books: the client's own backup
//  • Download a full backup (every year): a JSON file (can be restored) + an Excel workbook (to read).
//  • Restore from a backup file: adds back accounts and entries that are missing (matched by their id),
//    never changes or deletes what is already there. Locked (shared) years are skipped for the client.
//  TaxMate also backs up the whole app every night to OneDrive (30 daily + 12 monthly copies).
// ═══════════════════════════════════════════════════════════════════════════
import { supabase } from './supabase';
import { downloadXlsx } from './xlsx';
import { KINDS, SCOPES, ACCOUNT_KINDS, catOf, balances, todayISO, curOf } from './books';
import { lkrOf } from './booksFx';

export const BACKUP_FORMAT = 'taxmate-books-1';
const slug = (s) => String(s || 'client').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'client';
const stamp = () => todayISO();

export function backupObject(db, client = {}) {
  return {
    app: 'TaxMate Solutions', format: BACKUP_FORMAT, created_at: new Date().toISOString(),
    client: { id: client.client_id || client.id || db.accounts[0]?.client_id || null, name: client.full_name || '', client_no: client.client_no || '' },
    counts: { accounts: db.accounts.length, entries: db.entries.length, years: db.years.length },
    accounts: db.accounts, entries: db.entries, years: db.years, settings: db.settings || {},
  };
}

function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** JSON backup file (restorable) */
export function downloadBackupJson(db, client) {
  const o = backupObject(db, client);
  saveBlob(`TaxMate_Books_backup_${slug(client.full_name)}_${stamp()}.json`, new Blob([JSON.stringify(o)], { type: 'application/json' }));
  return o.counts;
}

/** Excel workbook of every year (to read / keep) */
export function downloadBackupXlsx(db, client) {
  const custom = db.settings?.categories || [];
  const accName = (id) => db.accounts.find((a) => a.id === id)?.name || '';
  const head = (cols) => cols.map((v) => ({ v, s: 'h' }));
  const ents = [...db.entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date));
  const entries = [[{ v: `TaxMate Books — full backup — ${client.full_name || ''} — ${stamp()}`, s: 't' }], [],
    head(['Date', 'Y/A', 'Type', 'Business / Personal', 'Category', 'Account', 'To account', 'Customer / supplier', 'Bill No.', 'Note', 'Currency', 'Amount', 'Money in / out', 'Rate (Rs. per 1)', 'Rupees', 'Received', 'Fee', 'Tax deducted']),
    ...ents.map((e) => [e.entry_date, e.ya, KINDS[e.kind]?.en + (['asset', 'investment', 'loan'].includes(e.kind) ? ` — ${KINDS[e.kind][e.direction]}` : ''), SCOPES[e.scope]?.en || e.scope,
      catOf(e.category, custom).en, accName(e.account_id), e.to_account_id ? accName(e.to_account_id) : '', e.party || '', e.ref_no || '', e.description || '', e.currency || 'LKR',
      { v: Number(e.amount), s: 'm' }, e.kind === 'transfer' ? 'transfer' : (e.kind === 'income' || e.direction === 'in') ? 'in' : 'out', { v: Number(e.fx_rate) || 1, s: 'n' }, { v: lkrOf(e), s: 'm' },
      e.kind === 'transfer' && e.to_amount ? `${e.to_currency || ''} ${e.to_amount}` : '', Number(e.fee) ? { v: Number(e.fee), s: 'm' } : '', Number(e.tax_deducted) ? { v: Number(e.tax_deducted), s: 'm' } : ''])];
  const bal = balances(db.accounts, db.entries, todayISO());
  const accounts = [[{ v: 'Accounts', s: 't' }], [], head(['Account', 'Type', 'Business / Personal', 'Currency', 'Bank', 'Account No.', 'Opening balance', 'Opening date', 'Balance today', 'Archived']),
    ...db.accounts.map((a) => [a.name, ACCOUNT_KINDS[a.kind]?.en || a.kind, SCOPES[a.scope]?.en || a.scope, curOf(a), a.bank || '', a.acno || '', { v: Number(a.opening_balance) || 0, s: 'm' }, a.opening_date || '', { v: bal[a.id] || 0, s: 'm' }, a.archived ? 'yes' : ''])];
  const s = db.settings || {};
  const plan = [[{ v: 'Budgets, goals and repeating entries', s: 't' }], [],
    [{ v: 'Budgets', s: 'sub' }], head(['Category', 'Currency', 'Monthly limit']),
    ...(s.budgets || []).map((b) => [catOf(b.category, custom).en, b.currency || 'LKR', { v: Number(b.amount), s: 'm' }]), [],
    [{ v: 'Savings goals', s: 'sub' }], head(['Goal', 'Currency', 'Target', 'Saved elsewhere', 'Reach by', 'Accounts']),
    ...(s.goals || []).map((g) => [`${g.emoji || ''} ${g.name}`, g.currency || 'LKR', { v: Number(g.target), s: 'm' }, g.saved || '', g.by || '', (g.account_ids || []).map(accName).join(', ')]), [],
    [{ v: 'Repeating entries', s: 'sub' }], head(['Category', 'Every', 'Next date', 'Amount', 'Account', 'Active']),
    ...(s.recurring || []).map((r) => [catOf(r.template?.category, custom).en, r.every, r.next, r.template?.amount || '', accName(r.template?.account_id), r.active === false ? 'paused' : 'yes'])];
  const years = [[{ v: 'Years shared with TaxMate', s: 't' }], [], head(['Y/A', 'Status', 'Shared on', 'Checked on', 'Note']),
    ...db.years.map((y) => [y.ya, y.status, y.shared_at ? y.shared_at.slice(0, 10) : '', y.reviewed_at ? y.reviewed_at.slice(0, 10) : '', y.client_note || ''])];
  downloadXlsx(`TaxMate_Books_backup_${slug(client.full_name)}_${stamp()}.xlsx`, [
    { name: 'Entries', rows: entries, freeze: 3, widths: [11, 8, 18, 12, 28, 18, 18, 22, 12, 28, 8, 14, 8, 12, 14, 14, 10, 12] },
    { name: 'Accounts', rows: accounts, widths: [24, 14, 14, 8, 18, 16, 14, 12, 14, 8] },
    { name: 'Plan', rows: plan, widths: [28, 10, 14, 14, 12, 30] },
    { name: 'Years', rows: years, widths: [10, 12, 12, 12, 40] },
  ]);
}

/** Read and check a backup file → the parsed object (throws a clear message) */
export async function readBackupFile(file) {
  if (!file) throw new Error('Choose the backup file (.json)');
  if (file.size > 30 * 1024 * 1024) throw new Error('The file is too large');
  let o;
  try { o = JSON.parse(await file.text()); } catch { throw new Error('This is not a TaxMate Books backup file (.json)'); }
  if (o?.format !== BACKUP_FORMAT || !Array.isArray(o.accounts) || !Array.isArray(o.entries)) throw new Error('This is not a TaxMate Books backup file');
  return o;
}

/** What a restore would add: accounts / entries whose id is not in the books now */
export function restorePlan(backup, db, { clientId, admin }) {
  const haveA = new Set(db.accounts.map((a) => a.id)), haveE = new Set(db.entries.map((e) => e.id));
  const locked = new Set(db.years.filter((y) => y.status !== 'open').map((y) => y.ya));
  const otherClient = backup.client?.id && clientId && backup.client.id !== clientId;
  const accounts = backup.accounts.filter((a) => a?.id && !haveA.has(a.id));
  const allAcc = new Set([...haveA, ...accounts.map((a) => a.id)]);
  let skippedLocked = 0;
  const entries = backup.entries.filter((e) => {
    if (!e?.id || haveE.has(e.id) || !allAcc.has(e.account_id) || (e.to_account_id && !allAcc.has(e.to_account_id))) return false;
    if (!admin && locked.has(e.ya)) { skippedLocked += 1; return false; }
    return true;
  });
  return { accounts, entries, skippedLocked, otherClient, settingsMissing: !Object.keys(db.settings || {}).length && Object.keys(backup.settings || {}).length > 0 };
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
/** Add the missing accounts and entries back (ids kept, so running it twice adds nothing) */
export async function restoreBackup(plan, clientId, { settings, v89 = true } = {}) {
  const accKeys = ['id', 'name', 'kind', 'scope', 'bank', 'acno', 'opening_balance', 'opening_date', 'archived', 'sort', ...(v89 ? ['currency'] : [])];
  const entKeys = ['id', 'entry_date', 'kind', 'direction', 'amount', 'account_id', 'to_account_id', 'scope', 'category', 'party', 'description', 'ref_no', 'tax_deducted', 'source',
    ...(v89 ? ['fx_rate', 'to_amount', 'fee', 'recurring_id'] : [])];
  let a = 0, e = 0;
  for (let i = 0; i < plan.accounts.length; i += 200) {
    const rows = plan.accounts.slice(i, i + 200).map((x) => ({ ...pick(x, accKeys), client_id: clientId }));
    const { error } = await supabase.from('books_accounts').insert(rows);
    if (error) throw new Error(`Accounts: ${error.message}`);
    a += rows.length;
  }
  // entries: oldest first, 300 at a time
  const list = [...plan.entries].sort((x, y) => x.entry_date.localeCompare(y.entry_date));
  for (let i = 0; i < list.length; i += 300) {
    const rows = list.slice(i, i + 300).map((x) => ({ ...pick(x, entKeys), client_id: clientId, doc_id: null }));
    const { error } = await supabase.from('books_entries').insert(rows);
    if (error) throw new Error(`Entries (after ${e} added): ${error.message}`);
    e += rows.length;
  }
  if (settings) {
    const { error } = await supabase.from('books_settings').upsert({ client_id: clientId, data: settings, updated_at: new Date().toISOString() });
    if (error) throw new Error(`Settings: ${error.message}`);
  }
  return { accounts: a, entries: e };
}
