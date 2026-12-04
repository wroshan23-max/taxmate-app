-- ═══════════════════════════════════════════════════════════════════════════
--  V94 — TaxMate Books for everyone (sign up at /books, Free + paid plans)
--
--  • Anyone can sign up at /books (the portal-admin function creates the login, then calls
--    _books_signup). They get a free trial of the Global plan, then the Free plan.
--  • Plans (Settings → Books plans; app_settings key 'books_plans'):
--      Free      1 account · 50 entries a month · one currency
--      Personal  Rs. 490 / month (Rs. 4,900 a year) · 5 accounts · unlimited entries · one currency
--      Global    Rs. 990 / month (Rs. 9,900 a year) · 15 accounts · many currencies + money sent home
--      Business  Rs. 2,490 / month (Rs. 24,900 a year) · 50 accounts · many currencies
--    TaxMate clients with the Books add-on / trial / a plan that includes Books keep everything ('full').
--    Other TaxMate clients get the Free plan too (free_for_clients).
--  • Prepaid packs (1, 3 or 12 months): buy_books_pack makes an invoice; when it is paid
--    (PayHere, bank slip approved, or "Payment received") the plan runs until paid_until.
--    Changing plan while one is running converts the days left by price.
--  • Limits are checked by the database (triggers), so they cannot be skipped.
--  • Reminders: 7, 3 and 1 day before the plan or trial ends, and the day after.
--  Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Settings ═══════════════════════════════════════════════════════════
INSERT INTO public.app_settings (key, value) VALUES ('books_plans', jsonb_build_object(
  'signup_open', true, 'trial_days', 14, 'trial_plan', 'global', 'free_for_clients', true, 'terms_url', '',
  'free', jsonb_build_object('name', 'Free', 'si', 'නොමිලේ', 'accounts', 1, 'entries_month', 50, 'multi_currency', false),
  'plans', jsonb_build_array(
    jsonb_build_object('key', 'personal', 'name', 'Personal', 'si', 'පුද්ගලික', 'price', 490, 'annual', 4900, 'accounts', 5, 'entries_month', 0, 'multi_currency', false, 'active', true,
      'tagline', 'For your own money — every rupee in and out', 'features', jsonb_build_array('Up to 5 money accounts', 'Unlimited entries', 'Budgets, savings goals and charts', 'Repeating entries and reminders', 'Backup to Excel any time')),
    jsonb_build_object('key', 'global', 'name', 'Global', 'si', 'විදේශ', 'price', 990, 'annual', 9900, 'accounts', 15, 'entries_month', 0, 'multi_currency', true, 'active', true,
      'tagline', 'Working abroad? Dollars, dirhams, euros and rupees together', 'features', jsonb_build_array('Everything in Personal', 'Up to 15 accounts in any currency', 'Daily exchange rates', 'Money sent home — amount, rate and fee', 'Reports in the currency you choose')),
    jsonb_build_object('key', 'business', 'name', 'Business', 'si', 'ව්‍යාපාරික', 'price', 2490, 'annual', 24900, 'accounts', 50, 'entries_month', 0, 'multi_currency', true, 'active', true,
      'tagline', 'Shop, freelance or small business — kept apart from home money', 'features', jsonb_build_array('Everything in Global', 'Up to 50 accounts', 'Business and personal kept separate', 'Year-end figures ready for your tax return', 'Priority help from TaxMate'))),
  'packs', jsonb_build_array(1, 3, 12)))
ON CONFLICT (key) DO NOTHING;

-- settings merged with safe defaults
CREATE OR REPLACE FUNCTION public._books_cfg() RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('signup_open', true, 'trial_days', 14, 'trial_plan', 'global', 'free_for_clients', true, 'terms_url', '',
           'free', jsonb_build_object('name', 'Free', 'accounts', 1, 'entries_month', 50, 'multi_currency', false), 'plans', '[]'::jsonb, 'packs', '[1,3,12]'::jsonb)
      || coalesce((SELECT value FROM public.app_settings WHERE key = 'books_plans'), '{}'::jsonb);
$$;
REVOKE ALL ON FUNCTION public._books_cfg() FROM PUBLIC, anon, authenticated;

