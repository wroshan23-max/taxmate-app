-- ═══════════════════════════════════════════════════════════════════════════
--  V96 — TaxMate Books: "Switch plan now"
--  • Downgrade (to a cheaper plan): free — the days left are moved to the new plan by price,
--    so they get MORE days (e.g. 60 days of Family → 182 days of Personal).
--  • Upgrade (to a dearer plan): pay only the difference for the days left; the end date stays.
--  • Buying packs (1 / 3 / 12 months) works as before.
--  Run after V95. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.books_orders ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'pack';
ALTER TABLE public.books_orders DROP CONSTRAINT IF EXISTS books_orders_kind_check;
ALTER TABLE public.books_orders ADD CONSTRAINT books_orders_kind_check CHECK (kind IN ('pack', 'switch', 'upgrade'));
ALTER TABLE public.books_orders DROP CONSTRAINT IF EXISTS books_orders_months_check;
ALTER TABLE public.books_orders ADD CONSTRAINT books_orders_months_check CHECK (months BETWEEN 0 AND 36 AND (months > 0 OR kind <> 'pack'));
ALTER TABLE public.books_orders DROP CONSTRAINT IF EXISTS books_orders_gateway_check;
ALTER TABLE public.books_orders ADD CONSTRAINT books_orders_gateway_check CHECK (gateway IN ('invoice', 'gift', 'switch'));

-- paid_until from the paid orders, in order
--  pack:    as V94 (same plan → added on; another plan → starts now, days left converted by price)
--  switch:  no new months — the days left are converted to the new plan by price (a downgrade)
--  upgrade: the difference was paid — the new plan runs to the same end date
CREATE OR REPLACE FUNCTION public._books_recompute(p_client UUID) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o RECORD; until DATE; plan TEXT; st DATE; extra INT; rem INT; p_old NUMERIC; p_new NUMERIC;
BEGIN
  FOR o IN SELECT * FROM public.books_orders WHERE client_id = p_client AND status = 'paid' ORDER BY paid_on, paid_at, created_at LOOP
    IF o.kind = 'upgrade' THEN
      IF until IS NOT NULL AND until >= o.paid_on THEN plan := o.plan_key; END IF;
      CONTINUE;
    END IF;
    IF o.kind = 'switch' AND (until IS NULL OR until < o.paid_on OR o.plan_key = plan) THEN CONTINUE; END IF;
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

