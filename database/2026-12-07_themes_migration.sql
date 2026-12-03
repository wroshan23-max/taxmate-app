-- ═══════════════════════════════════════════════════════════════════════════
--  V92 — Seasonal themes (Settings → Themes)
--  public_theme() returns the theme settings (app_settings key 'theme') to everyone, signed in or not,
--  so the decorations also show on the login and public calculator pages. Nothing else is exposed.
--  Only full admins can change the settings (existing "Owners manage settings" policy).
--  Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.public_theme()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT value FROM public.app_settings WHERE key = 'theme';
$$;
REVOKE ALL ON FUNCTION public.public_theme() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_theme() TO anon, authenticated;

INSERT INTO public.app_settings (key, value)
VALUES ('theme', jsonb_build_object('enabled', true, 'mode', 'auto', 'falling', true, 'greeting', true, 'themes', '{}'::jsonb))
ON CONFLICT (key) DO NOTHING;

-- ✅ Check (one row)
SELECT public.public_theme() IS NOT NULL AS theme_saved,
       has_function_privilege('anon', 'public.public_theme()', 'EXECUTE') AS anyone_can_read,
       (public.public_theme()->>'enabled') AS themes_on;
