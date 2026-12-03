// ═══════════════════════════════════════════════════════════════════════════
//  V92 — Seasonal themes for the whole app (client portal, admin, public pages)
//  Settings → Themes (full admins). Stored in app_settings key 'theme' (everyone may read it).
//  mode 'auto' → the theme whose dates include today (Sri Lanka date) · a theme key → always that one.
//  Small, light decorations only: a string of lights at the top, a few falling flakes / petals / sparkles,
//  and a small greeting the viewer can close. No motion when the device asks for reduced motion.
// ═══════════════════════════════════════════════════════════════════════════
import { supabase } from './supabase';

/** from / to are 'MM-DD' (inclusive; may wrap the new year). varies = the date changes every year (set it in Settings). */
export const THEMES = {
  new_year: {
    name: 'New Year', si: 'නව වසර', emoji: '🎆', from: '01-01', to: '01-07', on: true,
    en: 'Happy New Year {year}!', siText: 'සුබ නව වසරක් වේවා!',
    lights: ['#f59e0b', '#fde68a', '#fbbf24', '#ffffff'], fall: ['✨', '⭐', '✦'], fallColor: '#d4a017',
  },
  independence: {
    name: 'Independence Day', si: 'නිදහස් දිනය', emoji: '🇱🇰', from: '02-04', to: '02-04', on: true,
    en: 'Happy Independence Day!', siText: 'සුබ නිදහස් දිනයක් වේවා!',
    lights: ['#8d153a', '#ffbe29', '#00534e', '#eb7400'], fall: null,
  },
  avurudu: {
    name: 'Sinhala & Tamil New Year', si: 'සිංහල හා දෙමළ අලුත් අවුරුද්ද', emoji: '🪔', from: '04-10', to: '04-16', on: true,
    en: 'Happy Sinhala & Tamil New Year!', siText: 'සුබ අලුත් අවුරුද්දක් වේවා!',
    lights: ['#ea580c', '#facc15', '#dc2626', '#16a34a'], fall: ['●', '•'], fallColor: '#dc2626',
  },
  vesak: {
    name: 'Vesak', si: 'වෙසක්', emoji: '🏮', from: '05-20', to: '05-24', on: false, varies: true,
    en: 'Happy Vesak!', siText: 'සුබ වෙසක් මංගල්‍යයක් වේවා!',
    lights: ['#fde047', '#fb923c', '#f9a8d4', '#ffffff'], fall: null, lanterns: true,
  },
  poson: {
    name: 'Poson', si: 'පොසොන්', emoji: '🪷', from: '06-18', to: '06-21', on: false, varies: true,
    en: 'Happy Poson!', siText: 'සුබ පොසොන් මංගල්‍යයක් වේවා!',
    lights: ['#fde047', '#ffffff', '#fdba74', '#f9a8d4'], fall: null, lanterns: true,
  },
  eid: {
    name: 'Eid', si: 'රාමසාන්', emoji: '🌙', from: '03-19', to: '03-21', on: false, varies: true,
    en: 'Eid Mubarak!', siText: 'සුබ රාමසාන් උත්සවයක් වේවා!',
    lights: ['#059669', '#fbbf24', '#ffffff', '#10b981'], fall: ['✦', '☾'], fallColor: '#059669',
  },
  deepavali: {
    name: 'Deepavali', si: 'දීපවාලි', emoji: '🪔', from: '11-08', to: '11-09', on: false, varies: true,
    en: 'Happy Deepavali!', siText: 'සුබ දීපවාලියක් වේවා!',
    lights: ['#f97316', '#facc15', '#ef4444', '#a855f7'], fall: ['✦', '✧'], fallColor: '#f59e0b',
  },
  christmas: {
    name: 'Christmas', si: 'නත්තල', emoji: '🎄', from: '12-01', to: '12-31', on: true,
    en: 'Merry Christmas & Happy Holidays!', siText: 'සුබ නත්තලක් වේවා!',
    lights: ['#dc2626', '#16a34a', '#facc15', '#2563eb'], fall: ['❄', '❅', '❆'], fallColor: '#93c5fd',
  },
};
export const THEME_ORDER = ['new_year', 'independence', 'avurudu', 'vesak', 'poson', 'eid', 'deepavali', 'christmas'];
export const DEFAULT_THEME_CFG = { enabled: true, mode: 'auto', falling: true, greeting: true, themes: {} };

/** Settings merged with the defaults of each theme */
export function themeCfg(saved) {
  const c = { ...DEFAULT_THEME_CFG, ...(saved || {}) };
  const themes = {};
  for (const k of THEME_ORDER) {
    const d = THEMES[k], s = c.themes?.[k] || {};
    themes[k] = { on: s.on ?? d.on, from: s.from || d.from, to: s.to || d.to, en: s.en || d.en, siText: s.siText || d.siText };
  }
  return { ...c, themes };
}
export const slToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const inRange = (md, from, to) => (from <= to ? md >= from && md <= to : md >= from || md <= to);

/** The theme to show today → { key, ...definition, ...settings } or null */
export function activeTheme(saved, today = slToday()) {
  const c = themeCfg(saved);
  if (!c.enabled) return null;
  if (c.mode && c.mode !== 'auto' && THEMES[c.mode]) return { key: c.mode, ...THEMES[c.mode], ...c.themes[c.mode] };
  const md = today.slice(5, 10);
  const k = THEME_ORDER.find((x) => c.themes[x].on && inRange(md, c.themes[x].from, c.themes[x].to));
  return k ? { key: k, ...THEMES[k], ...c.themes[k] } : null;
}
export const greetingText = (t, today = slToday()) => String(t.en || '').replace('{year}', today.slice(0, 4));

// ─── storage ─────────────────────────────────────────────
const CACHE = 'tm_theme_cfg';
export const PREVIEW = 'tm_theme_preview';   // { key, until } — admin preview on this device
export function cachedTheme() { try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { return null; } }
export async function loadThemeCfg() {
  // public_theme() (V92 script) works for everyone, signed in or not; before the script, admins can still read the row
  let { data, error } = await supabase.rpc('public_theme');
  if (error) ({ data, error } = await supabase.from('app_settings').select('value').eq('key', 'theme').maybeSingle().then((r) => ({ data: r.data?.value ?? null, error: r.error })));
  if (error) return cachedTheme();
  const v = data || null;
  try { localStorage.setItem(CACHE, JSON.stringify(v)); } catch { /* private mode */ }
  return v;
}
export async function saveThemeCfg(cfg) {
  const { error } = await supabase.from('app_settings').upsert({ key: 'theme', value: cfg, updated_at: new Date().toISOString() });
  if (error) throw new Error(/row-level/.test(error.message) ? 'Only a full admin can change themes.' : error.message);
  try { localStorage.setItem(CACHE, JSON.stringify(cfg)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('tm-theme-change'));
}
export function previewTheme(key, minutes = 10) {
  try { if (key) localStorage.setItem(PREVIEW, JSON.stringify({ key, until: Date.now() + minutes * 60e3 })); else localStorage.removeItem(PREVIEW); } catch { /* ignore */ }
  window.dispatchEvent(new Event('tm-theme-change'));
}
export function previewing() {
  try { const p = JSON.parse(localStorage.getItem(PREVIEW) || 'null'); return p && p.until > Date.now() && THEMES[p.key] ? p.key : null; } catch { return null; }
}
