// V92 — Settings → Themes: seasonal decorations for the whole app (full admins)
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Sparkles, Save, Loader2, Eye, RotateCcw, CalendarDays, Info } from 'lucide-react';
import { THEMES, THEME_ORDER, themeCfg, loadThemeCfg, saveThemeCfg, previewTheme, activeTheme, previewing, slToday, greetingText } from '../lib/themes';

const md2date = (md) => `${slToday().slice(0, 4)}-${md}`;

export default function ThemesSettings() {
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pv, setPv] = useState(previewing());
  useEffect(() => { loadThemeCfg().then((v) => setCfg(themeCfg(v))); }, []);
  if (!cfg) return <div className="card p-6 text-center text-gray-400"><Loader2 className="mx-auto animate-spin" /></div>;
  const set = (p) => setCfg((c) => ({ ...c, ...p }));
  const setT = (k, p) => setCfg((c) => ({ ...c, themes: { ...c.themes, [k]: { ...c.themes[k], ...p } } }));
  const now = activeTheme(cfg);
  const save = async () => {
    setBusy(true);
    try { await saveThemeCfg(cfg); toast.success('Saved — every client sees it the next time they open TaxMate'); } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  const preview = (k) => { previewTheme(k, 10); setPv(k); toast.success(k ? `Showing ${THEMES[k].name} on this device for 10 minutes` : 'Preview stopped'); };

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Sparkles size={20} className="text-amber-500" />
          <div className="min-w-0 flex-1"><h3 className="font-bold text-primary-900">Seasonal themes</h3>
            <p className="text-xs text-gray-500">Small decorations across the whole app — lights along the top, a few snowflakes / petals, and a greeting clients can close. Shared documents and invoices are never decorated.</p></div>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <span>{cfg.enabled ? 'ON' : 'OFF'}</span>
            <button type="button" role="switch" aria-checked={cfg.enabled} onClick={() => set({ enabled: !cfg.enabled })} className={`relative h-6 w-11 rounded-full transition-colors ${cfg.enabled ? 'bg-emerald-500' : 'bg-gray-300'}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${cfg.enabled ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </label>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-semibold text-gray-600">Which theme
            <select className="input mt-1 text-sm" disabled={!cfg.enabled} value={cfg.mode} onChange={(e) => set({ mode: e.target.value })}>
              <option value="auto">Automatic — by the dates below</option>
              {THEME_ORDER.map((k) => <option key={k} value={k}>Always: {THEMES[k].emoji} {THEMES[k].name}</option>)}
            </select></label>
          <label className="flex items-center gap-2 pt-5 text-sm"><input type="checkbox" className="h-4 w-4" disabled={!cfg.enabled} checked={cfg.falling} onChange={(e) => set({ falling: e.target.checked })} /> Falling snow / petals / sparkles</label>
          <label className="flex items-center gap-2 pt-5 text-sm"><input type="checkbox" className="h-4 w-4" disabled={!cfg.enabled} checked={cfg.greeting} onChange={(e) => set({ greeting: e.target.checked })} /> Show the greeting</label>
        </div>
        <div className={`mt-3 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-sm ${now ? 'bg-emerald-50 text-emerald-900' : 'bg-gray-50 text-gray-600'}`}>
          <CalendarDays size={15} />{now ? <>Showing today ({slToday()}): <b>{now.emoji} {now.name}</b> — “{greetingText(now)}”</> : 'No theme today.'}
        </div>
      </div>

      <div className="card divide-y divide-gray-50">
        {THEME_ORDER.map((k) => {
          const d = THEMES[k], t = cfg.themes[k];
          return (
            <div key={k} className={`grid gap-3 p-4 lg:grid-cols-[13rem_1fr_auto] ${t.on ? '' : 'opacity-70'}`}>
              <div className="flex items-start gap-3">
                <span className="text-3xl">{d.emoji}</span>
                <div><div className="font-semibold text-gray-900">{d.name}</div><div className="text-xs text-gray-500">{d.si}</div>
                  <div className="mt-1 flex gap-0.5">{d.lights.map((c, i) => <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />)}</div>
                  {d.varies && <div className="mt-1 text-[11px] text-amber-700">Date changes each year — set it</div>}</div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex items-end gap-2">
                  <label className="flex-1 text-[11px] font-semibold text-gray-500">From<input type="date" className="input mt-0.5 py-1 text-sm" value={md2date(t.from)} onChange={(e) => e.target.value && setT(k, { from: e.target.value.slice(5) })} /></label>
                  <label className="flex-1 text-[11px] font-semibold text-gray-500">To<input type="date" className="input mt-0.5 py-1 text-sm" value={md2date(t.to)} onChange={(e) => e.target.value && setT(k, { to: e.target.value.slice(5) })} /></label>
                </div>
                <div className="grid gap-1">
                  <input className="input py-1 text-sm" maxLength={80} value={t.en} onChange={(e) => setT(k, { en: e.target.value })} aria-label={`${d.name} greeting (English)`} placeholder="Greeting (English)" />
                  <input className="input py-1 text-sm" maxLength={80} value={t.siText} onChange={(e) => setT(k, { siText: e.target.value })} aria-label={`${d.name} greeting (Sinhala)`} placeholder="Greeting (සිංහල)" />
                </div>
              </div>
              <div className="flex items-center gap-2 lg:flex-col lg:items-end">
                <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-4 w-4" checked={t.on} onChange={(e) => setT(k, { on: e.target.checked })} /> On</label>
                <button type="button" onClick={() => preview(k)} className="btn-secondary py-1 text-xs"><Eye size={13} /> Preview</button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={save} className="btn-primary">{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save themes</button>
        {pv && <button type="button" onClick={() => preview(null)} className="btn-secondary text-sm"><RotateCcw size={14} /> Stop preview</button>}
        <span className="flex items-center gap-1 text-xs text-gray-500"><Info size={13} /> Year is ignored — only the day and month are used. If two themes overlap, the one higher in this list wins.</span>
      </div>
    </div>
  );
}
