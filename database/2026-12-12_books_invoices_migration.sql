-- ═══════════════════════════════════════════════════════════════════════════
--  V97 — TaxMate Books + Invoices in one place (Business Suite)
--  • Books → Invoices tab: the VAT Invoice module (customers, items, invoices, receipts, purchases, reports).
--  • The Books Business plan (and the TaxMate full Books add-on) includes invoicing: non-tax invoices, receipts,
--    customers, purchases. Tax Invoices (VAT) and RAMIS still need the VAT Invoice add-on.
--  • A customer payment recorded in Invoices → Books by itself: Sales (without VAT) as income + the VAT part
--    as "VAT payable" (money held for the IRD). A voided payment takes its Books entries away.
--  • A supplier bill (purchase) marked paid → Books: Purchases expense + the claimable input VAT.
--  Run after V96. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Invoicing in the Business plan ════════════════════════════════════
-- none · trial · active · past_due · paused · suspended · expired · cancelled · books (= invoicing through the Books plan)
CREATE OR REPLACE FUNCTION public._vi_status(p_client UUID) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.service_addons := public._vi_addon(p_client); grace INT; st TEXT;
BEGIN
  IF a.id IS NULL THEN st := 'none';
  ELSIF a.status = 'trial' AND a.trial_ends IS NOT NULL AND a.trial_ends < _sl_today() THEN st := 'expired';
  ELSE st := a.status;
    IF a.status = 'active' THEN
      grace := coalesce(nullif((SELECT value->>'past_due_days' FROM public.app_settings WHERE key = 'vi_policy'), '')::int, 7);
      IF EXISTS (SELECT 1 FROM public.invoices i WHERE i.addon_id = a.id AND i.status IN ('unpaid', 'overdue') AND i.due_date < _sl_today() - grace) THEN st := 'past_due'; END IF;
    END IF;
  END IF;
  IF st NOT IN ('trial', 'active', 'past_due') AND to_regprocedure('public._books_tier(uuid)') IS NOT NULL
     AND public._books_tier(p_client) IN ('business', 'full') THEN
    RETURN 'books';
  END IF;
  RETURN st;
