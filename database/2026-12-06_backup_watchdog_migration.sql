-- ═══════════════════════════════════════════════════════════════════════════
--  V91 — Backup watchdog
--  Every morning (09:13 Sri Lanka time) checks the nightly OneDrive backup (V52).
--  If there was no successful backup in the last 30 hours, TaxMate admins get a phone alert.
--  (The admin Dashboard also shows a red "backup" line in Needs your attention.)
--  Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public._backup_watchdog() RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE last RECORD; on_ BOOLEAN;
BEGIN
  SELECT coalesce((value->>'enabled')::boolean, true) INTO on_ FROM public.app_settings WHERE key = 'backup';
  IF on_ IS FALSE THEN RETURN 'off'; END IF;
  IF EXISTS (SELECT 1 FROM public.backups WHERE status IN ('ok', 'partial') AND started_at > NOW() - interval '30 hours') THEN RETURN 'ok'; END IF;
  SELECT status, started_at, error INTO last FROM public.backups ORDER BY started_at DESC LIMIT 1;
  BEGIN
    PERFORM public._push_send('admin', NULL, '⚠️ TaxMate backup needs attention',
      CASE WHEN last.status = 'error' THEN 'Last night''s automatic backup failed: ' || left(coalesce(last.error, 'unknown error'), 120)
           ELSE 'No successful automatic backup in the last 30 hours. Check OneDrive in Settings → File storage.' END,
      '/admin/settings?tab=storage', 'backup-watchdog');
  EXCEPTION WHEN undefined_function THEN NULL; END;
  RETURN 'alerted';
END $$;
REVOKE ALL ON FUNCTION public._backup_watchdog() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'taxmate-backup-watchdog';
  PERFORM cron.schedule('taxmate-backup-watchdog', '43 3 * * *', 'SELECT public._backup_watchdog();');   -- 09:13 Sri Lanka time
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function THEN
  RAISE NOTICE 'pg_cron not available';
END $$;

-- ✅ Check (one row): watchdog says ok when last night's backup worked
SELECT public._backup_watchdog() AS watchdog_now,
       EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'taxmate-backup-watchdog') AS job_scheduled,
       (SELECT count(*) FROM public._backup_tables() t WHERE t LIKE 'books_%' OR t = 'fx_rates') AS books_tables_in_backup;