-- what a switch to p_plan would do now
CREATE OR REPLACE FUNCTION public._books_switch_quote(p_client UUID, p_plan TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.books_subs; t DATE := public._sl_today(); d_old JSONB; d_new JSONB; rem INT; p_old NUMERIC; p_new NUMERIC; fam INT;
BEGIN
  SELECT * INTO s FROM public.books_subs WHERE client_id = p_client;
  d_new := public._books_plan_def(p_plan);
  IF d_new IS NULL OR p_plan IN ('free', 'full') OR NOT coalesce((d_new->>'active')::boolean, true) THEN RAISE EXCEPTION 'This plan is not available. Please refresh the page.'; END IF;
  IF s.paid_until IS NULL OR s.paid_until < t OR s.plan_key IS NULL THEN
    RETURN jsonb_build_object('mode', 'none');   -- no paid plan running → buy a pack instead
  END IF;
  IF s.plan_key = p_plan THEN RETURN jsonb_build_object('mode', 'same'); END IF;
  d_old := public._books_plan_def(s.plan_key);
  rem := s.paid_until - t + 1;
  p_old := coalesce((d_old->>'price')::numeric, 0); p_new := coalesce((d_new->>'price')::numeric, 0);
  SELECT count(*) INTO fam FROM public.books_family_members WHERE owner_client = p_client AND status = 'active';
  IF p_new <= p_old THEN
    RETURN jsonb_build_object('mode', 'downgrade', 'from', s.plan_key, 'to', p_plan, 'days_left', rem, 'until_now', s.paid_until,
      'new_until', t - 1 + CASE WHEN p_new > 0 THEN floor(rem * p_old / p_new)::int ELSE rem END, 'price', 0,
      'family_members', coalesce(fam, 0), 'members_after', coalesce((d_new->>'members')::int, 0));
  END IF;
  RETURN jsonb_build_object('mode', 'upgrade', 'from', s.plan_key, 'to', p_plan, 'days_left', rem, 'until_now', s.paid_until, 'new_until', s.paid_until,
    'price', greatest(50, ceil(rem * (p_new - p_old) / 30.0 / 10) * 10), 'family_members', coalesce(fam, 0), 'members_after', coalesce((d_new->>'members')::int, 0));
END $$;
REVOKE ALL ON FUNCTION public._books_switch_quote(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.books_switch_quote(p_plan TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id();
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  RETURN public._books_switch_quote(cid, p_plan);
END $$;
REVOKE ALL ON FUNCTION public.books_switch_quote(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_switch_quote(TEXT) TO authenticated;

-- do it: a downgrade happens now; an upgrade makes an invoice for the difference (the plan changes when it is paid)
CREATE OR REPLACE FUNCTION public.books_switch_plan(p_plan TEXT) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); q JSONB; c public.clients; d JSONB; inv UUID; ino TEXT; v_oid UUID; tries INT := 0; pr NUMERIC; s public.books_subs;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'This is a preview — the client changes the plan.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('books:' || cid::text));
  q := public._books_switch_quote(cid, p_plan);
  d := public._books_plan_def(p_plan);
  IF q->>'mode' = 'none' THEN RAISE EXCEPTION 'You have no paid plan running — choose a plan and months instead.'; END IF;
  IF q->>'mode' = 'same' THEN RAISE EXCEPTION 'You are already on this plan — use Renew to add months.'; END IF;
  IF q->>'mode' = 'downgrade' THEN
    INSERT INTO public.books_orders (client_id, plan_key, months, price, status, gateway, kind, paid_on, paid_at, note, created_by)
    VALUES (cid, p_plan, 0, 0, 'paid', 'switch', 'switch', public._sl_today(), NOW(), 'Switched from ' || (q->>'from'), auth.uid())
    RETURNING id INTO v_oid;
    PERFORM public._books_recompute(cid);
    SELECT * INTO s FROM public.books_subs WHERE client_id = cid;
    PERFORM public._notify_client(cid, 'books', '🔁 Plan changed to ' || (d->>'name'), 'Your days were moved across — the plan now runs until ' || to_char(s.paid_until, 'DD Mon YYYY') || '.', '/client/books?tab=plan');
    RETURN jsonb_build_object('done', true, 'order_id', v_oid, 'plan', p_plan, 'paid_until', s.paid_until);
  END IF;
  -- upgrade: invoice for the difference
  IF (SELECT count(*) FROM public.books_orders WHERE client_id = cid AND status = 'pending') >= 2 THEN
    RAISE EXCEPTION 'You already have unpaid plans. Please pay or cancel them first.';
  END IF;
  pr := (q->>'price')::numeric;
  SELECT * INTO c FROM public.clients WHERE id = cid;
  LOOP
    BEGIN
      INSERT INTO public.invoices (invoice_no, issue_date, due_date, client_id, client_snapshot, subtotal, discount_pct, discount_amt, total_amount, notes, status)
      VALUES (_next_invoice_no(_sl_today()), _sl_today(), _sl_today() + 3, cid,
              jsonb_build_object('name', coalesce(c.full_name, ''), 'tin', coalesce(c.tin, ''), 'nic', coalesce(c.nic, ''), 'phone', coalesce(c.mobile, ''), 'email', coalesce(c.email, ''), 'address', coalesce(c.address, '')),
              pr, 0, 0, pr, 'TaxMate Books upgrade. The new plan starts when this invoice is paid and runs to your current end date.', 'unpaid')
      RETURNING id, invoice_no INTO inv, ino;
      EXIT;
    EXCEPTION WHEN unique_violation THEN tries := tries + 1; IF tries > 5 THEN RAISE; END IF;
    END;
  END LOOP;
  INSERT INTO public.invoice_items (invoice_id, description, quantity, unit_price, discount_pct, amount, sort_order)
  VALUES (inv, 'TaxMate Books upgrade to ' || (d->>'name') || ' — ' || (q->>'days_left') || ' days left, until ' || to_char((q->>'until_now')::date, 'DD Mon YYYY'), 1, pr, 0, pr, 0);
  INSERT INTO public.books_orders (client_id, plan_key, months, price, invoice_id, kind, note, created_by)
  VALUES (cid, p_plan, 0, pr, inv, 'upgrade', 'Upgrade from ' || (q->>'from'), auth.uid()) RETURNING id INTO v_oid;
  RETURN jsonb_build_object('done', false, 'order_id', v_oid, 'invoice', jsonb_build_object('id', inv, 'invoice_no', ino, 'total_amount', pr, 'status', 'unpaid'));
END $$;
REVOKE ALL ON FUNCTION public.books_switch_plan(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_switch_plan(TEXT) TO authenticated;

-- the client's plan page also lists the order kind
CREATE OR REPLACE FUNCTION public.my_books_plan() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); tier TEXT; s public.books_subs; c JSONB := public._books_cfg(); na INT; ne INT; nf INT;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  tier := public._books_tier(cid);
  SELECT * INTO s FROM public.books_subs WHERE client_id = cid;
  SELECT count(*) INTO na FROM public.books_accounts WHERE client_id = cid AND NOT archived;
  SELECT count(*) INTO ne FROM public.books_entries WHERE client_id = cid
     AND created_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo';
  SELECT count(*) INTO nf FROM public.books_family_members WHERE owner_client = cid AND status = 'active';
  RETURN jsonb_build_object(
    'tier', tier, 'plan', public._books_plan_def(tier),
    'paid_plan', s.plan_key, 'paid_until', s.paid_until, 'trial_plan', s.trial_plan, 'trial_ends', s.trial_ends,
    'books_only', coalesce(s.books_only, false), 'today', public._sl_today(),
    'usage', jsonb_build_object('accounts', na, 'entries_month', ne, 'family_members', coalesce(nf, 0)),
    'free', c->'free', 'plans', coalesce((SELECT jsonb_agg(x) FROM jsonb_array_elements(c->'plans') x WHERE coalesce((x->>'active')::boolean, true)), '[]'::jsonb),
    'packs', c->'packs', 'can_switch', true,
    'orders', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'plan_key', o.plan_key, 'months', o.months, 'price', o.price, 'status', o.status, 'kind', o.kind,
                 'created_at', o.created_at, 'paid_on', o.paid_on, 'invoice', CASE WHEN i.id IS NULL THEN NULL ELSE jsonb_build_object('id', i.id, 'invoice_no', i.invoice_no, 'total_amount', i.total_amount, 'status', i.status) END,
                 'checking', EXISTS (SELECT 1 FROM public.payments p WHERE p.invoice_id = o.invoice_id AND p.status = 'review')) ORDER BY o.created_at DESC)
               FROM (SELECT * FROM public.books_orders WHERE client_id = cid AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 12) o
               LEFT JOIN public.invoices i ON i.id = o.invoice_id), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.my_books_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_books_plan() TO authenticated;

-- ✅ Check (one row — every column should be true)
SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'books_orders' AND column_name = 'kind') AS order_kind,
       to_regprocedure('public.books_switch_plan(text)') IS NOT NULL AS switch_plan,
       to_regprocedure('public.books_switch_quote(text)') IS NOT NULL AS switch_quote,
       position('upgrade' IN pg_get_functiondef('public._books_recompute(uuid)'::regprocedure)) > 0 AS recompute_ok;
