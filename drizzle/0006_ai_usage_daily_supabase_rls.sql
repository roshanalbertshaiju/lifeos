-- Supabase RLS for ai_usage_daily
ALTER TABLE public."ai_usage_daily" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_usage_daily_select_own" ON public."ai_usage_daily";
CREATE POLICY "ai_usage_daily_select_own" ON public."ai_usage_daily"
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_usage_daily_insert_own" ON public."ai_usage_daily";
CREATE POLICY "ai_usage_daily_insert_own" ON public."ai_usage_daily"
  FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_usage_daily_update_own" ON public."ai_usage_daily";
CREATE POLICY "ai_usage_daily_update_own" ON public."ai_usage_daily"
  FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_usage_daily_delete_own" ON public."ai_usage_daily";
CREATE POLICY "ai_usage_daily_delete_own" ON public."ai_usage_daily"
  FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
