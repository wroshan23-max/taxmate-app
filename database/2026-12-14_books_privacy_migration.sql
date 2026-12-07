-- ═══════════════════════════════════════════════════════════════════════════
--  V103 — TaxMate Books is private
--  • TaxMate staff can no longer open anyone's Books (accounts, entries, budgets, goals, bill photos).
--  • They see only what the client sends: Year end → "Send to TaxMate" shares the year's totals,
--    the monthly figures for the income sheet, the year-end balances for the A&L, and only the
--    tax items (donations, solar, tax paid, tax deducted) with their bill photos.
--  • "Let TaxMate see my Books" — the client opens everything to TaxMate for 1–7 days (stops by
--    itself, or any time). Staff get a push when it is switched on.
--  • New Books bill photos are kept out of the firm's OneDrive (Supabase storage, folder <client>/books/).
--  • Admin preview ("view as client") does not show Books.
--  Run after V98. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Help access ═══════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.books_access (
  client_id  UUID PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  help_until TIMESTAMPTZ,
  granted_at TIMESTAMPTZ,
  stopped_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.books_access ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.books_access FROM anon, authenticated;
DROP POLICY IF EXISTS "Books access read" ON public.books_access;
CREATE POLICY "Books access read" ON public.books_access FOR SELECT USING (public.is_admin() OR client_id = public.my_client_id());

-- staff may open this client's Books now? (only while help access is on)
CREATE OR REPLACE FUNCTION public._books_staff_can(p_client UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_admin() AND EXISTS (SELECT 1 FROM public.books_access WHERE client_id = p_client AND help_until > NOW());
$$;
REVOKE ALL ON FUNCTION public._books_staff_can(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_staff_can(UUID) TO authenticated;

-- the client's own Books (not an admin's "view as client" preview)
CREATE OR REPLACE FUNCTION public._books_me(p_client UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_client IS NOT NULL AND p_client = public.my_client_id() AND NOT (public._view_as() IS NOT NULL AND public._real_admin());
$$;
REVOKE ALL ON FUNCTION public._books_me(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_me(UUID) TO authenticated;

-- ═══ 2. Who can read / change Books ═══════════════════════════════════════
DROP POLICY IF EXISTS "Books accounts read" ON public.books_accounts;
CREATE POLICY "Books accounts read" ON public.books_accounts FOR SELECT USING (public._books_me(client_id) OR public._books_staff_can(client_id));
DROP POLICY IF EXISTS "Books accounts write" ON public.books_accounts;
CREATE POLICY "Books accounts write" ON public.books_accounts FOR ALL
  USING (public._books_staff_can(client_id) OR (public._books_me(client_id) AND public._books_can_write(client_id)))
  WITH CHECK (public._books_staff_can(client_id) OR (public._books_me(client_id) AND public._books_can_write(client_id)));

DROP POLICY IF EXISTS "Books entries read" ON public.books_entries;
CREATE POLICY "Books entries read" ON public.books_entries FOR SELECT USING (public._books_me(client_id) OR public._books_staff_can(client_id));
DROP POLICY IF EXISTS "Books entries write" ON public.books_entries;
CREATE POLICY "Books entries write" ON public.books_entries FOR ALL
  USING (public._books_staff_can(client_id) OR (public._books_me(client_id) AND public._books_can_write(client_id)))
  WITH CHECK (public._books_staff_can(client_id) OR (public._books_me(client_id) AND public._books_can_write(client_id)));

DROP POLICY IF EXISTS "Books settings own" ON public.books_settings;
CREATE POLICY "Books settings own" ON public.books_settings FOR ALL
  USING (public._books_me(client_id) OR public._books_staff_can(client_id))
  WITH CHECK (public._books_staff_can(client_id) OR (public._books_me(client_id) AND public._books_can_write(client_id)));

-- ═══ 3. Bill photos ═══════════════════════════════════════════════════════
ALTER TABLE public.client_documents ADD COLUMN IF NOT EXISTS books_private BOOLEAN NOT NULL DEFAULT false;
UPDATE public.client_documents SET books_private = true WHERE note = 'TaxMate Books' AND NOT books_private;

-- a bill photo the client sent with a shared year (a tax item)
CREATE OR REPLACE FUNCTION public._books_doc_shared(p_client UUID, p_doc UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.books_years y WHERE y.client_id = p_client AND y.status IN ('shared', 'reviewed')
                   AND coalesce(y.summary->'tax_items', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('doc_id', p_doc::text)));
$$;
REVOKE ALL ON FUNCTION public._books_doc_shared(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_doc_shared(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public._books_doc_staff_ok(p_client UUID, p_doc UUID, p_private BOOLEAN) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT coalesce(p_private, false) OR public._books_staff_can(p_client) OR public._books_doc_shared(p_client, p_doc);
$$;
REVOKE ALL ON FUNCTION public._books_doc_staff_ok(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_doc_staff_ok(UUID, UUID, BOOLEAN) TO authenticated;

DROP POLICY IF EXISTS "Admins manage documents" ON public.client_documents;
CREATE POLICY "Admins manage documents" ON public.client_documents FOR ALL
  USING (public.is_admin() AND public._books_doc_staff_ok(client_id, id, books_private))
  WITH CHECK (public.is_admin() AND public._books_doc_staff_ok(client_id, id, books_private));

-- the files themselves (Supabase storage): <client>/books/… only with help access or when shared
CREATE OR REPLACE FUNCTION public._books_file_staff_ok(p_name TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT split_part(p_name, '/', 2) <> 'books'
      OR EXISTS (SELECT 1 FROM public.client_documents d WHERE d.path = p_name AND public._books_doc_staff_ok(d.client_id, d.id, true))
      OR (split_part(p_name, '/', 1) ~ '^[0-9a-f-]{36}$' AND public._books_staff_can(split_part(p_name, '/', 1)::uuid));
$$;
REVOKE ALL ON FUNCTION public._books_file_staff_ok(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_file_staff_ok(TEXT) TO authenticated;

DROP POLICY IF EXISTS "client-docs admin all" ON storage.objects;
CREATE POLICY "client-docs admin all" ON storage.objects FOR ALL
  USING (bucket_id = 'client-docs' AND public.is_admin() AND public._books_file_staff_ok(name))
  WITH CHECK (bucket_id = 'client-docs' AND public.is_admin() AND public._books_file_staff_ok(name));

-- ═══ 4. Help access: switch on / off (the client) ═════════════════════════
CREATE OR REPLACE FUNCTION public.books_help_access(p_days INT) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := public.my_client_id(); nm TEXT; until TIMESTAMPTZ;
BEGIN
  IF cid IS NULL OR NOT public._books_me(cid) THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF coalesce(p_days, 0) <= 0 THEN
    INSERT INTO public.books_access (client_id, help_until, stopped_at, updated_at) VALUES (cid, NULL, NOW(), NOW())
    ON CONFLICT (client_id) DO UPDATE SET help_until = NULL, stopped_at = NOW(), updated_at = NOW();
    RETURN jsonb_build_object('help_until', NULL);
  END IF;
  until := NOW() + make_interval(days => least(p_days, 7));
  INSERT INTO public.books_access (client_id, help_until, granted_at, updated_at) VALUES (cid, until, NOW(), NOW())
  ON CONFLICT (client_id) DO UPDATE SET help_until = until, granted_at = NOW(), stopped_at = NULL, updated_at = NOW();
  SELECT full_name INTO nm FROM public.clients WHERE id = cid;
  BEGIN
    PERFORM public._push_send('admin', NULL, '🔓 Books opened to TaxMate', coalesce(nm, 'A client') || ' let TaxMate see their Books for ' || least(p_days, 7) || ' day(s).',
      '/admin/clients/' || cid || '?tab=books', 'bka' || left(cid::text, 8));
  EXCEPTION WHEN others THEN NULL; END;
  RETURN jsonb_build_object('help_until', until);
END $$;
REVOKE ALL ON FUNCTION public.books_help_access(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_help_access(INT) TO authenticated;

-- ═══ 5. Staff: what they may see of a client's Books ══════════════════════
CREATE OR REPLACE FUNCTION public.admin_books_view(p_client UUID) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.books_access;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  SELECT * INTO a FROM public.books_access WHERE client_id = p_client;
  RETURN jsonb_build_object(
    'help_until', CASE WHEN a.help_until > NOW() THEN a.help_until END,
    'uses_books', EXISTS (SELECT 1 FROM public.books_accounts WHERE client_id = p_client) OR EXISTS (SELECT 1 FROM public.books_entries WHERE client_id = p_client),
    'years', coalesce((SELECT jsonb_agg(to_jsonb(y) ORDER BY y.ya DESC) FROM public.books_years y WHERE y.client_id = p_client), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.admin_books_view(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_view(UUID) TO authenticated;

-- ═══ 6. Sharing a year: room for the tax items and monthly figures ════════
CREATE OR REPLACE FUNCTION public.books_share_year(p_ya TEXT, p_summary JSONB, p_note TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID := public.my_client_id(); nm TEXT; st TEXT;
BEGIN
  IF cid IS NULL OR NOT public._books_me(cid) THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF p_ya !~ '^\d{4}/\d{2}$' THEN RAISE EXCEPTION 'Invalid year.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.books_entries WHERE client_id = cid AND ya = p_ya) THEN RAISE EXCEPTION 'Nothing recorded for Y/A % yet.', p_ya; END IF;
  SELECT status INTO st FROM public.books_years WHERE client_id = cid AND ya = p_ya;
  IF st IN ('shared', 'reviewed') THEN RAISE EXCEPTION 'Y/A % is already shared with TaxMate.', p_ya; END IF;
  IF p_summary IS NOT NULL AND (jsonb_typeof(p_summary) <> 'object' OR octet_length(p_summary::text) > 400000) THEN RAISE EXCEPTION 'Summary too large.'; END IF;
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

-- ✅ Check (one row — every column should be true)
SELECT position('_books_staff_can' IN (SELECT qual FROM pg_policies WHERE tablename = 'books_entries' AND policyname = 'Books entries read')) > 0 AS entries_private,
       position('_books_staff_can' IN (SELECT qual FROM pg_policies WHERE tablename = 'books_accounts' AND policyname = 'Books accounts read')) > 0 AS accounts_private,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'client_documents' AND column_name = 'books_private') AS bill_photos_private,
       position('_books_file_staff_ok' IN (SELECT qual FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'client-docs admin all')) > 0 AS files_private,
       to_regprocedure('public.books_help_access(integer)') IS NOT NULL AS help_access,
       to_regprocedure('public.admin_books_view(uuid)') IS NOT NULL AS staff_view;
