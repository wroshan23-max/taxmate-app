// V92 — seasonal decorations over the whole app (lights along the top, a few falling flakes / petals,
// lanterns for Vesak / Poson, and a small greeting). Never blocks clicks; no motion with reduced motion.
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { activeTheme, cachedTheme, loadThemeCfg, previewing, previewTheme, greetingText, themeCfg, THEMES, slToday } from '../lib/themes';

// never on documents shared with outsiders (a client's customer invoice, a signing page, a verify page)
const PLAIN = /^\/(share|d|notice|i|e|verify)\//;
const hiddenKey = (k) => `tm_theme_hide_${k}_${slToday().slice(0, 4)}`;
const isHidden = (k) => { try { return localStorage.getItem(hiddenKey(k)) === '1'; } catch { return false; } };

export default function SeasonalLayer() {
  const { pathname } = useLocation();
  const [cfg, setCfg] = useState(cachedTheme);
  const [tick, setTick] = useState(0);
  const [closed, setClosed] = useState(false);
  // the greeting shows once per visit for a few seconds, so it never sits on top of buttons
  const [greet, setGreet] = useState(() => { try { return sessionStorage.getItem('tm_theme_greeted') !== '1'; } catch { return true; } });
  useEffect(() => {
    if (!greet) return undefined;
    const t = setTimeout(() => { setGreet(false); try { sessionStorage.setItem('tm_theme_greeted', '1'); } catch { /* ignore */ } }, 8000);
    return () => clearTimeout(t);
  }, [greet]);
  useEffect(() => {
    let stop = false;
    loadThemeCfg().then((v) => { if (!stop) setCfg(v); }).catch(() => {});
    const on = () => { setCfg(cachedTheme()); setTick((t) => t + 1); setClosed(false); setGreet(true); };
    window.addEventListener('tm-theme-change', on);
    window.addEventListener('storage', on);
    return () => { stop = true; window.removeEventListener('tm-theme-change', on); window.removeEventListener('storage', on); };
  }, []);
  const theme = useMemo(() => {
    const pk = previewing();
    if (pk) { const c = themeCfg(cfg); return { key: pk, ...THEMES[pk], ...c.themes[pk], preview: true }; }
    return activeTheme(cfg);
  }, [cfg, tick]); // eslint-disable-line react-hooks/exhaustive-deps -- tick re-reads the preview
  const c = themeCfg(cfg);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const small = typeof window !== 'undefined' && window.innerWidth < 640;
  const flakes = useMemo(() => {
    const n = small ? 9 : 16;
    return Array.from({ length: n }, (_, i) => ({ left: (i * 97) % 100 + ((i * 37) % 7) / 10, delay: -((i * 3.7) % 14), dur: 11 + ((i * 5) % 9), size: 10 + ((i * 7) % 9), drift: ((i % 5) - 2) * 14 }));
  }, [small]);
  if (!theme || PLAIN.test(pathname) || (!theme.preview && isHidden(theme.key))) return null;
  const lights = theme.lights || [];
  const bulbs = Array.from({ length: small ? 14 : 30 }, (_, i) => lights[i % lights.length]);
  const close = () => { try { localStorage.setItem(hiddenKey(theme.key), '1'); } catch { /* ignore */ } setClosed(true); if (theme.preview) previewTheme(null); };
  if (closed) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[45] overflow-hidden print:hidden" aria-hidden="true" data-theme-season={theme.key}>
      {/* string of lights along the top */}
      <svg className="absolute left-0 top-0 h-5 w-full" viewBox="0 0 1000 20" preserveAspectRatio="none">
        <path d={`M0,4 ${bulbs.map((_, i) => `Q${(i + 0.5) * (1000 / bulbs.length)},${12} ${(i + 1) * (1000 / bulbs.length)},4`).join(' ')}`} fill="none" stroke="#334155" strokeOpacity="0.35" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="absolute left-0 right-0 top-0 flex justify-around px-1">
        {bulbs.map((col, i) => (
          <span key={i} className={reduce ? '' : 'tm-twinkle'} style={{ marginTop: 6, width: 7, height: 10, borderRadius: '50% 50% 45% 45%', background: col, boxShadow: `0 0 6px 1px ${col}`, animationDelay: `${(i % 6) * 0.35}s`, display: 'block' }} />
        ))}
      </div>
      {/* lanterns (Vesak / Poson) */}
      {theme.lanterns && (
        <div className="absolute right-3 top-3 flex gap-3 sm:right-8">
          {(small ? [0, 1] : [0, 1, 2]).map((i) => (
            <div key={i} className={reduce ? '' : 'tm-sway'} style={{ animationDelay: `${i * 0.8}s`, transformOrigin: 'top center' }}>
              <div style={{ width: 1, height: 14 + i * 10, background: '#94a3b8', margin: '0 auto' }} />
              <svg width="26" height="34" viewBox="0 0 26 34"><polygon points="13,0 26,9 26,25 13,34 0,25 0,9" fill={lights[i % lights.length]} fillOpacity="0.85" stroke="#b45309" strokeWidth="1" /><polygon points="13,6 20,11 20,23 13,28 6,23 6,11" fill="#fff" fillOpacity="0.5" /></svg>
            </div>
          ))}
        </div>
      )}
      {/* a few falling flakes / petals / sparkles */}
      {theme.fall && c.falling && !reduce && flakes.map((f, i) => (
        <span key={i} className="tm-fall absolute top-0 select-none" style={{ left: `${f.left}%`, fontSize: f.size, color: theme.fallColor, opacity: 0.75, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, '--tm-drift': `${f.drift}px` }}>
          {theme.fall[i % theme.fall.length]}
        </span>
      ))}
      {/* greeting */}
      {(c.greeting || theme.preview) && greet && (
        <div className="tm-greet pointer-events-auto absolute bottom-4 left-1/2 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/70 bg-white/90 py-1 pl-3 pr-1 text-xs font-semibold text-gray-800 shadow-lg backdrop-blur">
          <span className="text-base">{theme.emoji}</span>
          <span className="truncate">{greetingText(theme)} <span className="font-normal text-gray-500">· {theme.siText}</span>{theme.preview ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">preview</span> : null}</span>
          <button type="button" onClick={close} className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Hide decorations" title="Hide decorations on this device"><X size={13} /></button>
        </div>
      )}
    </div>
  );
}
