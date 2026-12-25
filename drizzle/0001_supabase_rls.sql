-- ==============================================================================
-- Supabase Row-Level Security (RLS) Policies — Defense-in-Depth
-- Apply this migration after pushing Drizzle schema to your Supabase project.
-- Follows Supabase Postgres best practices:
--   - Explicit TO authenticated (never deprecated auth.role())
--   - (select auth.uid()) = user_id (initPlan cached per statement)
--   - UPDATE policies include both USING and WITH CHECK
-- ==============================================================================

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'user_settings',
    'daily_logs',
    'habits',
    'habit_logs',
    'projects',
    'tasks',
    'targets',
    'focus_sessions',
    'exercises',
    'workout_templates',
    'workouts',
    'workout_sets',
    'library_items',
    'vault_notes'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

    EXECUTE format('DROP POLICY IF EXISTS "%s_select_own" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_select_own" ON public.%I FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%s_insert_own" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_insert_own" ON public.%I FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%s_update_own" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_update_own" ON public.%I FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS "%s_delete_own" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_delete_own" ON public.%I FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);',
      tbl, tbl
    );
  END LOOP;
END $$;
