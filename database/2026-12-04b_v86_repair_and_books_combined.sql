-- ═══════════════════════════════════════════════════════════════════════════
-- TaxMate — V86 + menu repair + V88 TaxMate Books (combined, 3 Dec 2026)
-- Run this ONE script. Safe to run again. Expected: every column true.
-- (Order matters: the repair restores the client menu first, then V88 adds Books to it.)
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════
--  V86 + repair (28 Nov 2026)
--  1. Repair: the old combined V65–V70 script was run again from a saved SQL tab. It replaced
--     my_portal_features() with its older version (no 'packages' / 'business_accounts' menus).
--     This puts back the latest version (from the V76 script). Nothing else in that old script
--     was changed by later versions, and it is safe to run again.
--  2. V86: one-time password for the client portal invitation.
--  Safe to run more than once.
-- ═══════════════════════════════════════════════════════════

-- ── 1. Portal menu (latest, V76) ──
CREATE OR REPLACE FUNCTION public.my_portal_features()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); n INT; nb INT;
BEGIN
  SELECT count(*) INTO n FROM public.income_sheets WHERE client_id = cid AND enabled;
  SELECT count(*) INTO nb FROM public.business_accounts WHERE client_id = cid;
  RETURN jsonb_build_object(
    'quick_tax',      _feature_on(cid, 'quick_tax'),
    'tax_calculator', _feature_on(cid, 'tax_calculator'),
    'tax_calendar',   _feature_on(cid, 'tax_calendar'),
    'ird_codes',      _feature_on(cid, 'ird_codes'),
    'activity_codes', _feature_on(cid, 'activity_codes'),
    'reminders',      _feature_on(cid, 'reminders'),
    'referrals',      _feature_on(cid, 'referrals'),
    'documents',      _feature_on(cid, 'documents'),
    'return_tracker', _feature_on(cid, 'return_tracker'),
    'messages',       _feature_on(cid, 'messages'),
    'services',       _feature_on(cid, 'services'),
    'summary_letters', _feature_on(cid, 'summary_letters'),
    'plans',          _feature_on(cid, 'plans'),
    'tax_reviews',    _feature_on(cid, 'tax_reviews'),
    'packages',       _feature_on(cid, 'packages'),
    'referral_reward', coalesce((SELECT value->>'referral_reward' FROM public.app_settings WHERE key = 'client_tools'), ''),
    'income_sheets', coalesce(n, 0),
    'business_accounts', coalesce(nb, 0));
END $$;
REVOKE ALL ON FUNCTION public.my_portal_features() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_portal_features() TO authenticated;

-- ═══ 4. Check ═══════════════════════════════════════════════

-- activity codes switch (V65) — only if the key is still missing
UPDATE public.app_settings SET value = coalesce(value, '{}'::jsonb) || jsonb_build_object('activity_codes', coalesce((value->>'ird_codes')::boolean, true)), updated_at = NOW()
 WHERE key = 'client_tools' AND NOT (coalesce(value, '{}'::jsonb) ? 'activity_codes');

-- ── 2. V86 one-time password ──
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS temp_password_at TIMESTAMPTZ;

ALTER TABLE public.portal_invites ADD COLUMN IF NOT EXISTS method TEXT NOT NULL DEFAULT 'link';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'portal_invites_method_chk') THEN
    ALTER TABLE public.portal_invites ADD CONSTRAINT portal_invites_method_chk CHECK (method IN ('link', 'temp_password'));
  END IF;
END $$;

