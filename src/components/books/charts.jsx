// V89 — TaxMate Books: small SVG charts (no chart library)
// Colours: the validated categorical order (blue, orange, aqua, yellow, magenta, green, violet) — income = slot 1,
// spending = slot 2. Thin marks, rounded data ends, 2px gaps, recessive grid, hover tooltips, legend for 2+ series.
import { useEffect, useRef, useState } from 'react';

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];
export const OTHER = '#a3a3a3';
export const INCOME = SERIES[0], SPEND = SERIES[1];

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const set = () => setW(Math.round(el.getBoundingClientRect().width));
    set();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(set); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
function Tip({ x, y, w, children }) {
  if (x == null) return null;
  const left = Math.min(Math.max(x, 70), w - 70);
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-gray-900/95 px-2.5 py-1.5 text-[11px] text-white shadow-lg" style={{ left, top: y }}>
      {children}
    </div>
  );
}
export function Legend({ items }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-600">
      {items.map((it) => <span key={it.label} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: it.color }} />{it.label}</span>)}
    </div>
  );
}

/** Grouped bars: data [{ label, [key]: value }], series [{ key, label, color }] */
export function BarsChart({ data, series, fmt, fmtShort, height = 200, empty = 'Nothing to show for these dates.' }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const max = niceMax(Math.max(0, ...data.flatMap((d) => series.map((s) => d[s.key] || 0))));
  const padL = 46, padB = 22, padT = 8, H = height;
  const plotW = Math.max(10, W - padL - 4), plotH = H - padB - padT;
  const gw = plotW / Math.max(1, data.length);
  const bw = Math.max(2, Math.min(22, (gw - 6) / series.length - 2));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 42))));
  const allZero = data.every((d) => series.every((s) => !d[s.key]));
  return (
    <div ref={ref} className="relative w-full">
      {allZero ? <div className="flex items-center justify-center text-sm text-gray-400" style={{ height: H }}>{empty}</div> : W > 0 && (
        <svg width={W} height={H} role="img" aria-label={series.map((s) => s.label).join(' and ')} onMouseLeave={() => setHover(null)}>
          {ticks.map((t, i) => { const y = padT + plotH - (t / max) * plotH; return <g key={i}><line x1={padL} x2={W - 4} y1={y} y2={y} stroke="#e5e7eb" strokeWidth="1" />{i > 0 && <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#6b7280">{(fmtShort || fmt)(t)}</text>}</g>; })}
          {data.map((d, i) => {
            const gx = padL + i * gw + (gw - (bw + 2) * series.length + 2) / 2;
            return (
              <g key={d.key || i}>
                {series.map((s, j) => {
                  const v = d[s.key] || 0, h = (v / max) * plotH, x = gx + j * (bw + 2), y = padT + plotH - h;
                  if (h <= 0) return null;
                  const r = Math.min(4, bw / 2, h);
                  return <path key={s.key} fill={s.color} opacity={hover == null || hover === i ? 1 : 0.45} d={`M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${y + h}Z`} />;
                })}
                {i % every === 0 && <text x={padL + i * gw + gw / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="#6b7280">{d.label}</text>}
                <rect x={padL + i * gw} y={padT} width={gw} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              </g>
            );
          })}
          <line x1={padL} x2={W - 4} y1={padT + plotH} y2={padT + plotH} stroke="#9ca3af" strokeWidth="1" />
        </svg>
      )}
      {hover != null && data[hover] && (
        <Tip x={padL + hover * gw + gw / 2} y={padT + 4} w={W}>
          <div className="font-semibold">{data[hover].tip || data[hover].label}</div>
          {series.map((s) => <div key={s.key} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}: <b>{fmt(data[hover][s.key] || 0)}</b></div>)}
        </Tip>
      )}
    </div>
  );
}

/** Donut with a legend list (value + %). items [{ label, v, emoji }] */
export function Donut({ items, fmt, center, size = 170 }) {
  const [hover, setHover] = useState(null);
  const total = items.reduce((s, x) => s + x.v, 0);
  if (!(total > 0)) return <div className="flex h-32 items-center justify-center text-sm text-gray-400">Nothing to show for these dates.</div>;
  const R = size / 2, r = R * 0.62, cx = R, cy = R;
  let a0 = -Math.PI / 2;
  const color = (i, it) => (it.key === '_other' ? OTHER : SERIES[i % SERIES.length]);
  const arcs = items.map((it, i) => {
    const frac = it.v / total, a1 = a0 + frac * Math.PI * 2;
    const gap = items.length > 1 ? Math.min(0.02, frac * Math.PI) : 0;   // 2px-ish surface gap between slices
    const s = a0 + gap / 2, e = a1 - gap / 2, large = e - s > Math.PI ? 1 : 0;
    const p = (ang, rad) => `${cx + rad * Math.cos(ang)},${cy + rad * Math.sin(ang)}`;
    const d = frac >= 0.9999
      ? `M${cx},${cy - R}A${R},${R} 0 1 1 ${cx - 0.01},${cy - R}L${cx - 0.01},${cy - r}A${r},${r} 0 1 0 ${cx},${cy - r}Z`
      : `M${p(s, R)}A${R},${R} 0 ${large} 1 ${p(e, R)}L${p(e, r)}A${r},${r} 0 ${large} 0 ${p(s, r)}Z`;
    a0 = a1;
    return { d, it, i, frac };
  });
  const h = hover != null ? items[hover] : null;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <svg width={size} height={size} className="flex-shrink-0" role="img" aria-label="Share by category" onMouseLeave={() => setHover(null)}>
        {arcs.map(({ d, it, i }) => <path key={it.key || i} d={d} fill={color(i, it)} opacity={hover == null || hover === i ? 1 : 0.4} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />)}
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="11" fill="#6b7280">{h ? `${h.emoji || ''} ${h.label}`.slice(0, 22) : (center || 'Total')}</text>
        <text x={cx} y={cy + 13} textAnchor="middle" fontSize="14" fontWeight="800" fill="#111827">{fmt(h ? h.v : total)}</text>
        {h && <text x={cx} y={cy + 28} textAnchor="middle" fontSize="10" fill="#6b7280">{Math.round((h.v / total) * 100)}%</text>}
      </svg>
      <ul className="w-full min-w-0 flex-1 space-y-1 text-sm">
        {arcs.map(({ it, i, frac }) => (
          <li key={it.key || i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} className={`flex items-center gap-2 rounded-lg px-1.5 py-1 ${hover === i ? 'bg-gray-50' : ''}`}>
            <span className="h-3 w-3 flex-shrink-0 rounded-sm" style={{ background: color(i, it) }} />
            <span className="min-w-0 flex-1 truncate text-gray-700">{it.emoji} {it.label}</span>
            <span className="tabular-nums text-gray-900">{fmt(it.v)}</span>
            <span className="w-10 text-right text-[11px] tabular-nums text-gray-500">{Math.round(frac * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Line with an area wash and a crosshair tooltip. data [{ label, v, tip }] */
export function LineChart({ data, fmt, fmtShort, height = 180, color = SERIES[0] }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  if (!data.length) return <div ref={ref} className="h-24" />;
  const vals = data.map((d) => d.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
  const top = hi > 0 ? niceMax(hi) : hi, bot = lo < 0 ? -niceMax(-lo) : Math.max(0, lo - (hi - lo) * 0.25);
  const padL = 50, padB = 22, padT = 10, H = height;
  const plotW = Math.max(10, W - padL - 8), plotH = H - padB - padT;
  const X = (i) => padL + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
  const Y = (v) => padT + plotH - ((v - bot) / (top - bot || 1)) * plotH;
  const pts = data.map((d, i) => `${X(i)},${Y(d.v)}`).join(' ');
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 48))));
  const ticks = [0, 0.5, 1].map((f) => bot + f * (top - bot));
  const move = (ev) => {
    const box = ev.currentTarget.getBoundingClientRect();
    const x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - box.left;
    const i = Math.round(((x - padL) / plotW) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  return (
    <div ref={ref} className="relative w-full">
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Total over time" onMouseMove={move} onTouchStart={move} onMouseLeave={() => setHover(null)}>
          {ticks.map((t, i) => <g key={i}><line x1={padL} x2={W - 8} y1={Y(t)} y2={Y(t)} stroke="#e5e7eb" /><text x={padL - 6} y={Y(t) + 3} textAnchor="end" fontSize="10" fill="#6b7280">{(fmtShort || fmt)(t)}</text></g>)}
          {bot < 0 && <line x1={padL} x2={W - 8} y1={Y(0)} y2={Y(0)} stroke="#9ca3af" />}
          <polygon points={`${X(0)},${Y(Math.max(bot, 0))} ${pts} ${X(data.length - 1)},${Y(Math.max(bot, 0))}`} fill={color} opacity="0.1" />
          <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {data.map((d, i) => i % every === 0 && <text key={i} x={X(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#6b7280">{d.label}</text>)}
          <circle cx={X(data.length - 1)} cy={Y(data[data.length - 1].v)} r="4" fill={color} stroke="#fff" strokeWidth="2" />
          {hover != null && <><line x1={X(hover)} x2={X(hover)} y1={padT} y2={padT + plotH} stroke="#9ca3af" strokeDasharray="3 3" /><circle cx={X(hover)} cy={Y(data[hover].v)} r="5" fill={color} stroke="#fff" strokeWidth="2" /></>}
        </svg>
      )}
      {hover != null && <Tip x={X(hover)} y={Y(data[hover].v) - 8} w={W}><div className="font-semibold">{data[hover].tip || data[hover].label}</div><b>{fmt(data[hover].v)}</b></Tip>}
    </div>
  );
}

/** Progress bar with a "today" pace marker. state: ok | fast | over */
export function Meter({ pct, pace, state = 'ok' }) {
  const w = Math.min(100, Math.max(0, pct * 100));
  const col = state === 'over' ? 'bg-red-500' : state === 'fast' ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
      <div className={`h-full rounded-full ${col}`} style={{ width: `${w}%` }} />
      {pace != null && <div className="absolute top-0 h-full w-0.5 bg-gray-700/60" style={{ left: `${Math.min(100, pace * 100)}%` }} title="Today" />}
    </div>
  );
}