END $$;
REVOKE ALL ON FUNCTION public._vi_status(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._vi_can(p_client UUID, p_perm TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r TEXT := public._vi_role(p_client); st TEXT;
BEGIN
  IF r IS NULL THEN RETURN FALSE; END IF;
  IF p_perm NOT IN ('view', 'reports') AND r <> 'taxmate' THEN
    st := public._vi_status(p_client);
    IF st NOT IN ('trial', 'active', 'past_due', 'books') THEN RETURN FALSE; END IF;
    IF st = 'books' AND p_perm = 'submit_ramis' THEN RETURN FALSE; END IF;   -- RAMIS = VAT add-on
  END IF;
  RETURN CASE r
    WHEN 'taxmate' THEN TRUE
    WHEN 'owner' THEN TRUE
    WHEN 'admin' THEN p_perm <> 'subscription'
    WHEN 'accountant' THEN p_perm IN ('view', 'reports', 'create', 'edit_draft', 'issue', 'submit_ramis', 'credit_note', 'debit_note', 'payment', 'reminder', 'customers', 'purchases', 'approve_purchases', 'cancel')
    WHEN 'invoice_operator' THEN p_perm IN ('view', 'create', 'edit_draft', 'issue', 'payment', 'reminder', 'customers')
    WHEN 'viewer' THEN p_perm IN ('view', 'reports')
    WHEN 'purchaser' THEN p_perm IN ('view', 'purchases')
    WHEN 'approver' THEN p_perm IN ('view', 'reports', 'purchases', 'approve_purchases')
    ELSE FALSE END;
END $$;
REVOKE ALL ON FUNCTION public._vi_can(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._vi_can(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public._vi_need(p_client UUID, p_perm TEXT) RETURNS VOID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE st TEXT;
BEGIN
  IF public._vi_can(p_client, p_perm) THEN RETURN; END IF;
  IF public._vi_role(p_client) IS NULL THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  IF p_perm NOT IN ('view', 'reports') AND public._vi_role(p_client) <> 'taxmate' THEN
    st := public._vi_status(p_client);
    IF st = 'books' AND p_perm = 'submit_ramis' THEN
      RAISE EXCEPTION 'RAMIS submission is in the VAT Invoice add-on. Your Books Business plan includes invoices and receipts.';
    END IF;
    IF st NOT IN ('trial', 'active', 'past_due', 'books') THEN
      RAISE EXCEPTION 'Invoicing is not active (%). Your records stay available to view; choose the Books Business plan or the VAT Invoice add-on to create documents.',
        CASE st WHEN 'none' THEN 'no plan' ELSE st END;
    END IF;
  END IF;
  RAISE EXCEPTION 'Your role does not allow this.';
END $$;
REVOKE ALL ON FUNCTION public._vi_need(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- a Tax Invoice (VAT) needs the VAT add-on; the Business plan issues non-tax invoices
CREATE OR REPLACE FUNCTION public._vi_books_doc_guard() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.doc_type = 'tax' AND (TG_OP = 'INSERT' OR OLD.doc_type IS DISTINCT FROM 'tax' OR (NEW.status = 'issued' AND OLD.status = 'draft'))
     AND auth.uid() IS NOT NULL AND coalesce(public._vi_role(NEW.client_id), '') <> 'taxmate' AND public._vi_status(NEW.client_id) = 'books' THEN
    RAISE EXCEPTION 'Tax Invoices (VAT) are in the VAT Invoice add-on. With the Books Business plan, issue a Non-Tax Invoice.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_vi_books_doc_guard ON public.vi_documents;
CREATE TRIGGER trg_vi_books_doc_guard BEFORE INSERT OR UPDATE OF doc_type, status ON public.vi_documents FOR EACH ROW EXECUTE FUNCTION public._vi_books_doc_guard();

-- ═══ 2. Books entries made from invoices ═════════════════════════════════
ALTER TABLE public.books_entries ADD COLUMN IF NOT EXISTS link_ref TEXT CHECK (link_ref IS NULL OR length(link_ref) <= 80);
CREATE INDEX IF NOT EXISTS books_entries_link_idx ON public.books_entries (client_id, link_ref) WHERE link_ref IS NOT NULL;
ALTER TABLE public.books_entries DROP CONSTRAINT IF EXISTS books_entries_source_check;
ALTER TABLE public.books_entries ADD CONSTRAINT books_entries_source_check CHECK (source IN ('manual', 'import', 'voice', 'scan', 'invoice'));

-- the account money goes in / out of: the one chosen in Books → Invoices, else the first rupee account of that kind
CREATE OR REPLACE FUNCTION public._books_vat_account(p_client UUID, p_method TEXT) RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg JSONB; pick UUID; want TEXT := CASE WHEN p_method = 'cash' THEN 'cash' ELSE 'bank' END;
BEGIN
  SELECT data->'vat_sync' INTO cfg FROM public.books_settings WHERE client_id = p_client;
  pick := nullif(cfg->>(want || '_account'), '')::uuid;
  IF pick IS NOT NULL AND EXISTS (SELECT 1 FROM public.books_accounts WHERE id = pick AND client_id = p_client AND NOT archived AND currency = 'LKR') THEN RETURN pick; END IF;
  SELECT id INTO pick FROM public.books_accounts WHERE client_id = p_client AND NOT archived AND currency = 'LKR'
   ORDER BY (kind = want) DESC, (kind IN ('bank', 'mobile', 'card') AND want = 'bank') DESC, (scope = 'business') DESC, sort, created_at LIMIT 1;
  RETURN pick;
END $$;
REVOKE ALL ON FUNCTION public._books_vat_account(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- one customer payment → Sales (without VAT) + VAT payable; returns the number of entries made (0 = already there / off)
CREATE OR REPLACE FUNCTION public._books_vat_pay_sync(p_payment UUID) RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.vi_payments; acc UUID; vat NUMERIC := 0; net NUMERIC; nos TEXT; who TEXT; ref TEXT := 'vipay:' || p_payment; n INT := 0;
BEGIN
  SELECT * INTO p FROM public.vi_payments WHERE id = p_payment;
  IF p.id IS NULL OR p.voided_at IS NOT NULL THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.books_entries WHERE client_id = p.client_id AND link_ref = ref) THEN RETURN 0; END IF;
  IF coalesce((SELECT (data->'vat_sync'->>'on')::boolean FROM public.books_settings WHERE client_id = p.client_id), true) = false THEN RETURN 0; END IF;
  acc := public._books_vat_account(p.client_id, p.method);
  IF acc IS NULL THEN RAISE EXCEPTION 'Add a rupee money account in Books first (cash or bank).'; END IF;
  SELECT coalesce(sum(CASE WHEN d.total > 0 THEN round(a.amount * d.vat_total / d.total, 2) ELSE 0 END), 0), string_agg(DISTINCT d.doc_no, ', ')
    INTO vat, nos
    FROM public.vi_payment_allocations a JOIN public.vi_documents d ON d.id = a.doc_id WHERE a.payment_id = p.id;
  vat := least(greatest(coalesce(vat, 0), 0), p.amount);
  net := p.amount - vat;
  SELECT coalesce(c.name, '') INTO who FROM public.vi_customers c WHERE c.id = p.customer_id;
  IF net > 0 THEN
    INSERT INTO public.books_entries (client_id, entry_date, kind, direction, amount, account_id, scope, category, party, description, ref_no, source, link_ref)
    VALUES (p.client_id, p.paid_on, 'income', 'in', net, acc, 'business', 'sales', nullif(left(who, 120), ''),
            left('Invoice payment' || coalesce(' · ' || nos, '') || CASE WHEN vat > 0 THEN ' · without VAT' ELSE '' END, 500), left(coalesce(p.receipt_no, p.reference), 60), 'invoice', ref);
    n := n + 1;
  END IF;
  IF vat > 0 THEN
    INSERT INTO public.books_entries (client_id, entry_date, kind, direction, amount, account_id, scope, category, party, description, ref_no, source, link_ref)
    VALUES (p.client_id, p.paid_on, 'loan', 'in', vat, acc, 'business', 'vat_payable', nullif(left(who, 120), ''),
            left('VAT collected · owed to the IRD' || coalesce(' · ' || nos, ''), 500), left(coalesce(p.receipt_no, p.reference), 60), 'invoice', ref);
    n := n + 1;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public._books_vat_pay_sync(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._books_vat_pay_trg() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      PERFORM public._books_vat_pay_sync(NEW.id);
    ELSIF NEW.voided_at IS NOT NULL AND OLD.voided_at IS NULL THEN
      DELETE FROM public.books_entries WHERE client_id = NEW.client_id AND link_ref = 'vipay:' || NEW.id;
    END IF;
  EXCEPTION WHEN others THEN RAISE WARNING 'books sync for payment %: %', NEW.id, SQLERRM;   -- never stop the payment; "Sync to Books" retries
  END;
  RETURN NEW;
END $$;
-- AFTER the allocations are written: a deferred constraint trigger runs at the end of the transaction
DROP TRIGGER IF EXISTS trg_books_vat_pay ON public.vi_payments;
CREATE CONSTRAINT TRIGGER trg_books_vat_pay AFTER INSERT ON public.vi_payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public._books_vat_pay_trg();
DROP TRIGGER IF EXISTS trg_books_vat_pay_void ON public.vi_payments;
CREATE TRIGGER trg_books_vat_pay_void AFTER UPDATE OF voided_at ON public.vi_payments FOR EACH ROW EXECUTE FUNCTION public._books_vat_pay_trg();

-- ═══ 3. Books → Invoices: status, sync, supplier bills ════════════════════
CREATE OR REPLACE FUNCTION public.books_invoicing() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); reg BOOLEAN;
BEGIN
  IF cid IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  SELECT vat_registered INTO reg FROM public.vi_settings WHERE client_id = cid;
  RETURN jsonb_build_object(
    'status', public._vi_status(cid), 'tier', public._books_tier(cid), 'vat_registered', coalesce(reg, false),
    'sync', coalesce((SELECT data->'vat_sync' FROM public.books_settings WHERE client_id = cid), '{}'::jsonb),
    'missing', (SELECT count(*) FROM public.vi_payments p WHERE p.client_id = cid AND p.voided_at IS NULL
                 AND NOT EXISTS (SELECT 1 FROM public.books_entries e WHERE e.client_id = cid AND e.link_ref = 'vipay:' || p.id)),
    'synced', (SELECT count(DISTINCT link_ref) FROM public.books_entries WHERE client_id = cid AND link_ref LIKE 'vipay:%'),
    'bills', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'supplier', b.supplier_name, 'invoice_no', b.invoice_no, 'date', b.invoice_date,
                         'total', b.total, 'vat', b.vat, 'disallowed_vat', b.disallowed_vat, 'doc_kind', b.doc_kind) ORDER BY b.invoice_date DESC)
                       FROM (SELECT * FROM public.vi_purchases x WHERE x.client_id = cid AND x.approval IN ('approved', 'matched') AND x.doc_kind = 'invoice'
                               AND NOT EXISTS (SELECT 1 FROM public.books_entries e WHERE e.client_id = cid AND e.link_ref = 'vipur:' || x.id)
                             ORDER BY x.invoice_date DESC LIMIT 50) b), '[]'::jsonb),
    'bills_recorded', (SELECT count(DISTINCT link_ref) FROM public.books_entries WHERE client_id = cid AND link_ref LIKE 'vipur:%'));
END $$;
REVOKE ALL ON FUNCTION public.books_invoicing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_invoicing() TO authenticated;

CREATE OR REPLACE FUNCTION public.books_invoicing_sync() RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); r RECORD; added INT := 0; failed JSONB := '[]'::jsonb;
BEGIN
  IF cid IS NULL OR public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  FOR r IN SELECT id, receipt_no FROM public.vi_payments p WHERE p.client_id = cid AND p.voided_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM public.books_entries e WHERE e.client_id = cid AND e.link_ref = 'vipay:' || p.id) ORDER BY paid_on LIMIT 500 LOOP
    BEGIN
      added := added + public._books_vat_pay_sync(r.id);
    EXCEPTION WHEN others THEN failed := failed || jsonb_build_object('receipt', r.receipt_no, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('added', added, 'failed', failed);
END $$;
REVOKE ALL ON FUNCTION public.books_invoicing_sync() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_invoicing_sync() TO authenticated;

-- a supplier bill paid → Purchases expense (+ claimable input VAT when VAT-registered)
CREATE OR REPLACE FUNCTION public.books_invoicing_bill_paid(p_purchase UUID, p_account UUID, p_paid_on DATE) RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := my_client_id(); b public.vi_purchases; reg BOOLEAN; claim NUMERIC; cost NUMERIC; ref TEXT; n INT := 0;
BEGIN
  IF cid IS NULL OR public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  SELECT * INTO b FROM public.vi_purchases WHERE id = p_purchase AND client_id = cid;
  IF b.id IS NULL THEN RAISE EXCEPTION 'Bill not found.'; END IF;
  ref := 'vipur:' || b.id;
  IF EXISTS (SELECT 1 FROM public.books_entries WHERE client_id = cid AND link_ref = ref) THEN RAISE EXCEPTION 'This bill is already in Books.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.books_accounts WHERE id = p_account AND client_id = cid AND NOT archived AND currency = 'LKR') THEN RAISE EXCEPTION 'Choose a rupee account.'; END IF;
  IF p_paid_on IS NULL OR p_paid_on > public._sl_today() THEN RAISE EXCEPTION 'Choose the date it was paid (not in the future).'; END IF;
  SELECT vat_registered INTO reg FROM public.vi_settings WHERE client_id = cid;
  claim := CASE WHEN coalesce(reg, false) THEN greatest(b.vat - b.disallowed_vat, 0) ELSE 0 END;
  cost := b.total - claim;
  IF cost > 0 THEN
    INSERT INTO public.books_entries (client_id, entry_date, kind, direction, amount, account_id, scope, category, party, description, ref_no, source, link_ref)
    VALUES (cid, p_paid_on, 'expense', 'out', cost, p_account, 'business', 'purchases', left(b.supplier_name, 120),
            left('Supplier bill ' || b.invoice_no || CASE WHEN claim > 0 THEN ' · without claimable VAT' ELSE '' END, 500), left(b.invoice_no, 60), 'invoice', ref);
    n := n + 1;
  END IF;
  IF claim > 0 THEN
    INSERT INTO public.books_entries (client_id, entry_date, kind, direction, amount, account_id, scope, category, party, description, ref_no, source, link_ref)
    VALUES (cid, p_paid_on, 'loan', 'out', claim, p_account, 'business', 'vat_payable', left(b.supplier_name, 120),
            left('Input VAT on bill ' || b.invoice_no || ' · reduces VAT owed', 500), left(b.invoice_no, 60), 'invoice', ref);
    n := n + 1;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.books_invoicing_bill_paid(UUID, UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_invoicing_bill_paid(UUID, UUID, DATE) TO authenticated;

-- Plan text: the Business plan now lists invoicing
UPDATE public.app_settings SET value = jsonb_set(value, '{plans}', (
  SELECT jsonb_agg(CASE WHEN x->>'key' = 'business' AND NOT (x->'features') @> '"Invoices, receipts and customers"'::jsonb
    THEN x || jsonb_build_object('features', jsonb_build_array('Everything in Global', 'Invoices, receipts and customers', 'Payments go into Books by themselves', 'Up to 50 accounts', 'Business and personal kept separate'),
                                 'tagline', 'Your shop or business: invoices, customers and books in one place')
    ELSE x END) FROM jsonb_array_elements(value->'plans') x))
WHERE key = 'books_plans';

-- ✅ Check (one row — every column should be true)
SELECT position('books' IN pg_get_functiondef('public._vi_status(uuid)'::regprocedure)) > 0 AS business_plan_invoicing,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_books_vat_pay') AS payments_to_books,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_vi_books_doc_guard') AS tax_invoice_guard,
       to_regprocedure('public.books_invoicing_bill_paid(uuid,uuid,date)') IS NOT NULL AS bills_to_books,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'books_entries' AND column_name = 'link_ref') AS link_column;