-- The signed-in user has chosen (new password set, or kept the temporary one)
CREATE OR REPLACE FUNCTION public.my_temp_password_done(p_kept BOOLEAN DEFAULT false)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in'; END IF;
  UPDATE public.profiles SET temp_password_at = NULL WHERE id = auth.uid() AND temp_password_at IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.my_temp_password_done(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_temp_password_done(BOOLEAN) TO authenticated;


-- ▶▶▶ V88 TaxMate Books
-- ═══════════════════════════════════════════════════════════════════════════
--  V88 — TaxMate Books (Phase 1): daily bookkeeping add-on for clients
--
--  The client records income, expenses, transfers, assets, investments and loans in their own
--  money accounts (cash, bank, card, mobile wallet), each marked BUSINESS or PERSONAL.
--  At the end of the year of assessment (31 March) the client presses "Share Y/A with TaxMate";
--  the year locks and TaxMate imports it into the Monthly Income & Business sheet and the
--  Statement of Assets & Liabilities.
--
--  Add-on "books" (Settings → Plans → Add-on services): Rs. 2,000 / month, Rs. 21,600 / year
--  (12 months less 10%), 30-day free trial. Writing needs an active (or trial) add-on; the client
--  can always read what they recorded.
--
--  Tables: books_accounts, books_entries, books_years, books_settings
--  Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Add-on catalog entry ═══════════════════════════════════════════════
UPDATE public.app_settings SET value = jsonb_set(coalesce(value, '{}'::jsonb), '{addons}', coalesce(value->'addons', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
  'key', 'books', 'name', 'TaxMate Books', 'price', 2000, 'annual_price', 21600, 'active', true, 'trial_days', 30,
  'tagline', 'Record daily income & expenses — business and personal kept apart — and file your tax with one click on 31 March',
  'features', jsonb_build_array('Cash, bank, card and mobile-wallet accounts with live balances',
    'Income, expenses, transfers, assets, investments and loans', 'Business and personal kept separate',
    'Attach bills and receipts', 'Monthly reports and a tax preview', 'Share the year with TaxMate — your return is prepared from it'))))
WHERE key = 'addons' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(value->'addons', '[]'::jsonb)) a WHERE a->>'key' = 'books');

-- Is Books switched on for this client? (active add-on, or a trial that has not ended, or a plan that includes it)
CREATE OR REPLACE FUNCTION public._books_on(p_client UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_client IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.service_addons WHERE client_id = p_client AND addon_key = 'books'
            AND (status = 'active' OR (status = 'trial' AND (trial_ends IS NULL OR trial_ends >= public._sl_today()))))
    OR EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.client_id = p_client AND s.status = 'active'
               AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce((SELECT value->'plans' FROM public.app_settings WHERE key = 'plans'), '[]'::jsonb)) x
                           WHERE x->>'key' = s.plan_key AND coalesce((x->>'includes_books')::boolean, false))));
