-- ═══════════════════════════════════════════════════════════════════════════
--  V95 — TaxMate Books: Family members
--  • The person who owns the Books (who signed up first) is the Family Admin.
--    They add members by an invite link, or create a login for them (temporary password).
--  • For each member the Admin chooses: role (member = records, viewer = sees only), which money
--    accounts they can use, whether they see everyone's entries in those accounts or only their own,
--    and an optional monthly spending limit.
--  • Every entry keeps who recorded it (created_by) → "Recorded by Nadeesha" for the Admin.
--  • Alerts to the Admin: a member's expense over the alert amount, a member going over their limit.
--  • New Family plan (Rs. 1,490 / month, Rs. 14,900 / year, Admin + 4 members). TaxMate clients with
--    the full Books add-on can also have 4 members.
--  Run after V94. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══ 1. Family plan in the plans list ═════════════════════════════════════
UPDATE public.app_settings SET value = jsonb_set(value, '{plans}', (
  SELECT jsonb_agg(x ORDER BY CASE x->>'key' WHEN 'personal' THEN 1 WHEN 'global' THEN 2 WHEN 'family' THEN 3 WHEN 'business' THEN 4 ELSE 5 END)
    FROM jsonb_array_elements(coalesce(value->'plans', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'key', 'family', 'name', 'Family', 'si', 'පවුල', 'price', 1490, 'annual', 14900, 'accounts', 20, 'entries_month', 0, 'multi_currency', true, 'members', 4, 'active', true,
      'tagline', 'The whole family records in one place — you see who spent what',
      'features', jsonb_build_array('Everything in Global', 'You + 4 family members', 'Choose which accounts each one sees', 'Monthly limits and big-spend alerts', 'Family savings goals')))) x))
WHERE key = 'books_plans' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(value->'plans', '[]'::jsonb)) p WHERE p->>'key' = 'family');

CREATE OR REPLACE FUNCTION public._books_plan_def(p_key TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c JSONB := public._books_cfg(); d JSONB;
BEGIN
  IF p_key IS NULL THEN RETURN NULL; END IF;
  IF p_key = 'free' THEN RETURN (c->'free') || jsonb_build_object('key', 'free', 'price', 0, 'annual', 0, 'rank', 0, 'members', 0); END IF;
  IF p_key = 'full' THEN
    RETURN jsonb_build_object('key', 'full', 'name', 'TaxMate client', 'price', 0, 'annual', 0, 'accounts', 0, 'entries_month', 0, 'multi_currency', true, 'members', 4, 'rank', 9);
  END IF;
  SELECT x INTO d FROM jsonb_array_elements(coalesce(c->'plans', '[]'::jsonb)) x WHERE x->>'key' = p_key;
  IF d IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('members', 0) || d || jsonb_build_object('rank', CASE p_key WHEN 'personal' THEN 1 WHEN 'global' THEN 2 WHEN 'family' THEN 3 WHEN 'business' THEN 4 ELSE 1 END);
END $$;
REVOKE ALL ON FUNCTION public._books_plan_def(TEXT) FROM PUBLIC, anon, authenticated;

-- how many members the owner's plan allows now
CREATE OR REPLACE FUNCTION public._books_family_allow(p_owner UUID) RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((public._books_plan_def(public._books_tier(p_owner))->>'members')::int, 0);
$$;
REVOKE ALL ON FUNCTION public._books_family_allow(UUID) FROM PUBLIC, anon, authenticated;

-- ═══ 2. Members ═══════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.books_family_members (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_client  UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  member_user   UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  member_client UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  name          TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  relation      TEXT CHECK (relation IS NULL OR length(relation) <= 30),
  role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'viewer')),
  account_ids   UUID[] NOT NULL DEFAULT '{}',
  see_all       BOOLEAN NOT NULL DEFAULT true,       -- false = only their own entries
  monthly_limit NUMERIC(14,2) CHECK (monthly_limit IS NULL OR monthly_limit >= 0),
  status        TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'removed')),
  invite_token  UUID UNIQUE DEFAULT gen_random_uuid(),
  invite_expires TIMESTAMPTZ DEFAULT NOW() + INTERVAL '14 days',
  last_alert    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  joined_at     TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS books_family_owner_idx ON public.books_family_members (owner_client);
