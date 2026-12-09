-- Migration: Grant SELECT on RLS-protected tables to authenticated (and public read tables to anon)
-- RLS policies (fn_is_admin()) enforce row-level access; PostgreSQL still requires table-level GRANT SELECT.

GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON public.platform_settings TO anon, authenticated;
GRANT SELECT ON public.exams TO anon, authenticated;

GRANT SELECT ON public.students TO authenticated;
GRANT SELECT ON public.exam_questions TO authenticated;
GRANT SELECT ON public.exam_students TO authenticated;
GRANT SELECT ON public.exam_attempts TO authenticated;
