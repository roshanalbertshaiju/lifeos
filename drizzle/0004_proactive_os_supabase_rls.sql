-- Supabase RLS for proactive OS tables (weekly_resets)
ALTER TABLE public."weekly_resets" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "weekly_resets_select_own" ON public."weekly_resets";
CREATE POLICY "weekly_resets_select_own" ON public."weekly_resets"
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "weekly_resets_insert_own" ON public."weekly_resets";
CREATE POLICY "weekly_resets_insert_own" ON public."weekly_resets"
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "weekly_resets_update_own" ON public."weekly_resets";
CREATE POLICY "weekly_resets_update_own" ON public."weekly_resets"
  FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "weekly_resets_delete_own" ON public."weekly_resets";
CREATE POLICY "weekly_resets_delete_own" ON public."weekly_resets"
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