CREATE INDEX IF NOT EXISTS books_family_user_idx ON public.books_family_members (member_user) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS books_family_one_idx ON public.books_family_members (owner_client, member_user) WHERE status <> 'removed' AND member_user IS NOT NULL;
ALTER TABLE public.books_family_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Books family read" ON public.books_family_members;
CREATE POLICY "Books family read" ON public.books_family_members FOR SELECT
  USING (public.is_admin() OR owner_client = public.my_client_id() OR member_user = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON public.books_family_members FROM anon, authenticated;

-- who recorded the entry
ALTER TABLE public.books_entries ADD COLUMN IF NOT EXISTS created_by UUID;
CREATE INDEX IF NOT EXISTS books_entries_by_idx ON public.books_entries (client_id, created_by);
CREATE OR REPLACE FUNCTION public._books_by_trg() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN NEW.created_by := coalesce(auth.uid(), NEW.created_by);
  ELSE NEW.created_by := OLD.created_by; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_by ON public.books_entries;
CREATE TRIGGER trg_books_by BEFORE INSERT OR UPDATE ON public.books_entries FOR EACH ROW EXECUTE FUNCTION public._books_by_trg();

ALTER TABLE public.books_subs DROP CONSTRAINT IF EXISTS books_subs_source_check;
ALTER TABLE public.books_subs ADD CONSTRAINT books_subs_source_check CHECK (source IN ('signup', 'client', 'admin', 'family'));

-- ═══ 3. What a member may see and do ══════════════════════════════════════
CREATE OR REPLACE FUNCTION public._books_fm(p_owner UUID) RETURNS public.books_family_members LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.books_family_members WHERE owner_client = p_owner AND member_user = auth.uid() AND status = 'active' LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._books_fm(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._books_fm(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public._books_fm_on(p_owner UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (public._books_fm(p_owner)).id IS NOT NULL;
$$;
CREATE OR REPLACE FUNCTION public._books_fm_acc(p_owner UUID, p_acc UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(p_acc = ANY((public._books_fm(p_owner)).account_ids), false);
$$;
CREATE OR REPLACE FUNCTION public._books_fm_read(p_owner UUID, p_acc UUID, p_to UUID, p_by UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id IS NOT NULL AND (p_acc = ANY(m.account_ids) OR (p_to IS NOT NULL AND p_to = ANY(m.account_ids))) AND (m.see_all OR p_by = auth.uid())
    FROM (SELECT (public._books_fm(p_owner)).*) m;
$$;
CREATE OR REPLACE FUNCTION public._books_fm_write(p_owner UUID, p_acc UUID, p_to UUID, p_by UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id IS NOT NULL AND m.role = 'member' AND coalesce(p_by, auth.uid()) = auth.uid()
     AND p_acc = ANY(m.account_ids) AND (p_to IS NULL OR p_to = ANY(m.account_ids))
     AND public._books_family_allow(p_owner) > 0
    FROM (SELECT (public._books_fm(p_owner)).*) m;
$$;
DO $$ DECLARE f TEXT; BEGIN
  FOREACH f IN ARRAY ARRAY['public._books_fm_on(uuid)', 'public._books_fm_acc(uuid,uuid)', 'public._books_fm_read(uuid,uuid,uuid,uuid)', 'public._books_fm_write(uuid,uuid,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Books accounts family read" ON public.books_accounts;
CREATE POLICY "Books accounts family read" ON public.books_accounts FOR SELECT USING (public._books_fm_acc(client_id, id));
DROP POLICY IF EXISTS "Books entries family read" ON public.books_entries;
CREATE POLICY "Books entries family read" ON public.books_entries FOR SELECT USING (public._books_fm_read(client_id, account_id, to_account_id, created_by));
DROP POLICY IF EXISTS "Books entries family add" ON public.books_entries;
CREATE POLICY "Books entries family add" ON public.books_entries FOR INSERT WITH CHECK (public._books_fm_write(client_id, account_id, to_account_id, created_by));
DROP POLICY IF EXISTS "Books entries family change" ON public.books_entries;
CREATE POLICY "Books entries family change" ON public.books_entries FOR UPDATE
  USING (created_by = auth.uid() AND public._books_fm_write(client_id, account_id, to_account_id, created_by))
  WITH CHECK (public._books_fm_write(client_id, account_id, to_account_id, created_by));
DROP POLICY IF EXISTS "Books entries family delete" ON public.books_entries;
CREATE POLICY "Books entries family delete" ON public.books_entries FOR DELETE
  USING (created_by = auth.uid() AND public._books_fm_write(client_id, account_id, to_account_id, created_by));
DROP POLICY IF EXISTS "Books settings family read" ON public.books_settings;
CREATE POLICY "Books settings family read" ON public.books_settings FOR SELECT USING (public._books_fm_on(client_id));
DROP POLICY IF EXISTS "Books years family read" ON public.books_years;
CREATE POLICY "Books years family read" ON public.books_years FOR SELECT USING (public._books_fm_on(client_id));

-- ═══ 4. Family info (owner or member) ═════════════════════════════════════
CREATE OR REPLACE FUNCTION public.books_family(p_owner UUID DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE own UUID := coalesce(p_owner, my_client_id()); is_owner BOOLEAN; m public.books_family_members; o public.clients;
BEGIN
  IF own IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  is_owner := own = my_client_id() OR is_admin();
  m := public._books_fm(own);
  IF NOT is_owner AND m.id IS NULL THEN RAISE EXCEPTION 'You are not in this family.'; END IF;
  SELECT * INTO o FROM public.clients WHERE id = own;
  RETURN jsonb_build_object(
    'owner', jsonb_build_object('client_id', o.id, 'name', o.full_name, 'user_id', o.profile_id),
    'is_owner', is_owner, 'allow', public._books_family_allow(own),
    'me', CASE WHEN is_owner THEN NULL ELSE jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'see_all', m.see_all, 'account_ids', to_jsonb(m.account_ids), 'monthly_limit', m.monthly_limit) END,
    'members', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'relation', x.relation, 'role', x.role, 'status', x.status, 'user_id', x.member_user,
                 'see_all', x.see_all, 'account_ids', to_jsonb(x.account_ids), 'monthly_limit', x.monthly_limit, 'joined_at', x.joined_at, 'created_at', x.created_at,
                 'invite_token', CASE WHEN is_owner AND x.status = 'invited' AND x.invite_expires > NOW() THEN x.invite_token END,
                 'invite_expires', CASE WHEN is_owner THEN x.invite_expires END) ORDER BY x.created_at)
               FROM public.books_family_members x WHERE x.owner_client = own AND x.status <> 'removed' AND (is_owner OR x.status = 'active')), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.books_family(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_family(UUID) TO authenticated;

-- families I belong to (as a member)
CREATE OR REPLACE FUNCTION public.my_books_families() RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'owner_client', m.owner_client, 'owner_name', c.full_name, 'role', m.role, 'name', m.name) ORDER BY m.joined_at), '[]'::jsonb)
    FROM public.books_family_members m JOIN public.clients c ON c.id = m.owner_client
   WHERE m.member_user = auth.uid() AND m.status = 'active';
$$;
REVOKE ALL ON FUNCTION public.my_books_families() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_books_families() TO authenticated;

-- ═══ 5. Owner: invite, change, remove ═════════════════════════════════════
CREATE OR REPLACE FUNCTION public._books_family_check(p_owner UUID, p_accounts UUID[]) RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(coalesce(p_accounts, '{}')) a WHERE NOT EXISTS (SELECT 1 FROM public.books_accounts b WHERE b.id = a AND b.client_id = p_owner)) THEN
    RAISE EXCEPTION 'Choose accounts from your own Books.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._books_family_check(UUID, UUID[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.books_family_invite(p_name TEXT, p_relation TEXT, p_role TEXT, p_accounts UUID[], p_see_all BOOLEAN, p_limit NUMERIC)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE own UUID := my_client_id(); allow INT; n INT; r public.books_family_members;
BEGIN
  IF own IS NULL OR public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  allow := public._books_family_allow(own);
  IF allow <= 0 THEN RAISE EXCEPTION 'Family members are in the Family plan. Upgrade in Books → Plan · පවුලේ අය එකතු කරන්න Family plan එක ගන්න.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('books-family:' || own::text));
  SELECT count(*) INTO n FROM public.books_family_members WHERE owner_client = own AND status = 'active'
     OR (owner_client = own AND status = 'invited' AND invite_expires > NOW());
  IF n >= allow THEN RAISE EXCEPTION 'Your plan has up to % family members.', allow; END IF;
  PERFORM public._books_family_check(own, p_accounts);
  INSERT INTO public.books_family_members (owner_client, name, relation, role, account_ids, see_all, monthly_limit)
  VALUES (own, left(trim(p_name), 60), nullif(left(trim(coalesce(p_relation, '')), 30), ''), CASE WHEN p_role = 'viewer' THEN 'viewer' ELSE 'member' END,
          coalesce(p_accounts, '{}'), coalesce(p_see_all, true), nullif(p_limit, 0))
  RETURNING * INTO r;
  RETURN jsonb_build_object('id', r.id, 'invite_token', r.invite_token, 'invite_expires', r.invite_expires);
END $$;
REVOKE ALL ON FUNCTION public.books_family_invite(TEXT, TEXT, TEXT, UUID[], BOOLEAN, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_family_invite(TEXT, TEXT, TEXT, UUID[], BOOLEAN, NUMERIC) TO authenticated;

CREATE OR REPLACE FUNCTION public.books_family_update(p_member UUID, p_name TEXT, p_relation TEXT, p_role TEXT, p_accounts UUID[], p_see_all BOOLEAN, p_limit NUMERIC, p_new_link BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE own UUID := my_client_id(); r public.books_family_members;
BEGIN
  IF own IS NULL OR public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  PERFORM public._books_family_check(own, p_accounts);
  UPDATE public.books_family_members SET name = coalesce(nullif(left(trim(p_name), 60), ''), name), relation = nullif(left(trim(coalesce(p_relation, '')), 30), ''),
         role = CASE WHEN p_role = 'viewer' THEN 'viewer' ELSE 'member' END, account_ids = coalesce(p_accounts, '{}'), see_all = coalesce(p_see_all, true),
         monthly_limit = nullif(p_limit, 0), updated_at = NOW(),
         invite_token = CASE WHEN p_new_link AND status = 'invited' THEN gen_random_uuid() ELSE invite_token END,
         invite_expires = CASE WHEN p_new_link AND status = 'invited' THEN NOW() + INTERVAL '14 days' ELSE invite_expires END
   WHERE id = p_member AND owner_client = own AND status <> 'removed'
  RETURNING * INTO r;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Member not found.'; END IF;
  RETURN jsonb_build_object('id', r.id, 'invite_token', CASE WHEN r.status = 'invited' THEN r.invite_token END);
END $$;
REVOKE ALL ON FUNCTION public.books_family_update(UUID, TEXT, TEXT, TEXT, UUID[], BOOLEAN, NUMERIC, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_family_update(UUID, TEXT, TEXT, TEXT, UUID[], BOOLEAN, NUMERIC, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.books_family_remove(p_member UUID) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE own UUID := my_client_id(); r public.books_family_members;
BEGIN
  IF own IS NULL OR public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  UPDATE public.books_family_members SET status = 'removed', invite_token = NULL, updated_at = NOW()
   WHERE id = p_member AND (owner_client = own OR member_user = auth.uid()) AND status <> 'removed' RETURNING * INTO r;   -- a member may also leave
  IF r.id IS NULL THEN RAISE EXCEPTION 'Member not found.'; END IF;
  IF r.member_client IS NOT NULL AND r.owner_client = own THEN
    PERFORM public._notify_client(r.member_client, 'books', 'You left a family in TaxMate Books', 'Your own Books stays as it is.', '/client/books');
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.books_family_remove(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_family_remove(UUID) TO authenticated;

-- ═══ 6. Joining ═══════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.books_invite_info(p_token UUID) RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT jsonb_build_object('status', CASE WHEN m.status = 'invited' AND m.invite_expires < NOW() THEN 'expired' ELSE m.status END,
                    'owner_name', c.full_name, 'name', m.name, 'role', m.role, 'relation', m.relation)
                     FROM public.books_family_members m JOIN public.clients c ON c.id = m.owner_client WHERE m.invite_token = p_token),
                  jsonb_build_object('status', 'missing'));
$$;
REVOKE ALL ON FUNCTION public.books_invite_info(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.books_invite_info(UUID) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public._books_join(p_user UUID, p_token UUID) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.books_family_members; mc UUID; nm TEXT;
BEGIN
  SELECT * INTO m FROM public.books_family_members WHERE invite_token = p_token FOR UPDATE;
  IF m.id IS NULL OR m.status = 'removed' THEN RAISE EXCEPTION 'This invite link is not valid. Ask for a new one.'; END IF;
  IF m.status = 'active' THEN RAISE EXCEPTION 'This invite was already used. Please sign in.'; END IF;
  IF m.invite_expires < NOW() THEN RAISE EXCEPTION 'This invite link has expired. Ask for a new one.'; END IF;
  SELECT id, full_name INTO mc, nm FROM public.clients WHERE profile_id = p_user LIMIT 1;
  IF mc = m.owner_client THEN RAISE EXCEPTION 'This is your own family — send the link to the family member.'; END IF;
  IF EXISTS (SELECT 1 FROM public.books_family_members WHERE owner_client = m.owner_client AND member_user = p_user AND status <> 'removed') THEN
    RAISE EXCEPTION 'You are already in this family.';
  END IF;
  IF public._books_family_allow(m.owner_client) <= 0 THEN RAISE EXCEPTION 'This family''s plan does not include members right now.'; END IF;
  UPDATE public.books_family_members SET member_user = p_user, member_client = mc, status = 'active', joined_at = NOW(), invite_token = NULL, updated_at = NOW() WHERE id = m.id;
  PERFORM public._notify_client(m.owner_client, 'books', '👪 ' || coalesce(nm, m.name) || ' joined your family Books', 'They can now record in the accounts you chose.', '/client/books?tab=family');
  RETURN jsonb_build_object('owner_client', m.owner_client, 'member_id', m.id);
END $$;
REVOKE ALL ON FUNCTION public._books_join(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- a signed-in person accepts
CREATE OR REPLACE FUNCTION public.books_accept_invite(p_token UUID) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in first.'; END IF;
  IF public._view_as() IS NOT NULL THEN RAISE EXCEPTION 'This is a preview.'; END IF;
  RETURN public._books_join(auth.uid(), p_token);
END $$;
REVOKE ALL ON FUNCTION public.books_accept_invite(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.books_accept_invite(UUID) TO authenticated;

-- a new person (portal-admin created the login): their own Books account (Free) + join
CREATE OR REPLACE FUNCTION public._books_member_client(p_user UUID, p_name TEXT, p_email TEXT, p_mobile TEXT, p_owner UUID) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid UUID; cur TEXT;
BEGIN
  SELECT id INTO cid FROM public.clients WHERE profile_id = p_user LIMIT 1;
  IF cid IS NOT NULL THEN RETURN cid; END IF;
  INSERT INTO public.clients (profile_id, full_name, email, mobile, source, registered_at, registration)
  VALUES (p_user, left(trim(p_name), 120), lower(trim(p_email)), nullif(left(regexp_replace(coalesce(p_mobile, ''), '[^0-9+]', '', 'g'), 20), ''), 'books_app', NOW(),
          jsonb_build_object('books', true, 'family_of', p_owner))
  RETURNING id INTO cid;
  UPDATE public.profiles SET full_name = left(trim(p_name), 120), role = 'client' WHERE id = p_user;
  INSERT INTO public.books_subs (client_id, books_only, source) VALUES (cid, true, 'family') ON CONFLICT (client_id) DO NOTHING;
  SELECT data->>'display_currency' INTO cur FROM public.books_settings WHERE client_id = p_owner;
  IF cur ~ '^[A-Z]{3}$' THEN INSERT INTO public.books_settings (client_id, data) VALUES (cid, jsonb_build_object('display_currency', cur)) ON CONFLICT (client_id) DO NOTHING; END IF;
  RETURN cid;
END $$;
REVOKE ALL ON FUNCTION public._books_member_client(UUID, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._books_join_new(p_user UUID, p_token UUID, p JSONB) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.books_family_members;
BEGIN
  SELECT * INTO m FROM public.books_family_members WHERE invite_token = p_token;
  IF m.id IS NULL THEN RAISE EXCEPTION 'This invite link is not valid. Ask for a new one.'; END IF;
  PERFORM public._books_member_client(p_user, coalesce(nullif(p->>'full_name', ''), m.name), p->>'email', p->>'mobile', m.owner_client);
  RETURN public._books_join(p_user, p_token);
END $$;
REVOKE ALL ON FUNCTION public._books_join_new(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_join_new(UUID, UUID, JSONB) TO service_role;

-- the owner creates a login for the member (portal-admin makes the user with a temporary password)
CREATE OR REPLACE FUNCTION public._books_family_add_login(p_owner_user UUID, p_user UUID, p JSONB) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE own UUID; allow INT; n INT; mc UUID; accs UUID[]; r public.books_family_members;
BEGIN
  SELECT id INTO own FROM public.clients WHERE profile_id = p_owner_user LIMIT 1;
  IF own IS NULL THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  allow := public._books_family_allow(own);
  IF allow <= 0 THEN RAISE EXCEPTION 'Family members are in the Family plan. Upgrade in Books → Plan.'; END IF;
  SELECT count(*) INTO n FROM public.books_family_members WHERE owner_client = own AND (status = 'active' OR (status = 'invited' AND invite_expires > NOW()));
  IF n >= allow THEN RAISE EXCEPTION 'Your plan has up to % family members.', allow; END IF;
  SELECT array_agg(x::uuid) INTO accs FROM jsonb_array_elements_text(coalesce(p->'account_ids', '[]'::jsonb)) x;
  PERFORM public._books_family_check(own, accs);
  mc := public._books_member_client(p_user, p->>'full_name', p->>'email', p->>'mobile', own);
  UPDATE public.profiles SET temp_password_at = NOW() WHERE id = p_user;
  INSERT INTO public.books_family_members (owner_client, member_user, member_client, name, relation, role, account_ids, see_all, monthly_limit, status, joined_at, invite_token)
  VALUES (own, p_user, mc, left(trim(p->>'full_name'), 60), nullif(left(trim(coalesce(p->>'relation', '')), 30), ''), CASE WHEN p->>'role' = 'viewer' THEN 'viewer' ELSE 'member' END,
          coalesce(accs, '{}'), coalesce((p->>'see_all')::boolean, true), nullif((p->>'monthly_limit')::numeric, 0), 'active', NOW(), NULL)
  RETURNING * INTO r;
  RETURN jsonb_build_object('id', r.id);
END $$;
REVOKE ALL ON FUNCTION public._books_family_add_login(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._books_family_add_login(UUID, UUID, JSONB) TO service_role;

-- ═══ 7. Alerts to the Admin ═══════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public._books_family_alert() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.books_family_members; over NUMERIC; spent NUMERIC; mon TEXT := to_char(NOW() AT TIME ZONE 'Asia/Colombo', 'YYYY-MM'); m0 TIMESTAMPTZ;
BEGIN
  IF NEW.created_by IS NULL OR NEW.kind <> 'expense' THEN RETURN NEW; END IF;
  SELECT * INTO m FROM public.books_family_members WHERE owner_client = NEW.client_id AND member_user = NEW.created_by AND status = 'active';
  IF m.id IS NULL THEN RETURN NEW; END IF;
  BEGIN
    SELECT coalesce(nullif(data->>'family_alert_over', '')::numeric, 25000) INTO over FROM public.books_settings WHERE client_id = NEW.client_id;
    over := coalesce(over, 25000);
    IF over > 0 AND coalesce(NEW.amount_lkr, NEW.amount) >= over THEN
      PERFORM public._notify_client(NEW.client_id, 'books', '💸 ' || m.name || ' spent Rs. ' || to_char(coalesce(NEW.amount_lkr, NEW.amount), 'FM999,999,999,990'),
        initcap(replace(NEW.category, '_', ' ')) || coalesce(' · ' || NEW.party, '') || ' · ' || to_char(NEW.entry_date, 'DD Mon'), '/client/books?tab=family');
    END IF;
    IF coalesce(m.monthly_limit, 0) > 0 AND m.last_alert IS DISTINCT FROM mon THEN
      m0 := date_trunc('month', NOW() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo';
      SELECT coalesce(sum(coalesce(amount_lkr, amount)), 0) INTO spent FROM public.books_entries
       WHERE client_id = NEW.client_id AND created_by = m.member_user AND kind = 'expense' AND entry_date >= (m0 AT TIME ZONE 'Asia/Colombo')::date;
      IF spent > m.monthly_limit THEN
        UPDATE public.books_family_members SET last_alert = mon WHERE id = m.id;
        PERFORM public._notify_client(NEW.client_id, 'books', '⚠️ ' || m.name || ' went over the monthly limit',
          'Spent Rs. ' || to_char(spent, 'FM999,999,999,990') || ' of Rs. ' || to_char(m.monthly_limit, 'FM999,999,999,990') || ' this month.', '/client/books?tab=family');
        IF m.member_client IS NOT NULL THEN
          PERFORM public._notify_client(m.member_client, 'books', '⚠️ Monthly limit passed', 'You have spent Rs. ' || to_char(spent, 'FM999,999,999,990') || ' of Rs. ' || to_char(m.monthly_limit, 'FM999,999,999,990') || ' this month.', '/client/books');
        END IF;
      END IF;
    END IF;
  EXCEPTION WHEN others THEN RAISE WARNING 'family alert: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_books_family_alert ON public.books_entries;
CREATE TRIGGER trg_books_family_alert AFTER INSERT ON public.books_entries FOR EACH ROW EXECUTE FUNCTION public._books_family_alert();

-- ═══ 8. TaxMate admin list: who is in a family ════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_books_families() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'Admins only'; END IF;
  RETURN coalesce((SELECT jsonb_object_agg(k, v) FROM (
    SELECT m.member_client::text AS k, jsonb_build_object('family_of', c.full_name, 'role', m.role) AS v
      FROM public.books_family_members m JOIN public.clients c ON c.id = m.owner_client WHERE m.status = 'active' AND m.member_client IS NOT NULL
    UNION ALL
    SELECT m.owner_client::text, jsonb_build_object('members', count(*)) FROM public.books_family_members m WHERE m.status = 'active' GROUP BY m.owner_client) q), '{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.admin_books_families() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_books_families() TO authenticated;

-- ✅ Check (one row — every column should be true)
SELECT to_regclass('public.books_family_members') IS NOT NULL AS family_table,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'books_entries' AND column_name = 'created_by') AS recorded_by,
       EXISTS (SELECT 1 FROM public.app_settings, jsonb_array_elements(value->'plans') p WHERE key = 'books_plans' AND p->>'key' = 'family') AS family_plan,
       EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Books entries family add') AS member_rules,
       has_function_privilege('anon', 'public.books_invite_info(uuid)', 'EXECUTE') AND NOT has_function_privilege('anon', 'public._books_join_new(uuid,uuid,jsonb)', 'EXECUTE') AS access_ok,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_books_family_alert') AS alerts_ok;
