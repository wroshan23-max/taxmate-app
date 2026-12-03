-- ═══════════════════════════════════════════════════════════════════════════
--  V89 — TaxMate Books: multi-currency, exchange rates, money sent home,
--        daily reminders and a monthly summary
--
--  • Every money account has a currency (LKR, KRW, USD, AED …). Entries are kept in the
--    account's currency with the rate (Rs. per 1 unit) and the rupee amount (amount_lkr) —
--    the rupee amount is what goes to the tax sheet and the A&L.
--  • Transfers between accounts in different currencies (e.g. sending won home to a rupee
--    account) keep the amount sent, the amount received and the fee.
--  • fx_rates: one row of daily rates (per 1 US dollar) filled by the "fx-rates" Edge Function.
--    books_fx(cur, day) gives Rs. per 1 unit on (or nearest before) that day.
--  • Reminders (hourly job, in the client's own time zone): "record today's money" push at the hour
--    they chose (only if nothing was recorded that day) and a summary of last month on the 1st.
--
--  Needs V88 (TaxMate Books). Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Currency on accounts and entries ═══════════════════════════════════
ALTER TABLE public.books_accounts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'LKR';
DO $$ BEGIN
  ALTER TABLE public.books_accounts ADD CONSTRAINT books_accounts_currency_chk CHECK (currency ~ '^[A-Z]{3}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.books_entries
  ADD COLUMN IF NOT EXISTS currency     TEXT NOT NULL DEFAULT 'LKR',
  ADD COLUMN IF NOT EXISTS fx_rate      NUMERIC(18,8),        -- Rs. per 1 unit of the account currency (1 for LKR)
  ADD COLUMN IF NOT EXISTS amount_lkr   NUMERIC(16,2),        -- amount × rate
  ADD COLUMN IF NOT EXISTS to_amount    NUMERIC(14,2),        -- transfer: amount received in the other account's currency
  ADD COLUMN IF NOT EXISTS to_currency  TEXT,
  ADD COLUMN IF NOT EXISTS fee          NUMERIC(14,2) NOT NULL DEFAULT 0,   -- transfer: fee charged, in the sending account's currency
  ADD COLUMN IF NOT EXISTS recurring_id TEXT;                 -- added from a repeating entry
UPDATE public.books_entries SET fx_rate = 1 WHERE fx_rate IS NULL;
UPDATE public.books_entries SET amount_lkr = round(amount * fx_rate, 2) WHERE amount_lkr IS NULL;
UPDATE public.books_entries SET to_amount = amount, to_currency = currency WHERE kind = 'transfer' AND to_amount IS NULL;
DO $$ BEGIN
  ALTER TABLE public.books_entries ADD CONSTRAINT books_entries_fx_chk CHECK (
    currency ~ '^[A-Z]{3}$' AND (to_currency IS NULL OR to_currency ~ '^[A-Z]{3}$')
    AND fx_rate > 0 AND fx_rate < 1000000 AND amount_lkr IS NOT NULL
    AND (to_amount IS NULL OR (to_amount > 0 AND to_amount < 1e12)) AND fee >= 0 AND fee < 1e12
    AND (recurring_id IS NULL OR recurring_id ~ '^[a-z0-9_]{1,40}$'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ═══ 2. Daily exchange rates ══════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.fx_rates (
  day        DATE PRIMARY KEY,
  base       TEXT NOT NULL DEFAULT 'USD',
  rates      JSONB NOT NULL CHECK (jsonb_typeof(rates) = 'object'),   -- units of each currency per 1 base
  source     TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.fx_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "FX rates read" ON public.fx_rates;
CREATE POLICY "FX rates read" ON public.fx_rates FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.fx_rates FROM anon;
GRANT SELECT ON public.fx_rates TO authenticated;

-- Rs. per 1 unit of p_cur on p_day (the nearest day on or before it; else the nearest after)
CREATE OR REPLACE FUNCTION public.books_fx(p_cur TEXT, p_day DATE DEFAULT NULL)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN upper(p_cur) = 'LKR' THEN 1::numeric ELSE (
    SELECT round((rates->>'LKR')::numeric / nullif((rates->>upper(p_cur))::numeric, 0), 8)
      FROM public.fx_rates
     WHERE rates ? 'LKR' AND rates ? upper(p_cur)
     ORDER BY (day > coalesce(p_day, public._sl_today())), abs(day - coalesce(p_day, public._sl_today()))
     LIMIT 1) END;
$$;
REVOKE ALL ON FUNCTION public.books_fx(TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_fx(TEXT, DATE) TO authenticated;

-- Several at once: { latest_day, latest: {KRW: 0.2196, …}, days: { "2026-03-31": {KRW: …} } }
CREATE OR REPLACE FUNCTION public.books_rates(p_curs TEXT[], p_days DATE[] DEFAULT '{}')
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE out JSONB := '{}'::jsonb; d DATE; c TEXT; lat JSONB := '{}'::jsonb; dd JSONB := '{}'::jsonb; one JSONB;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF coalesce(array_length(p_curs, 1), 0) > 40 OR coalesce(array_length(p_days, 1), 0) > 40 THEN RAISE EXCEPTION 'Too many'; END IF;
  FOREACH c IN ARRAY coalesce(p_curs, '{}') LOOP
    IF c ~ '^[A-Z]{3}$' THEN lat := lat || jsonb_build_object(c, public.books_fx(c, NULL)); END IF;
  END LOOP;
  FOREACH d IN ARRAY coalesce(p_days, '{}') LOOP
    one := '{}'::jsonb;
    FOREACH c IN ARRAY coalesce(p_curs, '{}') LOOP
      IF c ~ '^[A-Z]{3}$' THEN one := one || jsonb_build_object(c, public.books_fx(c, d)); END IF;
    END LOOP;
    dd := dd || jsonb_build_object(d::text, one);
  END LOOP;
  RETURN jsonb_build_object('latest_day', (SELECT max(day) FROM public.fx_rates), 'fetched_at', (SELECT max(fetched_at) FROM public.fx_rates),
                            'latest', lat, 'days', dd);
END $$;
REVOKE ALL ON FUNCTION public.books_rates(TEXT[], DATE[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_rates(TEXT[], DATE[]) TO authenticated;

-- ═══ 3. Entry rules: currency from the account, rate, rupee amount, transfers across currencies ═══
CREATE OR REPLACE FUNCTION public._books_entry_trg() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE acl UUID; tcl UUID; acur TEXT; tcur TEXT; staff BOOLEAN := public.is_admin();
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT staff AND NOT public._books_year_open(OLD.client_id, OLD.ya) THEN
    RAISE EXCEPTION 'Y/A % is shared with TaxMate and locked. Ask TaxMate to re-open it.', OLD.ya;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT client_id, currency INTO acl, acur FROM public.books_accounts WHERE id = NEW.account_id;
  IF acl IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;
  NEW.currency := acur;
  IF NEW.to_account_id IS NOT NULL THEN
    SELECT client_id, currency INTO tcl, tcur FROM public.books_accounts WHERE id = NEW.to_account_id;
    IF tcl IS DISTINCT FROM acl THEN RAISE EXCEPTION 'Both accounts must be yours'; END IF;
    NEW.to_currency := tcur;
    IF tcur = acur THEN NEW.to_amount := NEW.amount;
    ELSIF NEW.to_amount IS NULL OR NEW.to_amount <= 0 THEN RAISE EXCEPTION 'Enter the amount received in % (the other account''s currency)', tcur;
    END IF;
  ELSE
    NEW.to_amount := NULL; NEW.to_currency := NULL;
  END IF;
  IF NEW.kind <> 'transfer' THEN NEW.fee := 0; END IF;
  NEW.fee := coalesce(NEW.fee, 0);
  NEW.client_id := acl;
  NEW.ya := public._books_ya(NEW.entry_date);
  -- rate: LKR = 1; otherwise the rate given, or the day's rate from fx_rates
  IF acur = 'LKR' THEN NEW.fx_rate := 1;
  ELSIF NEW.fx_rate IS NULL OR NEW.fx_rate <= 0 THEN
    NEW.fx_rate := public.books_fx(acur, NEW.entry_date);
    IF NEW.fx_rate IS NULL THEN RAISE EXCEPTION 'Enter the exchange rate (Rs. per 1 %)', acur; END IF;
  END IF;
  -- a transfer from a foreign account into a rupee account: the real rate is what arrived
  IF NEW.kind = 'transfer' AND acur <> 'LKR' AND tcur = 'LKR' AND NEW.to_amount IS NOT NULL THEN
    NEW.fx_rate := round(NEW.to_amount / NEW.amount, 8);
  END IF;
  NEW.amount_lkr := round(NEW.amount * NEW.fx_rate, 2);
  IF NEW.kind = 'income' THEN NEW.direction := 'in'; ELSIF NEW.kind IN ('expense', 'transfer') THEN NEW.direction := 'out'; END IF;
  IF NEW.kind <> 'income' THEN NEW.tax_deducted := 0; END IF;
  IF NOT staff AND NOT public._books_year_open(NEW.client_id, NEW.ya) THEN
    RAISE EXCEPTION 'Y/A % is shared with TaxMate and locked. Ask TaxMate to re-open it.', NEW.ya;
  END IF;
  IF NEW.entry_date > public._sl_today() + 31 THEN RAISE EXCEPTION 'The date is too far in the future'; END IF;
  NEW.party := nullif(trim(NEW.party), ''); NEW.description := nullif(trim(NEW.description), ''); NEW.ref_no := nullif(trim(NEW.ref_no), '');
  NEW.updated_at := NOW(); NEW.updated_by := auth.uid();
  IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid(); NEW.created_at := NOW();
  ELSE NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_entry ON public.books_entries;
CREATE TRIGGER trg_books_entry BEFORE INSERT OR UPDATE OR DELETE ON public.books_entries FOR EACH ROW EXECUTE FUNCTION public._books_entry_trg();

-- Account: currency fixed once it has entries
CREATE OR REPLACE FUNCTION public._books_account_trg() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id THEN RAISE EXCEPTION 'Account owner cannot change'; END IF;
  NEW.currency := upper(coalesce(nullif(trim(NEW.currency), ''), 'LKR'));
  IF TG_OP = 'UPDATE' AND NEW.currency IS DISTINCT FROM OLD.currency
     AND EXISTS (SELECT 1 FROM public.books_entries WHERE account_id = OLD.id OR to_account_id = OLD.id) THEN
    RAISE EXCEPTION 'This account already has entries — its currency cannot change. Open a new account for %.', NEW.currency;
  END IF;
  NEW.name := trim(NEW.name); NEW.bank := nullif(trim(NEW.bank), ''); NEW.acno := nullif(trim(NEW.acno), '');
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_account ON public.books_accounts;
CREATE TRIGGER trg_books_account BEFORE INSERT OR UPDATE ON public.books_accounts FOR EACH ROW EXECUTE FUNCTION public._books_account_trg();

-- ═══ 4. Settings: room for budgets, goals, repeating entries, saved reports; reminder log ═══
ALTER TABLE public.books_settings DROP CONSTRAINT IF EXISTS books_settings_data_check;
ALTER TABLE public.books_settings ADD CONSTRAINT books_settings_data_check CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 120000);
ALTER TABLE public.books_settings ADD COLUMN IF NOT EXISTS last_daily_push DATE;
ALTER TABLE public.books_settings ADD COLUMN IF NOT EXISTS last_month_push TEXT;

-- ═══ 5. Reminders (runs every hour) ═══════════════════════════════════════
-- data.reminders = { daily: bool, hour: 0-23, monthly: bool (default on), tz: 'Asia/Seoul' }
-- data.display_currency = 'KRW' → the monthly summary also shows that currency
CREATE OR REPLACE FUNCTION public._books_reminders() RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; tz TEXT; loc TIMESTAMP; rm JSONB; sent INT := 0; m0 DATE; m1 DATE; inc NUMERIC; exp NUMERIC; cnt INT;
        dc TEXT; rate NUMERIC; body TEXT; mon TEXT;
BEGIN
  FOR r IN
    SELECT c.id AS cid, s.data, s.last_daily_push, s.last_month_push
      FROM public.clients c
      LEFT JOIN public.books_settings s ON s.client_id = c.id
     WHERE EXISTS (SELECT 1 FROM public.books_accounts a WHERE a.client_id = c.id)
       AND public._books_on(c.id)
  LOOP
    BEGIN
      rm := coalesce(r.data->'reminders', '{}'::jsonb);
      tz := coalesce(nullif(rm->>'tz', ''), 'Asia/Colombo');
      IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = tz) THEN tz := 'Asia/Colombo'; END IF;
      loc := NOW() AT TIME ZONE tz;

      -- daily: at the chosen hour, only when nothing was recorded today (their date)
      IF coalesce((rm->>'daily')::boolean, false)
         AND extract(hour FROM loc)::int = least(23, greatest(0, coalesce((rm->>'hour')::int, 20)))
         AND (r.last_daily_push IS NULL OR r.last_daily_push < loc::date)
         AND NOT EXISTS (SELECT 1 FROM public.books_entries e WHERE e.client_id = r.cid AND (e.created_at AT TIME ZONE tz)::date = loc::date)
         AND NOT (coalesce(r.data->'checkins', '[]'::jsonb) ? (loc::date)::text) THEN
        PERFORM public._push_send('client', r.cid, '📒 Record today''s money',
          'Takes 30 seconds — add today''s income and spending and keep your streak 🔥 · අද ආදායම් / වියදම් සටහන් කරන්න',
          '/client/books?add=1', 'books-daily');
        INSERT INTO public.books_settings (client_id, last_daily_push) VALUES (r.cid, loc::date)
        ON CONFLICT (client_id) DO UPDATE SET last_daily_push = loc::date;
        sent := sent + 1;
      END IF;

      -- monthly summary: on the 1st from 9 am (their time), once
      IF coalesce((rm->>'monthly')::boolean, true) AND extract(day FROM loc)::int = 1 AND extract(hour FROM loc)::int >= 9
         AND r.last_month_push IS DISTINCT FROM to_char(loc, 'YYYY-MM') THEN
        m1 := date_trunc('month', loc)::date; m0 := (m1 - interval '1 month')::date;
        SELECT coalesce(sum(amount_lkr) FILTER (WHERE kind = 'income'), 0), coalesce(sum(amount_lkr) FILTER (WHERE kind = 'expense'), 0)
               + coalesce(sum(round(fee * fx_rate, 2)) FILTER (WHERE kind = 'transfer'), 0), count(*)
          INTO inc, exp, cnt
          FROM public.books_entries WHERE client_id = r.cid AND entry_date >= m0 AND entry_date < m1;
        IF cnt > 0 THEN
          mon := to_char(m0, 'FMMonth YYYY');
          body := 'Income Rs. ' || to_char(inc, 'FM999,999,999,990') || ' · Spent Rs. ' || to_char(exp, 'FM999,999,999,990')
               || ' · ' || CASE WHEN inc >= exp THEN 'Saved Rs. ' ELSE 'Over by Rs. ' END || to_char(abs(inc - exp), 'FM999,999,999,990');
          dc := upper(coalesce(r.data->>'display_currency', 'LKR'));
          IF dc ~ '^[A-Z]{3}$' AND dc <> 'LKR' THEN
            rate := public.books_fx(dc, m1 - 1);
            IF rate IS NOT NULL AND rate > 0 THEN
              body := body || ' (≈ ' || dc || ' ' || to_char(round(inc / rate), 'FM999,999,999,990') || ' in / '
                   || to_char(round(exp / rate), 'FM999,999,999,990') || ' out)';
            END IF;
          END IF;
          PERFORM public._notify_client(r.cid, 'books', '📊 Your ' || mon || ' summary', body || '. Open TaxMate Books for the charts.', '/client/books?tab=reports');
          sent := sent + 1;
        END IF;
        INSERT INTO public.books_settings (client_id, last_month_push) VALUES (r.cid, to_char(loc, 'YYYY-MM'))
        ON CONFLICT (client_id) DO UPDATE SET last_month_push = to_char(loc, 'YYYY-MM');
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'books reminder % failed: %', r.cid, SQLERRM;   -- one client never stops the rest
    END;
  END LOOP;
  RETURN sent;
END $$;
REVOKE ALL ON FUNCTION public._books_reminders() FROM PUBLIC, anon, authenticated;

-- ═══ 6. Jobs: reminders every hour; exchange rates once a day (the app also refreshes when stale) ═══
DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('taxmate-books-reminders', 'taxmate-fx-rates');
  PERFORM cron.schedule('taxmate-books-reminders', '4 * * * *', 'SELECT public._books_reminders();');
  PERFORM cron.schedule('taxmate-fx-rates', '17 1 * * *', $job$                         -- 06:47 Sri Lanka time
    SELECT net.http_post(
      url := 'https://qipehxixvulvrubjifvi.supabase.co/functions/v1/fx-rates',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFpcGVoeGl4dnVsdnJ1YmppZnZpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE5MTE3NTUsImV4cCI6MjEwNzQ4Nzc1NX0.52tQGPTJTBVAsH7QPeyRNRBbrYCYbi9lDSfaoPSWlu4'),
      body := '{"action":"refresh"}'::jsonb, timeout_milliseconds := 30000);
  $job$);
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function THEN
  RAISE NOTICE 'pg_cron / pg_net not available — reminders and daily rates need them';
END $$;

-- ═══ 7. Add-on description mentions the new features ═════════════════════
UPDATE public.app_settings SET value = jsonb_set(value, '{addons}', (
  SELECT jsonb_agg(CASE WHEN a->>'key' = 'books' THEN a || jsonb_build_object(
    'tagline', 'Record daily income & expenses in rupees, won or any currency — business and personal kept apart — and file your tax with one click on 31 March',
    'features', jsonb_build_array('Cash, bank, card and mobile-wallet accounts in any currency (KRW, USD, AED …) with daily exchange rates',
      'Money sent home: amount sent, rupees received, rate and fee', 'Income, expenses, transfers, assets, investments and loans',
      'Business and personal kept separate', 'Charts and reports you can customise', 'Budgets, savings goals and repeating entries',
      'Daily reminder and a monthly summary', 'Share the year with TaxMate — your return is prepared from it'))
    ELSE a END) FROM jsonb_array_elements(value->'addons') a))
WHERE key = 'addons' AND jsonb_typeof(value->'addons') = 'array';

-- ✅ Check (one row — every column should be true)
SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'books_entries' AND column_name = 'amount_lkr') AS currency_columns,
       NOT EXISTS (SELECT 1 FROM public.books_entries WHERE amount_lkr IS NULL OR fx_rate IS NULL) AS old_entries_converted,
       to_regclass('public.fx_rates') IS NOT NULL AS fx_table,
       public.books_fx('LKR', NULL) = 1 AS fx_function,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = '_books_reminders') AS reminders_ready;