$$;
REVOKE ALL ON FUNCTION public._books_on(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_on(UUID) TO authenticated;

-- Y/A of a date: 1 April – 31 March → '2025/26'
CREATE OR REPLACE FUNCTION public._books_ya(d DATE) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT (CASE WHEN extract(month FROM d) >= 4 THEN extract(year FROM d)::int ELSE extract(year FROM d)::int - 1 END)::text || '/'
      || lpad(((CASE WHEN extract(month FROM d) >= 4 THEN extract(year FROM d)::int ELSE extract(year FROM d)::int - 1 END + 1) % 100)::text, 2, '0');
$$;

-- ═══ 2. Money accounts ═════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.books_accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  kind            TEXT NOT NULL DEFAULT 'cash' CHECK (kind IN ('cash', 'bank', 'card', 'mobile', 'other')),
  scope           TEXT NOT NULL DEFAULT 'business' CHECK (scope IN ('business', 'personal')),
  bank            TEXT CHECK (bank IS NULL OR length(bank) <= 60),
  acno            TEXT CHECK (acno IS NULL OR length(acno) <= 40),
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  opening_date    DATE,
  archived        BOOLEAN NOT NULL DEFAULT false,
  sort            INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS books_accounts_client_idx ON public.books_accounts (client_id);

-- ═══ 3. Entries ════════════════════════════════════════════════════════════
-- kind / direction:  income (in) · expense (out) · transfer (account → to_account) ·
--                    asset (out = bought, in = sold) · investment (out = invested, in = withdrawn) · loan (in = borrowed, out = repaid)
CREATE TABLE IF NOT EXISTS public.books_entries (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  ya            TEXT NOT NULL,
  entry_date    DATE NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'transfer', 'asset', 'investment', 'loan')),
  direction     TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ('in', 'out')),
  amount        NUMERIC(14,2) NOT NULL CHECK (amount > 0 AND amount < 1e12),
  account_id    UUID NOT NULL REFERENCES public.books_accounts(id) ON DELETE RESTRICT,
  to_account_id UUID REFERENCES public.books_accounts(id) ON DELETE RESTRICT,
  scope         TEXT NOT NULL DEFAULT 'business' CHECK (scope IN ('business', 'personal')),
  category      TEXT NOT NULL DEFAULT 'other' CHECK (category ~ '^[a-z0-9_]{1,40}$'),
  party         TEXT CHECK (party IS NULL OR length(party) <= 120),
  description   TEXT CHECK (description IS NULL OR length(description) <= 500),
  ref_no        TEXT CHECK (ref_no IS NULL OR length(ref_no) <= 60),
  tax_deducted  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_deducted >= 0),   -- WHT / AIT / APIT deducted at source (income)
  doc_id        UUID REFERENCES public.client_documents(id) ON DELETE SET NULL, -- bill / receipt in the document vault
  source        TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import', 'voice', 'scan')),
  created_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT books_transfer_to CHECK ((kind = 'transfer') = (to_account_id IS NOT NULL) AND (to_account_id IS NULL OR to_account_id <> account_id))
);
CREATE INDEX IF NOT EXISTS books_entries_client_ya_idx ON public.books_entries (client_id, ya, entry_date);
CREATE INDEX IF NOT EXISTS books_entries_account_idx ON public.books_entries (account_id);
CREATE INDEX IF NOT EXISTS books_entries_to_idx ON public.books_entries (to_account_id) WHERE to_account_id IS NOT NULL;

-- ═══ 4. Year status (shared with TaxMate = locked for the client) ══════════
CREATE TABLE IF NOT EXISTS public.books_years (
  client_id   UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  ya          TEXT NOT NULL CHECK (ya ~ '^\d{4}/\d{2}$'),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'shared', 'reviewed')),
  summary     JSONB CHECK (summary IS NULL OR (jsonb_typeof(summary) = 'object' AND octet_length(summary::text) <= 60000)),
  client_note TEXT CHECK (client_note IS NULL OR length(client_note) <= 1000),
  admin_note  TEXT CHECK (admin_note IS NULL OR length(admin_note) <= 1000),
  imported    JSONB NOT NULL DEFAULT '{}'::jsonb,
  shared_at   TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (client_id, ya)
);

