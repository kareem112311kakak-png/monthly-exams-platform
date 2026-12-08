-- Migration 006: Allow editing exam_questions even when attempts exist (applies only to new attempts; past scores remain untouched)
DROP TRIGGER IF EXISTS protect_questions_on_update_delete ON public.exam_questions;
DROP FUNCTION IF EXISTS public.trg_protect_questions_with_attempts();
