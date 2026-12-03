-- ═══════════════════════════════════════════════════════════════════════════
--  V93 — Invoices: "Payment received" with the date it was received
--  • admin_record_invoice_payment: marks the invoice Paid on the date chosen, keeps a payment record
--    (cash, bank transfer, cheque, card, online, other + reference / note) and, if asked, tells the client.
--  • admin_set_invoice_paid_date: corrects the received date later.
--  • admin_undo_invoice_payment: back to Sent (the manual payment record is kept as cancelled).
--  Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- payment methods: PayHere and bank slips as before, plus the ones TaxMate records itself
DO $$ DECLARE c RECORD; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.payments'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%method%' LOOP
    EXECUTE format('ALTER TABLE public.payments DROP CONSTRAINT %I', c.conname);
  END LOOP;
  ALTER TABLE public.payments ADD CONSTRAINT payments_method_check CHECK (method IN ('payhere', 'bank', 'cash', 'cheque', 'card', 'online', 'other'));
END $$;

CREATE OR REPLACE FUNCTION public.admin_record_invoice_payment(p_invoice UUID, p_paid_on DATE, p_method TEXT, p_reference TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL, p_notify BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE inv public.invoices; pid UUID; today DATE := (NOW() AT TIME ZONE 'Asia/Colombo')::date;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  SELECT * INTO inv FROM public.invoices WHERE id = p_invoice FOR UPDATE;
  IF inv.id IS NULL THEN RAISE EXCEPTION 'Invoice not found'; END IF;
  IF inv.status = 'paid' THEN RAISE EXCEPTION 'Invoice % is already marked as paid', inv.invoice_no; END IF;
  IF p_paid_on IS NULL OR p_paid_on > today + 1 THEN RAISE EXCEPTION 'Choose the date the payment was received (not in the future)'; END IF;
  IF p_paid_on < today - 3650 THEN RAISE EXCEPTION 'That date is too far in the past'; END IF;
  IF p_method NOT IN ('bank', 'cash', 'cheque', 'card', 'online', 'other') THEN RAISE EXCEPTION 'Choose how it was paid'; END IF;
  IF coalesce(inv.total_amount, 0) > 0 THEN
    INSERT INTO public.payments (invoice_id, client_id, method, amount, status, reference, paid_on, note, created_by, confirmed_by, confirmed_at)
    VALUES (inv.id, inv.client_id, p_method, inv.total_amount, 'paid', left(nullif(trim(p_reference), ''), 120), p_paid_on,
            left(nullif(trim(p_note), ''), 500), auth.uid(), auth.uid(), NOW())
    RETURNING id INTO pid;
  END IF;
  UPDATE public.invoices SET status = 'paid', paid_date = p_paid_on WHERE id = inv.id;
  IF p_notify AND inv.client_id IS NOT NULL THEN
    BEGIN
      PERFORM public._notify_client(inv.client_id, 'invoice', '✅ Payment received — ' || coalesce(inv.invoice_no, 'invoice'),
        'Thank you! We received Rs. ' || to_char(coalesce(inv.total_amount, 0), 'FM999,999,999,990.00') || ' on ' || to_char(p_paid_on, 'DD Mon YYYY')
        || ' for invoice ' || coalesce(inv.invoice_no, '') || '.', '/client/invoices');
    EXCEPTION WHEN undefined_function THEN NULL; END;
  END IF;
  RETURN jsonb_build_object('ok', true, 'payment_id', pid, 'paid_date', p_paid_on);
END $$;
REVOKE ALL ON FUNCTION public.admin_record_invoice_payment(UUID, DATE, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_invoice_payment(UUID, DATE, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_invoice_paid_date(p_invoice UUID, p_paid_on DATE)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE today DATE := (NOW() AT TIME ZONE 'Asia/Colombo')::date;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  IF p_paid_on IS NULL OR p_paid_on > today + 1 THEN RAISE EXCEPTION 'Choose the date the payment was received (not in the future)'; END IF;
  UPDATE public.invoices SET paid_date = p_paid_on WHERE id = p_invoice AND status = 'paid';
  IF NOT FOUND THEN RAISE EXCEPTION 'This invoice is not marked as paid'; END IF;
  UPDATE public.payments SET paid_on = p_paid_on, updated_at = NOW()
   WHERE id = (SELECT id FROM public.payments WHERE invoice_id = p_invoice AND status = 'paid' ORDER BY coalesce(confirmed_at, created_at) DESC LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION public.admin_set_invoice_paid_date(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_invoice_paid_date(UUID, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_undo_invoice_payment(p_invoice UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  UPDATE public.invoices SET status = 'unpaid', paid_date = NULL WHERE id = p_invoice AND status = 'paid';
  IF NOT FOUND THEN RAISE EXCEPTION 'This invoice is not marked as paid'; END IF;
  -- manual records are cancelled (kept for the history); PayHere / client bank-slip records stay as they are
  UPDATE public.payments SET status = 'cancelled', admin_note = coalesce(admin_note || ' · ', '') || 'Payment unmarked ' || to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYY-MM-DD'), updated_at = NOW()
   WHERE invoice_id = p_invoice AND status = 'paid' AND method IN ('cash', 'cheque', 'card', 'online', 'other')
      OR (invoice_id = p_invoice AND status = 'paid' AND method = 'bank' AND slip_path IS NULL AND created_by IS NOT DISTINCT FROM confirmed_by);
END $$;
REVOKE ALL ON FUNCTION public.admin_undo_invoice_payment(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_undo_invoice_payment(UUID) TO authenticated;

-- ✅ Check (one row — every column should be true)
SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'admin_record_invoice_payment') AS record_payment,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'admin_set_invoice_paid_date') AS change_date,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'admin_undo_invoice_payment') AS undo_payment,
       position('cheque' IN (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'payments_method_check')) > 0 AS methods_ok;