-- ═══ 5. Per-client settings (own categories, preferences) ═════════════════
CREATE TABLE IF NOT EXISTS public.books_settings (
  client_id  UUID PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  data       JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 30000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ═══ 6. Rules ══════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public._books_year_open(p_client UUID, p_ya TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.books_years WHERE client_id = p_client AND ya = p_ya AND status <> 'open');
$$;
REVOKE ALL ON FUNCTION public._books_year_open(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_year_open(UUID, TEXT) TO authenticated;

-- Entry: Y/A from the date, client from the account, both accounts of the same client, the year must be open (client)
CREATE OR REPLACE FUNCTION public._books_entry_trg() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE acl UUID; tcl UUID; staff BOOLEAN := public.is_admin();
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT staff AND NOT public._books_year_open(OLD.client_id, OLD.ya) THEN
    RAISE EXCEPTION 'Y/A % is shared with TaxMate and locked. Ask TaxMate to re-open it.', OLD.ya;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT client_id INTO acl FROM public.books_accounts WHERE id = NEW.account_id;
  IF acl IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;
  IF NEW.to_account_id IS NOT NULL THEN
    SELECT client_id INTO tcl FROM public.books_accounts WHERE id = NEW.to_account_id;
    IF tcl IS DISTINCT FROM acl THEN RAISE EXCEPTION 'Both accounts must be yours'; END IF;
  END IF;
  NEW.client_id := acl;
  NEW.ya := public._books_ya(NEW.entry_date);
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

CREATE OR REPLACE FUNCTION public._books_account_trg() RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.client_id IS DISTINCT FROM OLD.client_id THEN RAISE EXCEPTION 'Account owner cannot change'; END IF;
  NEW.name := trim(NEW.name); NEW.bank := nullif(trim(NEW.bank), ''); NEW.acno := nullif(trim(NEW.acno), '');
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_account ON public.books_accounts;
CREATE TRIGGER trg_books_account BEFORE INSERT OR UPDATE ON public.books_accounts FOR EACH ROW EXECUTE FUNCTION public._books_account_trg();

-- ═══ 7. Row-level security ═════════════════════════════════════════════════
ALTER TABLE public.books_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_entries  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_years    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Books accounts read" ON public.books_accounts;
CREATE POLICY "Books accounts read" ON public.books_accounts FOR SELECT USING (public.is_admin() OR client_id = public.my_client_id());
DROP POLICY IF EXISTS "Books accounts write" ON public.books_accounts;
CREATE POLICY "Books accounts write" ON public.books_accounts FOR ALL
  USING (public.is_admin() OR (client_id = public.my_client_id() AND public._books_on(client_id)))
  WITH CHECK (public.is_admin() OR (client_id = public.my_client_id() AND public._books_on(client_id)));

DROP POLICY IF EXISTS "Books entries read" ON public.books_entries;
CREATE POLICY "Books entries read" ON public.books_entries FOR SELECT USING (public.is_admin() OR client_id = public.my_client_id());
DROP POLICY IF EXISTS "Books entries write" ON public.books_entries;
CREATE POLICY "Books entries write" ON public.books_entries FOR ALL
  USING (public.is_admin() OR (client_id = public.my_client_id() AND public._books_on(client_id)))
  WITH CHECK (public.is_admin() OR (client_id = public.my_client_id() AND public._books_on(client_id)));

DROP POLICY IF EXISTS "Books years read" ON public.books_years;
CREATE POLICY "Books years read" ON public.books_years FOR SELECT USING (public.is_admin() OR client_id = public.my_client_id());
DROP POLICY IF EXISTS "Books years staff" ON public.books_years;
CREATE POLICY "Books years staff" ON public.books_years FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Books settings own" ON public.books_settings;
CREATE POLICY "Books settings own" ON public.books_settings FOR ALL
  USING (public.is_admin() OR client_id = public.my_client_id())
  WITH CHECK (public.is_admin() OR (client_id = public.my_client_id() AND public._books_on(client_id)));

REVOKE ALL ON public.books_accounts, public.books_entries, public.books_years, public.books_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.books_accounts, public.books_entries, public.books_years, public.books_settings TO authenticated;

-- ═══ 8. Year end: client shares the Y/A with TaxMate (locks it) ═══════════
CREATE OR REPLACE FUNCTION public.books_share_year(p_ya TEXT, p_summary JSONB, p_note TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := public.my_client_id(); nm TEXT; st TEXT;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF p_ya !~ '^\d{4}/\d{2}$' THEN RAISE EXCEPTION 'Invalid year.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.books_entries WHERE client_id = cid AND ya = p_ya) THEN RAISE EXCEPTION 'Nothing recorded for Y/A % yet.', p_ya; END IF;
  SELECT status INTO st FROM public.books_years WHERE client_id = cid AND ya = p_ya;
  IF st IN ('shared', 'reviewed') THEN RAISE EXCEPTION 'Y/A % is already shared with TaxMate.', p_ya; END IF;
  IF p_summary IS NOT NULL AND (jsonb_typeof(p_summary) <> 'object' OR octet_length(p_summary::text) > 60000) THEN RAISE EXCEPTION 'Summary too large.'; END IF;
  INSERT INTO public.books_years AS y (client_id, ya, status, summary, client_note, shared_at, updated_at)
  VALUES (cid, p_ya, 'shared', p_summary, left(nullif(trim(p_note), ''), 1000), NOW(), NOW())
  ON CONFLICT (client_id, ya) DO UPDATE SET status = 'shared', summary = EXCLUDED.summary, client_note = EXCLUDED.client_note, shared_at = NOW(), updated_at = NOW();
  SELECT full_name INTO nm FROM public.clients WHERE id = cid;
  BEGIN
    PERFORM public._push_send('admin', NULL, '📒 Books shared — Y/A ' || p_ya, coalesce(nm, 'Client') || ' shared their TaxMate Books for Y/A ' || p_ya || '.',
      '/admin/clients/' || cid || '?tab=books', 'books' || left(cid::text, 8));
  EXCEPTION WHEN undefined_function THEN NULL; END;
END $$;
REVOKE ALL ON FUNCTION public.books_share_year(TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_share_year(TEXT, JSONB, TEXT) TO authenticated;

-- TaxMate: mark reviewed / re-open (client is told)
CREATE OR REPLACE FUNCTION public.admin_books_year(p_client UUID, p_ya TEXT, p_status TEXT, p_note TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF p_status NOT IN ('open', 'shared', 'reviewed') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  INSERT INTO public.books_years AS y (client_id, ya, status, admin_note, reviewed_at, updated_at)
  VALUES (p_client, p_ya, p_status, left(nullif(trim(p_note), ''), 1000), CASE WHEN p_status = 'reviewed' THEN NOW() END, NOW())
  ON CONFLICT (client_id, ya) DO UPDATE SET status = p_status, admin_note = coalesce(left(nullif(trim(p_note), ''), 1000), y.admin_note),
    reviewed_at = CASE WHEN p_status = 'reviewed' THEN NOW() ELSE y.reviewed_at END, updated_at = NOW();
  IF p_status = 'open' THEN
    PERFORM public._notify_client(p_client, 'books', '✏️ Books re-opened — Y/A ' || p_ya,
      coalesce(nullif(trim(p_note), ''), 'TaxMate re-opened your Y/A ' || p_ya || ' books so you can make changes.'), '/client/books');
  ELSIF p_status = 'reviewed' THEN
    PERFORM public._notify_client(p_client, 'books', '✅ Books checked — Y/A ' || p_ya,
      'TaxMate has checked your Y/A ' || p_ya || ' books and is preparing your return.', '/client/books');
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.admin_books_year(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_year(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- ═══ 8b. Add-on requests & "my add-ons" know about trials (V64 added trial / suspended) ═══
CREATE OR REPLACE FUNCTION public.request_addon(p_key TEXT, p_note TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); a JSONB; rid UUID;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  SELECT x INTO a FROM jsonb_array_elements(coalesce((SELECT value->'addons' FROM public.app_settings WHERE key = 'addons'), '[]'::jsonb)) x
   WHERE x->>'key' = p_key AND coalesce((x->>'active')::boolean, true);
  IF a IS NULL THEN RAISE EXCEPTION 'This service is not available right now.'; END IF;
  IF EXISTS (SELECT 1 FROM public.service_addons WHERE client_id = cid AND addon_key = p_key AND status IN ('active', 'paused', 'suspended')) THEN
    RAISE EXCEPTION 'You already have this service.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.service_addons WHERE client_id = cid AND addon_key = p_key AND status = 'trial') THEN
    RAISE EXCEPTION 'You are on the free trial of this service — TaxMate will continue it for you. Please message TaxMate.';
  END IF;
  IF p_key = 'payroll' AND (public.my_payroll_access()->>'plan') IS NOT NULL THEN
    RAISE EXCEPTION 'Payroll is already included in your plan.';
  END IF;
  DELETE FROM public.service_addons WHERE client_id = cid AND addon_key = p_key AND status = 'requested';
  INSERT INTO public.service_addons (client_id, addon_key, addon_name, price, status, client_note, requested_by)
  VALUES (cid, p_key, a->>'name', coalesce((a->>'price')::numeric, 0), 'requested', nullif(left(trim(coalesce(p_note, '')), 500), ''), auth.uid())
  RETURNING id INTO rid;
  RETURN rid;
END $$;
REVOKE ALL ON FUNCTION public.request_addon(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_addon(TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_addons()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id();
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  RETURN jsonb_build_object(
    'addons', coalesce((SELECT jsonb_agg(a) FROM jsonb_array_elements(coalesce((SELECT value->'addons' FROM public.app_settings WHERE key = 'addons'), '[]'::jsonb)) a
                        WHERE coalesce((a->>'active')::boolean, true)), '[]'::jsonb),
    'mine', coalesce((SELECT jsonb_agg(to_jsonb(s) - 'admin_note' ORDER BY s.created_at DESC) FROM public.service_addons s
                      WHERE s.client_id = cid AND s.status IN ('requested', 'trial', 'active', 'paused', 'suspended')), '[]'::jsonb),
    'payroll', public.my_payroll_access());
END $$;
REVOKE ALL ON FUNCTION public.my_addons() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_addons() TO authenticated;

-- ═══ 9. Portal menu: 'books' (on, or the client has records) ══════════════
CREATE OR REPLACE FUNCTION public.my_portal_features()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); n INT; nb INT;
BEGIN
  SELECT count(*) INTO n FROM public.income_sheets WHERE client_id = cid AND enabled;
  SELECT count(*) INTO nb FROM public.business_accounts WHERE client_id = cid;
  RETURN jsonb_build_object(
    'quick_tax',      _feature_on(cid, 'quick_tax'),
    'tax_calculator', _feature_on(cid, 'tax_calculator'),
    'tax_calendar',   _feature_on(cid, 'tax_calendar'),
    'ird_codes',      _feature_on(cid, 'ird_codes'),
    'activity_codes', _feature_on(cid, 'activity_codes'),
    'reminders',      _feature_on(cid, 'reminders'),
    'referrals',      _feature_on(cid, 'referrals'),
    'documents',      _feature_on(cid, 'documents'),
    'return_tracker', _feature_on(cid, 'return_tracker'),
    'messages',       _feature_on(cid, 'messages'),
    'services',       _feature_on(cid, 'services'),
    'summary_letters', _feature_on(cid, 'summary_letters'),
    'plans',          _feature_on(cid, 'plans'),
    'tax_reviews',    _feature_on(cid, 'tax_reviews'),
    'packages',       _feature_on(cid, 'packages'),
    'referral_reward', coalesce((SELECT value->>'referral_reward' FROM public.app_settings WHERE key = 'client_tools'), ''),
    'income_sheets', coalesce(n, 0),
    'business_accounts', coalesce(nb, 0),
    'books', public._books_on(cid),
    'books_data', EXISTS (SELECT 1 FROM public.books_entries WHERE client_id = cid));
END $$;
REVOKE ALL ON FUNCTION public.my_portal_features() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_portal_features() TO authenticated;


-- ✅ Check (one row — every column should be true)
SELECT position('business_accounts' IN pg_get_functiondef('public.my_portal_features()'::regprocedure)) > 0
         AND position('packages' IN pg_get_functiondef('public.my_portal_features()'::regprocedure)) > 0
         AND position('books' IN pg_get_functiondef('public.my_portal_features()'::regprocedure)) > 0 AS portal_menu_ok,
       (SELECT value ? 'activity_codes' FROM public.app_settings WHERE key = 'client_tools') IS NOT FALSE AS activity_codes_ok,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'temp_password_at') AS v86_profiles_flag,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'portal_invites' AND column_name = 'method') AS v86_invite_method,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'my_temp_password_done') AS v86_done_rpc,
       to_regclass('public.books_entries') IS NOT NULL AS v88_books_tables,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.books_entries'::regclass) AS v88_rls_on,
       EXISTS (SELECT 1 FROM public.app_settings, jsonb_array_elements(coalesce(value->'addons', '[]'::jsonb)) a WHERE key = 'addons' AND a->>'key' = 'books') AS v88_addon_listed,
       public._books_ya('2026-03-31') = '2025/26' AND public._books_ya('2026-04-01') = '2026/27' AS v88_ya_ok;
