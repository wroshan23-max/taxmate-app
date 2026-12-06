-- ═══════════════════════════════════════════════════════════════════════════
--  V98 — Accounts & emails for TaxMate Books
--  • Forgot password? by email — a reset link (valid 1 hour) to the login email (client logins only).
--  • Confirm your email — new /books sign-ups get a welcome email with a "Confirm my email" link;
--    until then Books shows a reminder with "Send again" / "Fix my email".
--  • Books emails (sent by the portal-admin function every 15 minutes):
--      trial ends in 3 days / tomorrow / ended · plan ends in 7 days / tomorrow / ended · payment received
--  • Delete my account (Security page) — for Books-only users (PDPA). TaxMate tax clients ask TaxMate.
--    A short record of paid TaxMate invoices is kept (legal records); everything else is deleted.
--  Run after V97. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Tables ════════════════════════════════════════════════════════════
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.email_verify (
  token      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '7 days',
  used_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS email_verify_user_idx ON public.email_verify (user_id, created_at DESC);

-- who asked for a link (only for rate limits; the IP and email are one-way hashes)
CREATE TABLE IF NOT EXISTS public.account_mail_log (
  id         BIGSERIAL PRIMARY KEY,
  kind       TEXT NOT NULL,              -- reset, verify
  ip_hash    TEXT,
  email_hash TEXT,
  user_id    UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS account_mail_log_idx ON public.account_mail_log (created_at DESC);

-- Books emails waiting to go
CREATE TABLE IF NOT EXISTS public.books_mail (
  id         BIGSERIAL PRIMARY KEY,
  client_id  UUID REFERENCES public.clients(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,              -- trial_soon, trial_end, plan_soon, plan_end, paid
  ref        TEXT NOT NULL,
  data       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status     TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  tries      INT NOT NULL DEFAULT 0,
  error      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at    TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS books_mail_once ON public.books_mail (kind, ref);
CREATE INDEX IF NOT EXISTS books_mail_queued ON public.books_mail (id) WHERE status = 'queued';

-- deleted accounts: only what the law needs us to keep (paid TaxMate invoices)
CREATE TABLE IF NOT EXISTS public.books_deleted_log (
  id         BIGSERIAL PRIMARY KEY,
  client_id  UUID,
  name       TEXT,
  country    TEXT,
  plan_key   TEXT,
  signed_up  DATE,
  paid       JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.email_verify ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_mail_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_mail ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.books_deleted_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_verify, public.account_mail_log FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.books_mail, public.books_deleted_log FROM anon, authenticated;
DROP POLICY IF EXISTS "Admins read books mail" ON public.books_mail;
CREATE POLICY "Admins read books mail" ON public.books_mail FOR SELECT USING (public.is_admin());
DROP POLICY IF EXISTS "Admins read deleted log" ON public.books_deleted_log;
CREATE POLICY "Admins read deleted log" ON public.books_deleted_log FOR SELECT USING (public.is_admin());

-- ═══ 2. Forgot password (portal-admin "self_reset" calls this) ════════════
-- Returns the reset link token, or NULL (unknown email, staff login, too many requests).
-- The person always sees the same answer, so nobody can test which emails have accounts.
CREATE OR REPLACE FUNCTION public._self_reset_new(p_email TEXT, p_ip TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE em TEXT := lower(trim(coalesce(p_email, ''))); eh TEXT; uid UUID; nm TEXT; rl TEXT; tok UUID;
BEGIN
  IF em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RETURN NULL; END IF;
  eh := md5('taxmate-reset:' || em);
  IF (SELECT count(*) FROM public.account_mail_log WHERE kind = 'reset' AND ip_hash = p_ip AND created_at > NOW() - INTERVAL '1 hour') >= 5
     OR (SELECT count(*) FROM public.account_mail_log WHERE kind = 'reset' AND email_hash = eh AND created_at > NOW() - INTERVAL '1 hour') >= 3
     OR (SELECT count(*) FROM public.account_mail_log WHERE kind = 'reset' AND created_at > NOW() - INTERVAL '1 hour') >= 200 THEN
    RETURN jsonb_build_object('limited', true);
  END IF;
  SELECT u.id INTO uid FROM auth.users u WHERE lower(u.email) = em LIMIT 1;
  INSERT INTO public.account_mail_log (kind, ip_hash, email_hash, user_id) VALUES ('reset', p_ip, eh, uid);
  IF uid IS NULL THEN RETURN NULL; END IF;
  SELECT p.full_name, p.role INTO nm, rl FROM public.profiles p WHERE p.id = uid;
  IF rl IS DISTINCT FROM 'client' THEN RETURN NULL; END IF;     -- staff: reset by the owner only
  INSERT INTO public.password_resets (user_id, created_by, expires_at) VALUES (uid, NULL, NOW() + INTERVAL '1 hour') RETURNING token INTO tok;
  RETURN jsonb_build_object('token', tok, 'email', em, 'name', coalesce(nm, ''));
END $$;
REVOKE ALL ON FUNCTION public._self_reset_new(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._self_reset_new(TEXT, TEXT) TO service_role;

-- a reset link proves the person owns the email
CREATE OR REPLACE FUNCTION public._email_proved(p_user UUID) RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.profiles SET email_verified_at = coalesce(email_verified_at, NOW()) WHERE id = p_user;
$$;
REVOKE ALL ON FUNCTION public._email_proved(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._email_proved(UUID) TO service_role;

-- ═══ 3. Confirm your email ════════════════════════════════════════════════
-- does this login need to confirm its email? (people who signed up themselves at /books)
CREATE OR REPLACE FUNCTION public._needs_verify(p_user UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.clients c JOIN public.books_subs s ON s.client_id = c.id
                 WHERE c.profile_id = p_user AND s.source = 'signup')
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND email_verified_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public._needs_verify(UUID) FROM PUBLIC, anon, authenticated;

-- a new confirm link (portal-admin sends it). p_force = at sign-up (no limit check)
CREATE OR REPLACE FUNCTION public._email_verify_new(p_user UUID, p_force BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE em TEXT; nm TEXT; tok UUID;
BEGIN
  SELECT u.email INTO em FROM auth.users u WHERE u.id = p_user;
  SELECT full_name INTO nm FROM public.profiles WHERE id = p_user;
  IF em IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF NOT p_force THEN
    IF NOT public._needs_verify(p_user) THEN RAISE EXCEPTION 'Your email is already confirmed.'; END IF;
    IF (SELECT count(*) FROM public.email_verify WHERE user_id = p_user AND created_at > NOW() - INTERVAL '1 hour') >= 4 THEN
      RAISE EXCEPTION 'We sent a few links already — please check your inbox and Spam folder, or try again in an hour.';
    END IF;
  END IF;
  INSERT INTO public.email_verify (user_id, email) VALUES (p_user, lower(em)) RETURNING token INTO tok;
  INSERT INTO public.account_mail_log (kind, user_id) VALUES ('verify', p_user);
  RETURN jsonb_build_object('token', tok, 'email', lower(em), 'name', coalesce(nm, ''));
END $$;
REVOKE ALL ON FUNCTION public._email_verify_new(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._email_verify_new(UUID, BOOLEAN) TO service_role;

-- the link in the email → /verify-email/<token> (works signed in or not)
CREATE OR REPLACE FUNCTION public.verify_my_email(p_token UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.email_verify; cur TEXT;
BEGIN
  SELECT * INTO v FROM public.email_verify WHERE token = p_token;
  IF v.token IS NULL THEN RETURN jsonb_build_object('status', 'missing'); END IF;
  SELECT lower(email) INTO cur FROM auth.users WHERE id = v.user_id;
  IF cur IS DISTINCT FROM v.email THEN RETURN jsonb_build_object('status', 'missing'); END IF;   -- the email was changed after this link
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v.user_id AND email_verified_at IS NOT NULL) THEN
    UPDATE public.email_verify SET used_at = coalesce(used_at, NOW()) WHERE token = p_token;
    RETURN jsonb_build_object('status', 'ok', 'email', v.email, 'already', true);
  END IF;
  IF v.expires_at < NOW() THEN RETURN jsonb_build_object('status', 'expired', 'email', v.email); END IF;
  UPDATE public.email_verify SET used_at = NOW() WHERE token = p_token;
  UPDATE public.profiles SET email_verified_at = NOW() WHERE id = v.user_id;
  RETURN jsonb_build_object('status', 'ok', 'email', v.email);
END $$;
REVOKE ALL ON FUNCTION public.verify_my_email(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_my_email(UUID) TO anon, authenticated;

-- typed the wrong email at sign-up? (portal-admin changes the login email, then this)
CREATE OR REPLACE FUNCTION public._books_email_fix(p_user UUID, p_email TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE em TEXT := lower(trim(coalesce(p_email, '')));
BEGIN
  IF NOT public._needs_verify(p_user) THEN RAISE EXCEPTION 'Your email is already confirmed. To change it, please ask TaxMate.'; END IF;
  IF em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(em) > 200 THEN RAISE EXCEPTION 'Please check the email address.'; END IF;
  UPDATE public.clients SET email = em WHERE profile_id = p_user;
  UPDATE public.profiles SET email = em WHERE id = p_user;
END $$;
REVOKE ALL ON FUNCTION public._books_email_fix(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_email_fix(UUID, TEXT) TO service_role;

-- what the app shows: confirm-email reminder, and whether "Delete my account" is allowed
CREATE OR REPLACE FUNCTION public.my_account_status() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid UUID := auth.uid(); cl public.clients; s public.books_subs; rl TEXT; ok BOOLEAN; why TEXT; fam INT := 0;
BEGIN
  IF uid IS NULL THEN RETURN NULL; END IF;
  SELECT role INTO rl FROM public.profiles WHERE id = uid;
  SELECT * INTO cl FROM public.clients WHERE profile_id = uid LIMIT 1;
  IF cl.id IS NOT NULL THEN SELECT * INTO s FROM public.books_subs WHERE client_id = cl.id; END IF;
  ok := rl = 'client' AND cl.id IS NOT NULL AND coalesce(s.books_only, false)
        AND NOT EXISTS (SELECT 1 FROM public.tax_returns WHERE client_id = cl.id)
        AND NOT EXISTS (SELECT 1 FROM public.engagement_letters WHERE client_id = cl.id);
  why := CASE WHEN ok THEN NULL WHEN rl IS DISTINCT FROM 'client' THEN 'staff' ELSE 'tax_client' END;
  -- invoices the person issued to their customers must be kept (tax records) — TaxMate closes these accounts
  IF ok AND EXISTS (SELECT 1 FROM public.vi_documents WHERE client_id = cl.id AND status <> 'draft') THEN ok := false; why := 'invoices'; END IF;
  IF cl.id IS NOT NULL THEN SELECT count(*) INTO fam FROM public.books_family_members WHERE owner_client = cl.id AND status = 'active'; END IF;
  RETURN jsonb_build_object(
    'email', (SELECT email FROM auth.users WHERE id = uid),
    'verified', EXISTS (SELECT 1 FROM public.profiles WHERE id = uid AND email_verified_at IS NOT NULL),
    'need_verify', public._needs_verify(uid),
    'books_only', coalesce(s.books_only, false),
    'can_delete', ok, 'why_not', why, 'family_members', fam,
    'pending_invoices', CASE WHEN cl.id IS NULL THEN 0 ELSE (SELECT count(*) FROM public.invoices WHERE client_id = cl.id AND status IN ('unpaid', 'overdue')) END);
END $$;
REVOKE ALL ON FUNCTION public.my_account_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_status() TO authenticated;

-- admin Books users page: who has not confirmed yet
CREATE OR REPLACE FUNCTION public.admin_books_unverified() RETURNS UUID[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN coalesce((SELECT array_agg(c.id) FROM public.clients c JOIN public.books_subs s ON s.client_id = c.id
                   JOIN public.profiles p ON p.id = c.profile_id
                   WHERE s.source = 'signup' AND p.email_verified_at IS NULL), '{}');
END $$;
REVOKE ALL ON FUNCTION public.admin_books_unverified() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_unverified() TO authenticated;

-- ═══ 4. Books emails: what to send ════════════════════════════════════════
-- payment received (a paid order with a price)
CREATE OR REPLACE FUNCTION public._books_mail_paid() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'paid' AND NEW.price > 0 AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
    INSERT INTO public.books_mail (client_id, kind, ref, data)
    VALUES (NEW.client_id, 'paid', NEW.id::text, jsonb_build_object(
      'plan_key', NEW.plan_key, 'plan', coalesce(public._books_plan_def(NEW.plan_key)->>'name', NEW.plan_key), 'months', NEW.months,
      'price', NEW.price, 'kind', NEW.kind, 'paid_on', NEW.paid_on,
      'invoice_no', (SELECT invoice_no FROM public.invoices WHERE id = NEW.invoice_id)))
    ON CONFLICT (kind, ref) DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'books paid email %: %', NEW.id, SQLERRM;   -- an email must never stop a payment
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_mail_paid ON public.books_orders;
CREATE TRIGGER trg_books_mail_paid AFTER INSERT OR UPDATE OF status ON public.books_orders FOR EACH ROW EXECUTE FUNCTION public._books_mail_paid();

-- trial / plan ending (runs with every send; each email only once; from 8 am Sri Lanka time)
CREATE OR REPLACE FUNCTION public._books_mail_collect() RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cfg JSONB; r RECORD; t DATE := public._sl_today(); d INT; k TEXT; v_ref TEXT; n INT := 0;
BEGIN
  SELECT value INTO cfg FROM public.app_settings WHERE key = 'email';
  IF NOT coalesce((cfg->>'enabled')::boolean, false) OR coalesce((cfg->'types'->>'books')::boolean, true) = false THEN RETURN 0; END IF;
  IF extract(hour FROM NOW() AT TIME ZONE 'Asia/Colombo') < 8 THEN RETURN 0; END IF;
  FOR r IN SELECT s.* FROM public.books_subs s JOIN public.clients c ON c.id = s.client_id
           WHERE c.archived_at IS NULL AND c.email ~ '@' AND NOT coalesce(c.email_opt_out, false)
             AND ((s.paid_until BETWEEN t - 1 AND t + 7) OR (s.trial_ends BETWEEN t - 1 AND t + 3)) LOOP
    IF public._books_on(r.client_id) THEN CONTINUE; END IF;      -- TaxMate add-on: nothing ends
    k := NULL;
    IF r.paid_until IS NOT NULL AND r.paid_until >= t - 1 THEN
      d := r.paid_until - t;
      k := CASE WHEN d IN (7, 1) THEN 'plan_soon' WHEN d = -1 THEN 'plan_end' END;
      v_ref := r.client_id || ':p' || r.paid_until || ':' || d;
    ELSIF r.trial_ends IS NOT NULL THEN
      d := r.trial_ends - t;
      k := CASE WHEN d IN (3, 1) THEN 'trial_soon' WHEN d = -1 THEN 'trial_end' END;
      v_ref := r.client_id || ':t' || r.trial_ends || ':' || d;
    END IF;
    IF k IS NULL THEN CONTINUE; END IF;
    INSERT INTO public.books_mail (client_id, kind, ref, data) VALUES (r.client_id, k, v_ref, jsonb_build_object('days', d))
    ON CONFLICT (kind, ref) DO NOTHING;
    IF FOUND THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public._books_mail_collect() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_mail_collect() TO service_role;

-- the emails waiting, with what the email needs to say
CREATE OR REPLACE FUNCTION public._books_mail_due(p_limit INT DEFAULT 50) RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(x ORDER BY x.id), '[]'::jsonb) FROM (
    SELECT m.id, m.kind, m.ref, m.client_id, m.data, m.tries, c.email AS to_email, c.full_name, coalesce(c.email_opt_out, false) AS opt_out,
           s.plan_key, public._books_plan_def(s.plan_key)->>'name' AS plan_name, s.paid_until, s.trial_ends,
           public._books_plan_def(s.trial_plan)->>'name' AS trial_name,
           coalesce(public._books_cfg()->'free'->>'entries_month', '50') AS free_entries,
           public._books_on(m.client_id) AS taxmate_addon
    FROM public.books_mail m LEFT JOIN public.clients c ON c.id = m.client_id LEFT JOIN public.books_subs s ON s.client_id = m.client_id
    WHERE m.status = 'queued' ORDER BY m.id LIMIT greatest(1, least(coalesce(p_limit, 50), 200))) x;
$$;
REVOKE ALL ON FUNCTION public._books_mail_due(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_mail_due(INT) TO service_role;

CREATE OR REPLACE FUNCTION public._books_mail_mark(p_id BIGINT, p_status TEXT, p_error TEXT DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_status = 'retry' THEN   -- failed this time: try again next run (up to 3 times)
    UPDATE public.books_mail SET tries = tries + 1, error = left(p_error, 300),
           status = CASE WHEN tries + 1 >= 3 THEN 'failed' ELSE 'queued' END WHERE id = p_id;
  ELSE
    UPDATE public.books_mail SET status = p_status, error = left(p_error, 300), sent_at = CASE WHEN p_status = 'sent' THEN NOW() END WHERE id = p_id;
  END IF;
  -- very old waiting emails are not worth sending any more
  UPDATE public.books_mail SET status = 'skipped', error = 'too old' WHERE status = 'queued' AND created_at < NOW() - INTERVAL '3 days';
END $$;
REVOKE ALL ON FUNCTION public._books_mail_mark(BIGINT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_mail_mark(BIGINT, TEXT, TEXT) TO service_role;

-- ═══ 5. Delete my account (Books-only users) ══════════════════════════════
CREATE OR REPLACE FUNCTION public._books_delete_account(p_user UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pr public.profiles; cl public.clients; s public.books_subs; paid JSONB;
BEGIN
  SELECT * INTO pr FROM public.profiles WHERE id = p_user;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'Account not found.'; END IF;
  IF pr.role IS DISTINCT FROM 'client' THEN RAISE EXCEPTION 'Staff logins cannot be deleted here.'; END IF;
  SELECT * INTO cl FROM public.clients WHERE profile_id = p_user LIMIT 1;
  IF cl.id IS NOT NULL THEN
    SELECT * INTO s FROM public.books_subs WHERE client_id = cl.id;
    IF NOT coalesce(s.books_only, false)
       OR EXISTS (SELECT 1 FROM public.tax_returns WHERE client_id = cl.id)
       OR EXISTS (SELECT 1 FROM public.engagement_letters WHERE client_id = cl.id) THEN
      RAISE EXCEPTION 'This login is also your TaxMate client account, so it cannot be deleted here. Please contact TaxMate.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.vi_documents WHERE client_id = cl.id AND status <> 'draft') THEN
      RAISE EXCEPTION 'You have issued invoices, which must be kept as tax records. Download them (Invoices → Reports), then contact TaxMate and we will close your account.';
    END IF;
    -- keep only the paid TaxMate invoices (number, date, amount) — needed for TaxMate's own accounts
    SELECT coalesce(jsonb_agg(jsonb_build_object('invoice_no', invoice_no, 'issue_date', issue_date, 'paid_date', paid_date, 'amount', total_amount) ORDER BY issue_date), '[]'::jsonb)
      INTO paid FROM public.invoices WHERE client_id = cl.id AND status = 'paid';
    INSERT INTO public.books_deleted_log (client_id, name, country, plan_key, signed_up, paid)
    VALUES (cl.id, cl.full_name, s.country, s.plan_key, s.created_at::date, paid);
    BEGIN
      PERFORM public._push_send('admin', NULL, '🗑 A Books user deleted their account', coalesce(cl.full_name, '') || coalesce(' · ' || s.country, ''), '/admin/books', 'bkd');
    EXCEPTION WHEN others THEN NULL; END;
    DELETE FROM public.clients WHERE id = cl.id;            -- Books, invoices, family, settings… go with it
  END IF;
  -- links that would stop the login being removed
  UPDATE public.clients SET created_by = NULL WHERE created_by = p_user;
  UPDATE public.invoices SET created_by = NULL WHERE created_by = p_user;
  UPDATE public.iit_calculations SET created_by = NULL WHERE created_by = p_user;
  UPDATE public.tax_returns SET created_by = NULL WHERE created_by = p_user;
  UPDATE public.tax_updates SET created_by = NULL WHERE created_by = p_user;
  DELETE FROM public.update_requests WHERE profile_id = p_user;
  RETURN jsonb_build_object('ok', true, 'client_id', cl.id, 'name', coalesce(cl.full_name, pr.full_name), 'email', coalesce(cl.email, pr.email));
END $$;
REVOKE ALL ON FUNCTION public._books_delete_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_delete_account(UUID) TO service_role;

-- ═══ 6. Every 15 minutes: send the Books emails (portal-admin "mail_outbox") ═
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'taxmate-books-mail';
    PERFORM cron.schedule('taxmate-books-mail', '*/15 * * * *', $job$
      SELECT net.http_post(
        url := 'https://qipehxixvulvrubjifvi.supabase.co/functions/v1/portal-admin',
        headers := jsonb_build_object('Content-Type', 'application/json',
                     'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFpcGVoeGl4dnVsdnJ1YmppZnZpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE5MTE3NTUsImV4cCI6MjEwNzQ4Nzc1NX0.52tQGPTJTBVAsH7QPeyRNRBbrYCYbi9lDSfaoPSWlu4',
                     'x-cron-key', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'taxmate_cron_key' LIMIT 1)),
        body := '{"action":"mail_outbox"}'::jsonb,
        timeout_milliseconds := 60000);
    $job$);
  END IF;
END $$;

-- ✅ Check (one row — every column should be true)
SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'email_verified_at') AS verify_column,
       to_regprocedure('public._self_reset_new(text,text)') IS NOT NULL AND NOT has_function_privilege('anon', 'public._self_reset_new(text,text)', 'EXECUTE') AS forgot_password,
       has_function_privilege('anon', 'public.verify_my_email(uuid)', 'EXECUTE') AS confirm_email,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_books_mail_paid') AS payment_email,
       to_regprocedure('public._books_delete_account(uuid)') IS NOT NULL AND NOT has_function_privilege('authenticated', 'public._books_delete_account(uuid)', 'EXECUTE') AS delete_account,
       EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'taxmate-books-mail') AS mail_job;
