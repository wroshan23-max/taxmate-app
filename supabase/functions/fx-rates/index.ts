// ═══════════════════════════════════════════════════════════════════════════
//  V89 — fx-rates: daily exchange rates for TaxMate Books
//  Fetches the latest rates (per 1 US dollar) from open.er-api.com — "Rates By Exchange Rate API",
//  https://www.exchangerate-api.com — and keeps one row per day in public.fx_rates.
//  The upstream service is asked at most once every 6 hours; any other call just answers with the
//  stored day. Called by the daily job (taxmate-fx-rates) and by the app when the stored rates are old.
//  No secrets needed beyond the built-in SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.
// ═══════════════════════════════════════════════════════════════════════════
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const STALE_MS = 6 * 3600 * 1000;
const SOURCE = 'https://open.er-api.com/v6/latest/USD';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: last } = await admin.from('fx_rates').select('day, fetched_at').order('day', { ascending: false }).limit(1).maybeSingle();
    if (last && Date.now() - Date.parse(last.fetched_at) < STALE_MS) return reply({ ok: true, day: last.day, fresh: false });

    const r = await fetch(SOURCE, { headers: { Accept: 'application/json' } });
    if (!r.ok) return reply({ ok: false, error: `Rates service answered ${r.status}`, day: last?.day ?? null });
    const j = await r.json();
    const src = j?.rates;
    if (j?.result !== 'success' || !src || typeof src !== 'object') return reply({ ok: false, error: 'Rates service gave no rates', day: last?.day ?? null });
    // sanity checks — never store nonsense
    const lkr = Number(src.LKR), krw = Number(src.KRW);
    if (!(lkr > 150 && lkr < 1000) || !(krw > 500 && krw < 3000)) return reply({ ok: false, error: 'Rates look wrong — not stored', day: last?.day ?? null });
    const rates: Record<string, number> = {};
    for (const [k, v] of Object.entries(src)) {
      const n = Number(v);
      if (/^[A-Z]{3}$/.test(k) && Number.isFinite(n) && n > 0) rates[k] = n;
    }
    const unix = Number(j.time_last_update_unix) || Math.floor(Date.now() / 1000);
    const day = new Date(unix * 1000).toISOString().slice(0, 10);
    const { error } = await admin.from('fx_rates').upsert({ day, base: 'USD', rates, source: 'open.er-api.com', fetched_at: new Date().toISOString() });
    if (error) return reply({ ok: false, error: error.message, day: last?.day ?? null });
    return reply({ ok: true, day, fresh: true, count: Object.keys(rates).length });
  } catch (e) {
    return reply({ ok: false, error: String((e as Error)?.message ?? e) });
  }
});