-- one plan's rules → { key, name, price, annual, accounts, entries_month, multi_currency, rank }
CREATE OR REPLACE FUNCTION public._books_plan_def(p_key TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c JSONB := public._books_cfg(); d JSONB;
BEGIN
  IF p_key IS NULL THEN RETURN NULL; END IF;
  IF p_key = 'free' THEN RETURN (c->'free') || jsonb_build_object('key', 'free', 'price', 0, 'annual', 0, 'rank', 0); END IF;
  IF p_key = 'full' THEN
    RETURN jsonb_build_object('key', 'full', 'name', 'TaxMate client', 'price', 0, 'annual', 0, 'accounts', 0, 'entries_month', 0, 'multi_currency', true, 'rank', 9);
  END IF;
  SELECT x INTO d FROM jsonb_array_elements(coalesce(c->'plans', '[]'::jsonb)) x WHERE x->>'key' = p_key;
  IF d IS NULL THEN RETURN NULL; END IF;
  RETURN d || jsonb_build_object('rank', CASE p_key WHEN 'personal' THEN 1 WHEN 'global' THEN 2 WHEN 'business' THEN 3 ELSE 1 END);
END $$;
REVOKE ALL ON FUNCTION public._books_plan_def(TEXT) FROM PUBLIC, anon, authenticated;

-- ═══ 2. Subscriptions and orders ═══════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.books_subs (
  client_id   UUID PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  plan_key    TEXT,                         -- the paid plan running until paid_until
  paid_until  DATE,
  trial_plan  TEXT,
  trial_ends  DATE,
  books_only  BOOLEAN NOT NULL DEFAULT false,   -- signed up at /books (not a TaxMate tax client)
  source      TEXT NOT NULL DEFAULT 'client' CHECK (source IN ('signup', 'client', 'admin')),
  country     TEXT CHECK (country IS NULL OR length(country) <= 60),
  heard       TEXT CHECK (heard IS NULL OR length(heard) <= 120),
  ref_code    TEXT CHECK (ref_code IS NULL OR length(ref_code) <= 40),
  last_reminder TEXT,
  admin_note  TEXT CHECK (admin_note IS NULL OR length(admin_note) <= 1000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.books_orders (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  plan_key    TEXT NOT NULL CHECK (plan_key ~ '^[a-z0-9_]{1,30}$'),
  months      INT NOT NULL CHECK (months BETWEEN 1 AND 36),
  price       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
  invoice_id  UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  gateway     TEXT NOT NULL DEFAULT 'invoice' CHECK (gateway IN ('invoice', 'gift')),
  paid_on     DATE,
  paid_at     TIMESTAMPTZ,
  note        TEXT CHECK (note IS NULL OR length(note) <= 500),
  created_by  UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS books_orders_client_idx ON public.books_orders (client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS books_orders_invoice_idx ON public.books_orders (invoice_id);

CREATE TABLE IF NOT EXISTS public.books_signup_log (
  id         BIGSERIAL PRIMARY KEY,
  ip_hash    TEXT,
  client_id  UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS books_signup_log_idx ON public.books_signup_log (created_at DESC);

ALTER TABLE public.books_subs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_signup_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Books subs read" ON public.books_subs;
CREATE POLICY "Books subs read" ON public.books_subs FOR SELECT USING (public.is_admin() OR client_id = public.my_client_id());
DROP POLICY IF EXISTS "Books orders read" ON public.books_orders;
CREATE POLICY "Books orders read" ON public.books_orders FOR SELECT USING (public.is_admin() OR client_id = public.my_client_id());
REVOKE INSERT, UPDATE, DELETE ON public.books_subs, public.books_orders FROM anon, authenticated;
REVOKE ALL ON public.books_signup_log FROM anon, authenticated;

-- ═══ 3. Which plan is running now ══════════════════════════════════════════
-- 'full' (TaxMate add-on / plan) · a paid plan · the trial plan · 'free' · NULL (no access to add)
CREATE OR REPLACE FUNCTION public._books_tier(p_client UUID) RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.books_subs; t DATE := public._sl_today();
BEGIN
  IF p_client IS NULL THEN RETURN NULL; END IF;
  IF public._books_on(p_client) THEN RETURN 'full'; END IF;
  SELECT * INTO s FROM public.books_subs WHERE client_id = p_client;
  IF s.paid_until IS NOT NULL AND s.paid_until >= t AND public._books_plan_def(s.plan_key) IS NOT NULL THEN RETURN s.plan_key; END IF;
  IF s.trial_ends IS NOT NULL AND s.trial_ends >= t AND public._books_plan_def(s.trial_plan) IS NOT NULL THEN RETURN s.trial_plan; END IF;
  IF s.client_id IS NOT NULL OR coalesce((public._books_cfg()->>'free_for_clients')::boolean, true) THEN RETURN 'free'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public._books_tier(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_tier(UUID) TO authenticated;   -- used inside policies

CREATE OR REPLACE FUNCTION public._books_can_write(p_client UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public._books_tier(p_client) IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public._books_can_write(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_can_write(UUID) TO authenticated;

-- Writing needs a plan (Free counts); reading stays open as before
DROP POLICY IF EXISTS "Books accounts write" ON public.books_accounts;
CREATE POLICY "Books accounts write" ON public.books_accounts FOR ALL
  USING (public.is_admin() OR (client_id = public.my_client_id() AND public._books_can_write(client_id)))
  WITH CHECK (public.is_admin() OR (client_id = public.my_client_id() AND public._books_can_write(client_id)));
DROP POLICY IF EXISTS "Books entries write" ON public.books_entries;
CREATE POLICY "Books entries write" ON public.books_entries FOR ALL
  USING (public.is_admin() OR (client_id = public.my_client_id() AND public._books_can_write(client_id)))
  WITH CHECK (public.is_admin() OR (client_id = public.my_client_id() AND public._books_can_write(client_id)));
DROP POLICY IF EXISTS "Books settings own" ON public.books_settings;
CREATE POLICY "Books settings own" ON public.books_settings FOR ALL
  USING (public.is_admin() OR client_id = public.my_client_id())
  WITH CHECK (public.is_admin() OR (client_id = public.my_client_id() AND public._books_can_write(client_id)));

-- ═══ 4. Plan limits (accounts, entries a month, one currency) ═════════════
CREATE OR REPLACE FUNCTION public._books_limit_trg() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tier TEXT; lim JSONB; mx INT; n INT; m0 TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN RETURN NEW; END IF;   -- TaxMate staff and system jobs are not limited
  tier := public._books_tier(NEW.client_id);
  lim := public._books_plan_def(tier);
  IF lim IS NULL OR tier = 'full' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'books_accounts' THEN
    IF TG_OP = 'INSERT' OR (OLD.archived AND NOT NEW.archived) THEN
      mx := coalesce((lim->>'accounts')::int, 0);
      SELECT count(*) INTO n FROM public.books_accounts WHERE client_id = NEW.client_id AND NOT archived AND id <> NEW.id;
      IF mx > 0 AND n >= mx THEN
        RAISE EXCEPTION 'The % plan has up to % money account%. Upgrade in Books → Plan to add more · වැඩිපුර ගිණුම් සඳහා Plan එක upgrade කරන්න.',
          lim->>'name', mx, CASE WHEN mx = 1 THEN '' ELSE 's' END;
      END IF;
    END IF;
    IF NOT coalesce((lim->>'multi_currency')::boolean, false) AND NOT NEW.archived
       AND (TG_OP = 'INSERT' OR NEW.currency IS DISTINCT FROM OLD.currency OR OLD.archived)
       AND EXISTS (SELECT 1 FROM public.books_accounts WHERE client_id = NEW.client_id AND NOT archived AND id <> NEW.id AND currency <> NEW.currency) THEN
      RAISE EXCEPTION 'Accounts in more than one currency are in the Global plan. Upgrade in Books → Plan · මුදල් වර්ග කිහිපයක් සඳහා Global plan එක ගන්න.';
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    mx := coalesce((lim->>'entries_month')::int, 0);
    IF mx > 0 THEN
      m0 := date_trunc('month', NOW() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo';
      SELECT count(*) INTO n FROM public.books_entries WHERE client_id = NEW.client_id AND created_at >= m0;
      IF n >= mx THEN
        RAISE EXCEPTION 'The % plan has % entries a month and this month''s are used. Upgrade in Books → Plan for unlimited entries · මේ මාසයේ entries අවසන් — Plan එක upgrade කරන්න.',
          lim->>'name', mx;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_zlimit ON public.books_accounts;
CREATE TRIGGER trg_books_zlimit BEFORE INSERT OR UPDATE OF archived, currency ON public.books_accounts FOR EACH ROW EXECUTE FUNCTION public._books_limit_trg();
DROP TRIGGER IF EXISTS trg_books_zlimit ON public.books_entries;
CREATE TRIGGER trg_books_zlimit BEFORE INSERT ON public.books_entries FOR EACH ROW EXECUTE FUNCTION public._books_limit_trg();

-- ═══ 5. Paid packs → paid_until ═══════════════════════════════════════════
-- Packs run one after another. Buying a different plan while one is running starts it now and
-- turns the days left into days of the new plan by monthly price (upgrade = fewer days, downgrade = more).
CREATE OR REPLACE FUNCTION public._books_recompute(p_client UUID) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o RECORD; until DATE; plan TEXT; st DATE; extra INT; rem INT; p_old NUMERIC; p_new NUMERIC;
BEGIN
  FOR o IN SELECT * FROM public.books_orders WHERE client_id = p_client AND status = 'paid' ORDER BY paid_on, paid_at, created_at LOOP
    extra := 0;
    IF until IS NULL OR until < o.paid_on THEN st := o.paid_on;
    ELSIF o.plan_key = plan THEN st := until + 1;
    ELSE
      rem := until - o.paid_on + 1;
      p_old := coalesce((public._books_plan_def(plan)->>'price')::numeric, 0);
      p_new := coalesce((public._books_plan_def(o.plan_key)->>'price')::numeric, 0);
      extra := CASE WHEN p_old > 0 AND p_new > 0 THEN floor(rem * p_old / p_new)::int ELSE rem END;
      st := o.paid_on;
    END IF;
    until := (st + make_interval(months => o.months))::date - 1 + extra;
    plan := o.plan_key;
  END LOOP;
  INSERT INTO public.books_subs (client_id, plan_key, paid_until) VALUES (p_client, plan, until)
  ON CONFLICT (client_id) DO UPDATE SET plan_key = EXCLUDED.plan_key, paid_until = EXCLUDED.paid_until, updated_at = NOW();
END $$;
REVOKE ALL ON FUNCTION public._books_recompute(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._books_invoice_paid() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; s public.books_subs; d JSONB;
BEGIN
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' THEN
    FOR r IN SELECT * FROM public.books_orders WHERE invoice_id = NEW.id AND status = 'pending' LOOP
      UPDATE public.books_orders SET status = 'paid', paid_on = least(coalesce(NEW.paid_date, public._sl_today()), public._sl_today()), paid_at = NOW() WHERE id = r.id;
      PERFORM public._books_recompute(r.client_id);
      SELECT * INTO s FROM public.books_subs WHERE client_id = r.client_id;
      d := public._books_plan_def(s.plan_key);
      PERFORM public._notify_client(r.client_id, 'books', '✅ TaxMate Books ' || coalesce(d->>'name', '') || ' is active',
        'Thank you! Your plan runs until ' || to_char(s.paid_until, 'DD Mon YYYY') || '. · ඔබේ plan එක ' || to_char(s.paid_until, 'YYYY-MM-DD') || ' දක්වා සක්‍රියයි.',
        '/client/books?tab=plan');
    END LOOP;
  ELSIF OLD.status = 'paid' AND NEW.status IS DISTINCT FROM 'paid' THEN
    FOR r IN SELECT * FROM public.books_orders WHERE invoice_id = NEW.id AND status = 'paid' LOOP
      UPDATE public.books_orders SET status = 'pending', paid_on = NULL, paid_at = NULL WHERE id = r.id;
      PERFORM public._books_recompute(r.client_id);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_invoice_paid ON public.invoices;
CREATE TRIGGER trg_books_invoice_paid AFTER UPDATE OF status ON public.invoices FOR EACH ROW EXECUTE FUNCTION public._books_invoice_paid();

-- the received date changed later (V93 "Payment received → change date")
CREATE OR REPLACE FUNCTION public._books_invoice_date() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD;
BEGIN
  IF NEW.status = 'paid' AND OLD.status = 'paid' AND NEW.paid_date IS DISTINCT FROM OLD.paid_date AND NEW.paid_date IS NOT NULL THEN
    FOR r IN SELECT * FROM public.books_orders WHERE invoice_id = NEW.id AND status = 'paid' LOOP
      UPDATE public.books_orders SET paid_on = least(NEW.paid_date, public._sl_today()) WHERE id = r.id;
      PERFORM public._books_recompute(r.client_id);
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_invoice_date ON public.invoices;
CREATE TRIGGER trg_books_invoice_date AFTER UPDATE OF paid_date ON public.invoices FOR EACH ROW EXECUTE FUNCTION public._books_invoice_date();

CREATE OR REPLACE FUNCTION public._books_invoice_deleted() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.books_orders SET status = 'cancelled', cancelled_at = NOW() WHERE invoice_id = OLD.id AND status = 'pending';
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS trg_books_invoice_deleted ON public.invoices;
CREATE TRIGGER trg_books_invoice_deleted BEFORE DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public._books_invoice_deleted();

-- ═══ 6. Client: my plan, buy a pack, cancel an unpaid pack ════════════════
CREATE OR REPLACE FUNCTION public.my_books_plan() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); tier TEXT; s public.books_subs; c JSONB := public._books_cfg(); na INT; ne INT;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  tier := public._books_tier(cid);
  SELECT * INTO s FROM public.books_subs WHERE client_id = cid;
  SELECT count(*) INTO na FROM public.books_accounts WHERE client_id = cid AND NOT archived;
  SELECT count(*) INTO ne FROM public.books_entries WHERE client_id = cid
     AND created_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo';
  RETURN jsonb_build_object(
    'tier', tier, 'plan', public._books_plan_def(tier),
    'paid_plan', s.plan_key, 'paid_until', s.paid_until, 'trial_plan', s.trial_plan, 'trial_ends', s.trial_ends,
    'books_only', coalesce(s.books_only, false), 'today', public._sl_today(),
    'usage', jsonb_build_object('accounts', na, 'entries_month', ne),
    'free', c->'free', 'plans', coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(c->'plans') x WHERE coalesce((x->>'active')::boolean, true)), '[]'::jsonb),
    'packs', c->'packs',
    'orders', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'plan_key', o.plan_key, 'months', o.months, 'price', o.price, 'status', o.status,
                 'created_at', o.created_at, 'paid_on', o.paid_on, 'invoice', CASE WHEN i.id IS NULL THEN NULL ELSE jsonb_build_object('id', i.id, 'invoice_no', i.invoice_no, 'total_amount', i.total_amount, 'status', i.status) END,
                 'checking', EXISTS (SELECT 1 FROM public.payments p WHERE p.invoice_id = o.invoice_id AND p.status = 'review')) ORDER BY o.created_at DESC)
               FROM (SELECT * FROM public.books_orders WHERE client_id = cid AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 12) o
               LEFT JOIN public.invoices i ON i.id = o.invoice_id), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.my_books_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_books_plan() TO authenticated;

CREATE OR REPLACE FUNCTION public.buy_books_pack(p_plan TEXT, p_months INT) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); d JSONB; pr NUMERIC; c public.clients; inv UUID; ino TEXT; v_oid UUID; tries INT := 0; label TEXT;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'This is a preview — the client buys the plan.'; END IF;
  d := public._books_plan_def(p_plan);
  IF d IS NULL OR p_plan IN ('free', 'full') OR NOT coalesce((d->>'active')::boolean, true) THEN RAISE EXCEPTION 'This plan is not available. Please refresh the page.'; END IF;
  IF NOT (public._books_cfg()->'packs') @> to_jsonb(p_months) THEN RAISE EXCEPTION 'Choose 1, 3 or 12 months.'; END IF;
  pr := CASE WHEN p_months = 12 AND coalesce((d->>'annual')::numeric, 0) > 0 THEN (d->>'annual')::numeric ELSE coalesce((d->>'price')::numeric, 0) * p_months END;
  IF pr <= 0 THEN RAISE EXCEPTION 'This plan has no price yet. Please message TaxMate.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('books:' || cid::text));
  IF (SELECT count(*) FROM public.books_orders WHERE client_id = cid AND status = 'pending') >= 2 THEN
    RAISE EXCEPTION 'You already have unpaid plans. Please pay or cancel them first.';
  END IF;
  SELECT * INTO c FROM public.clients WHERE id = cid;
  label := 'TaxMate Books ' || (d->>'name') || ' — ' || p_months || CASE WHEN p_months = 1 THEN ' month' ELSE ' months' END;
  LOOP
    BEGIN
      INSERT INTO public.invoices (invoice_no, issue_date, due_date, client_id, client_snapshot, subtotal, discount_pct, discount_amt, total_amount, notes, status)
      VALUES (_next_invoice_no(_sl_today()), _sl_today(), _sl_today() + 7, cid,
              jsonb_build_object('name', coalesce(c.full_name, ''), 'tin', coalesce(c.tin, ''), 'nic', coalesce(c.nic, ''), 'phone', coalesce(c.mobile, ''), 'email', coalesce(c.email, ''), 'address', coalesce(c.address, '')),
              pr, 0, 0, pr, 'TaxMate Books subscription. The plan starts when this invoice is paid.', 'unpaid')
      RETURNING id, invoice_no INTO inv, ino;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      tries := tries + 1; IF tries > 5 THEN RAISE; END IF;
    END;
  END LOOP;
  INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, discount_pct, amount, sort_order)
  VALUES (inv, label, 1, pr, 0, pr, 0);
  INSERT INTO public.books_orders (client_id, plan_key, months, price, invoice_id, created_by) VALUES (cid, p_plan, p_months, pr, inv, auth.uid()) RETURNING id INTO v_oid;
  INSERT INTO public.books_subs (client_id) VALUES (cid) ON CONFLICT (client_id) DO NOTHING;
  RETURN jsonb_build_object('order_id', v_oid, 'invoice', jsonb_build_object('id', inv, 'invoice_no', ino, 'total_amount', pr, 'status', 'unpaid'));
END $$;
REVOKE ALL ON FUNCTION public.buy_books_pack(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buy_books_pack(TEXT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_my_books_order(p_order UUID) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.books_orders;
BEGIN
  SELECT * INTO o FROM public.books_orders WHERE id = p_order AND client_id = my_client_id() FOR UPDATE;
  IF o.id IS NULL OR o.status <> 'pending' THEN RAISE EXCEPTION 'Only an unpaid plan can be cancelled.'; END IF;
  IF public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'This is a preview.'; END IF;
  IF o.invoice_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.payments WHERE invoice_id = o.invoice_id AND status = 'review') THEN
    RAISE EXCEPTION 'Your payment slip is being checked — it cannot be cancelled now.';
  END IF;
  UPDATE public.books_orders SET status = 'cancelled', cancelled_at = NOW() WHERE id = o.id;
  IF o.invoice_id IS NOT NULL THEN DELETE FROM public.invoices WHERE id = o.invoice_id AND status <> 'paid'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.cancel_my_books_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_my_books_order(UUID) TO authenticated;

-- ═══ 7. Public: the plans for the /books page ══════════════════════════════
CREATE OR REPLACE FUNCTION public.public_books_plans() RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('signup_open', coalesce((c->>'signup_open')::boolean, true), 'trial_days', c->'trial_days', 'trial_plan', c->'trial_plan',
           'terms_url', c->'terms_url', 'free', c->'free', 'packs', c->'packs',
           'plans', coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(c->'plans') x WHERE coalesce((x->>'active')::boolean, true)), '[]'::jsonb))
    FROM (SELECT public._books_cfg() AS c) q;
$$;
REVOKE ALL ON FUNCTION public.public_books_plans() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_books_plans() TO anon, authenticated;

-- ═══ 8. Sign-up (called by the portal-admin function after it creates the login) ═══
CREATE OR REPLACE FUNCTION public._books_signup(p_user UUID, p JSONB, p_ip TEXT) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c JSONB := public._books_cfg(); cid UUID; nm TEXT; em TEXT; mob TEXT; cur TEXT; ipn INT; alln INT; days INT; tp TEXT;
BEGIN
  IF NOT coalesce((c->>'signup_open')::boolean, true) THEN RAISE EXCEPTION 'Sign-up is closed right now. Please WhatsApp TaxMate.'; END IF;
  SELECT count(*) INTO ipn FROM public.books_signup_log WHERE ip_hash = p_ip AND created_at > NOW() - INTERVAL '1 hour';
  SELECT count(*) INTO alln FROM public.books_signup_log WHERE created_at > NOW() - INTERVAL '1 hour';
  IF ipn >= 5 OR alln >= 60 THEN RAISE EXCEPTION 'Too many sign-ups just now. Please try again in an hour.'; END IF;
  nm := left(trim(coalesce(p->>'full_name', '')), 120);
  em := lower(trim(coalesce(p->>'email', '')));
  mob := left(regexp_replace(coalesce(p->>'mobile', ''), '[^0-9+]', '', 'g'), 20);
  IF length(nm) < 2 THEN RAISE EXCEPTION 'Please enter your name.'; END IF;
  IF em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Please check the email address.'; END IF;
  IF EXISTS (SELECT 1 FROM public.clients WHERE profile_id = p_user) THEN RAISE EXCEPTION 'This login already has an account.'; END IF;
  INSERT INTO public.clients (profile_id, full_name, email, mobile, source, registered_at, registration)
  VALUES (p_user, nm, em, nullif(mob, ''), 'books_app', NOW(),
          jsonb_build_object('books', true, 'country', left(p->>'country', 60), 'currency', upper(left(p->>'currency', 3)), 'heard', left(p->>'heard', 120)))
  RETURNING id INTO cid;
  UPDATE public.profiles SET full_name = nm, role = 'client' WHERE id = p_user;
  days := least(60, greatest(0, coalesce((c->>'trial_days')::int, 14)));
  tp := coalesce(c->>'trial_plan', 'global');
  INSERT INTO public.books_subs (client_id, trial_plan, trial_ends, books_only, source, country, heard, ref_code)
  VALUES (cid, CASE WHEN days > 0 THEN tp END, CASE WHEN days > 0 THEN public._sl_today() + days - 1 END, true, 'signup',
          nullif(left(trim(coalesce(p->>'country', '')), 60), ''), nullif(left(trim(coalesce(p->>'heard', '')), 120), ''), nullif(left(trim(coalesce(p->>'ref', '')), 40), ''));
  cur := upper(coalesce(p->>'currency', ''));
  IF cur ~ '^[A-Z]{3}$' THEN
    INSERT INTO public.books_settings (client_id, data) VALUES (cid, jsonb_build_object('display_currency', cur))
    ON CONFLICT (client_id) DO NOTHING;
  END IF;
  INSERT INTO public.books_signup_log (ip_hash, client_id) VALUES (p_ip, cid);
  RETURN jsonb_build_object('client_id', cid, 'trial_ends', public._sl_today() + days - 1, 'trial_plan', tp);
END $$;
REVOKE ALL ON FUNCTION public._books_signup(UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_signup(UUID, JSONB, TEXT) TO service_role;

-- tell TaxMate staff (phone) about a new sign-up
CREATE OR REPLACE FUNCTION public._books_signup_push() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.source = 'signup' THEN
    BEGIN
      PERFORM public._push_send('admin', NULL, '📒 New TaxMate Books sign-up',
        coalesce((SELECT full_name FROM public.clients WHERE id = NEW.client_id), '') || coalesce(' · ' || NEW.country, ''), '/admin/books', 'bks');
    EXCEPTION WHEN others THEN NULL; END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_signup_push ON public.books_subs;
CREATE TRIGGER trg_books_signup_push AFTER INSERT ON public.books_subs FOR EACH ROW EXECUTE FUNCTION public._books_signup_push();

-- ═══ 9. Admin ═════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_books_subs() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN coalesce((SELECT jsonb_agg(r ORDER BY r.created_at DESC) FROM (
    SELECT s.client_id, c.full_name, c.email, c.mobile, c.client_no, c.profile_id IS NOT NULL AS has_login, s.books_only, s.source, s.country, s.heard, s.ref_code,
           public._books_tier(s.client_id) AS tier, s.plan_key, s.paid_until, s.trial_plan, s.trial_ends, s.admin_note, s.created_at,
           (SELECT count(*) FROM public.books_accounts a WHERE a.client_id = s.client_id AND NOT a.archived) AS accounts,
           (SELECT count(*) FROM public.books_entries e WHERE e.client_id = s.client_id) AS entries,
           (SELECT count(*) FROM public.books_entries e WHERE e.client_id = s.client_id AND e.created_at > NOW() - INTERVAL '30 days') AS entries_30d,
           (SELECT max(e.created_at) FROM public.books_entries e WHERE e.client_id = s.client_id) AS last_entry,
           (SELECT coalesce(sum(o.price), 0) FROM public.books_orders o WHERE o.client_id = s.client_id AND o.status = 'paid') AS paid_total,
           (SELECT count(*) FROM public.books_orders o WHERE o.client_id = s.client_id AND o.status = 'pending') AS pending
      FROM public.books_subs s JOIN public.clients c ON c.id = s.client_id) r), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.admin_books_subs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_subs() TO authenticated;

-- give months (free / gift / paid outside the app); p_months 0 = only change the note / trial
CREATE OR REPLACE FUNCTION public.admin_books_grant(p_client UUID, p_plan TEXT, p_months INT, p_note TEXT DEFAULT NULL, p_trial_days INT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.books_subs;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id = p_client) THEN RAISE EXCEPTION 'Client not found'; END IF;
  INSERT INTO public.books_subs (client_id, source) VALUES (p_client, 'admin') ON CONFLICT (client_id) DO NOTHING;
  IF coalesce(p_months, 0) > 0 THEN
    IF public._books_plan_def(p_plan) IS NULL OR p_plan IN ('free', 'full') THEN RAISE EXCEPTION 'Choose a plan'; END IF;
    IF p_months > 36 THEN RAISE EXCEPTION 'Up to 36 months'; END IF;
    INSERT INTO public.books_orders (client_id, plan_key, months, price, status, gateway, paid_on, paid_at, note, created_by)
    VALUES (p_client, p_plan, p_months, 0, 'paid', 'gift', public._sl_today(), NOW(), left(nullif(trim(p_note), ''), 500), auth.uid());
    PERFORM public._books_recompute(p_client);
  END IF;
  IF p_trial_days IS NOT NULL THEN
    UPDATE public.books_subs SET trial_plan = coalesce(trial_plan, coalesce(public._books_cfg()->>'trial_plan', 'global')),
           trial_ends = CASE WHEN p_trial_days > 0 THEN public._sl_today() + least(p_trial_days, 90) - 1 ELSE public._sl_today() - 1 END, updated_at = NOW()
     WHERE client_id = p_client;
  END IF;
  IF p_note IS NOT NULL THEN UPDATE public.books_subs SET admin_note = left(nullif(trim(p_note), ''), 1000), updated_at = NOW() WHERE client_id = p_client; END IF;
  SELECT * INTO s FROM public.books_subs WHERE client_id = p_client;
  RETURN to_jsonb(s) || jsonb_build_object('tier', public._books_tier(p_client));
END $$;
REVOKE ALL ON FUNCTION public.admin_books_grant(UUID, TEXT, INT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_grant(UUID, TEXT, INT, TEXT, INT) TO authenticated;

-- a Books-only user became a TaxMate tax client (shows in Clients with the full portal) — or back
CREATE OR REPLACE FUNCTION public.admin_books_convert(p_client UUID, p_books_only BOOLEAN) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  UPDATE public.books_subs SET books_only = p_books_only, updated_at = NOW() WHERE client_id = p_client;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not a Books user'; END IF;
  UPDATE public.clients SET source = CASE WHEN p_books_only THEN 'books_app' ELSE 'books_app_client' END WHERE id = p_client AND source IN ('books_app', 'books_app_client');
END $$;
REVOKE ALL ON FUNCTION public.admin_books_convert(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_convert(UUID, BOOLEAN) TO authenticated;

-- ═══ 10. Reminders before the plan / trial ends (daily) ═══════════════════
CREATE OR REPLACE FUNCTION public._books_plan_reminders() RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; t DATE := public._sl_today(); n INT := 0; k TEXT; ttl TEXT; body TEXT; d JSONB;
BEGIN
  FOR r IN SELECT * FROM public.books_subs WHERE (paid_until BETWEEN t - 1 AND t + 7) OR (trial_ends BETWEEN t - 1 AND t + 3) LOOP
    k := NULL;
    IF public._books_on(r.client_id) THEN CONTINUE; END IF;
    IF r.paid_until IS NOT NULL AND (r.paid_until - t) IN (7, 3, 1, 0, -1) THEN
      d := public._books_plan_def(r.plan_key);
      k := 'p' || r.paid_until || ':' || (r.paid_until - t);
      IF r.paid_until < t THEN
        ttl := '📒 Your Books ' || coalesce(d->>'name', '') || ' plan ended';
        body := 'You are on the Free plan now — your records are safe. Renew any time in Books → Plan. · ඔබේ data ආරක්ෂිතයි; Plan එක renew කරන්න.';
      ELSE
        ttl := '⏰ Books ' || coalesce(d->>'name', '') || ' ends ' || CASE WHEN r.paid_until = t THEN 'today' WHEN r.paid_until = t + 1 THEN 'tomorrow' ELSE 'on ' || to_char(r.paid_until, 'DD Mon') END;
        body := 'Renew in one click so nothing stops — Books → Plan. · Plan එක ' || to_char(r.paid_until, 'YYYY-MM-DD') || ' දින අවසන් වේ.';
      END IF;
    ELSIF (r.paid_until IS NULL OR r.paid_until < t - 1) AND r.trial_ends IS NOT NULL AND (r.trial_ends - t) IN (3, 1, -1) THEN
      k := 't' || r.trial_ends || ':' || (r.trial_ends - t);
      IF r.trial_ends < t THEN
        ttl := '📒 Your free trial ended';
        body := 'You are on the Free plan (' || coalesce(public._books_cfg()->'free'->>'entries_month', '50') || ' entries a month). Choose a plan for unlimited entries — Books → Plan.';
      ELSE
        ttl := '⏰ Free trial ends ' || CASE WHEN r.trial_ends = t + 1 THEN 'tomorrow' ELSE 'in ' || (r.trial_ends - t) || ' days' END;
        body := 'Keep every feature — choose a plan in Books → Plan. · Trial එක අවසන් වීමට පෙර plan එකක් තෝරන්න.';
      END IF;
    END IF;
    IF k IS NOT NULL AND r.last_reminder IS DISTINCT FROM k THEN
      BEGIN
        PERFORM public._notify_client(r.client_id, 'books', ttl, body, '/client/books?tab=plan');
        UPDATE public.books_subs SET last_reminder = k WHERE client_id = r.client_id;
        n := n + 1;
      EXCEPTION WHEN others THEN RAISE WARNING 'books reminder %: %', r.client_id, SQLERRM;
      END;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public._books_plan_reminders() FROM PUBLIC, anon, authenticated;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'taxmate-books-plans';
    PERFORM cron.schedule('taxmate-books-plans', '43 2 * * *', 'SELECT public._books_plan_reminders()');   -- 08:13 Sri Lanka time
  END IF;
END $$;

-- daily "record today" reminders also for Free / paid Books users (not only the add-on)
DO $$ DECLARE src TEXT; BEGIN
  IF to_regprocedure('public._books_reminders()') IS NOT NULL THEN
    src := pg_get_functiondef('public._books_reminders()'::regprocedure);
    IF position('public._books_on(c.id)' IN src) > 0 THEN
      EXECUTE replace(src, 'public._books_on(c.id)', 'public._books_can_write(c.id)');
    END IF;
  END IF;
END $$;

-- ═══ 11. Portal menu: Books for everyone; Books-only users see a short menu ═══
DO $$ BEGIN
  IF to_regprocedure('public._portal_features_base()') IS NULL THEN
    ALTER FUNCTION public.my_portal_features() RENAME TO _portal_features_base;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._portal_features_base() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._portal_features_base() TO authenticated;

CREATE OR REPLACE FUNCTION public.my_portal_features() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); tier TEXT := public._books_tier(my_client_id());
BEGIN
  RETURN public._portal_features_base() || jsonb_build_object(
    'books', tier IS NOT NULL, 'books_tier', tier,
    'books_only', EXISTS (SELECT 1 FROM public.books_subs WHERE client_id = cid AND books_only));
END $$;
REVOKE ALL ON FUNCTION public.my_portal_features() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_portal_features() TO authenticated;

-- ✅ Check (one row — every column should be true)
SELECT to_regclass('public.books_subs') IS NOT NULL AND to_regclass('public.books_orders') IS NOT NULL AS tables_ok,
       (SELECT value ? 'plans' FROM public.app_settings WHERE key = 'books_plans') AS plans_saved,
       jsonb_array_length(public.public_books_plans()->'plans') = 3 AS three_plans,
       has_function_privilege('anon', 'public.public_books_plans()', 'EXECUTE') AND NOT has_function_privilege('anon', 'public._books_signup(uuid,jsonb,text)', 'EXECUTE') AS access_ok,
       position('books_only' IN pg_get_functiondef('public.my_portal_features()'::regprocedure)) > 0 AS portal_menu_ok,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_books_invoice_paid') AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_books_zlimit') AS triggers_ok;
