-- Migration 004: Enable hard delete of exams (with cascade) and remove archive restrictions

-- 1. Remove the trigger blocking exam deletion when attempts exist
DROP TRIGGER IF EXISTS protect_exam_delete ON public.exams;
DROP FUNCTION IF EXISTS public.trg_protect_exam_delete_with_attempts();

-- 2. Allow cascading deletes from exams -> exam_attempts and exam_questions -> attempt_answers
ALTER TABLE public.exam_attempts
  DROP CONSTRAINT IF EXISTS exam_attempts_exam_id_fkey,
  ADD CONSTRAINT exam_attempts_exam_id_fkey
    FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON DELETE CASCADE;

ALTER TABLE public.attempt_answers
  DROP CONSTRAINT IF EXISTS attempt_answers_question_id_fkey,
  ADD CONSTRAINT attempt_answers_question_id_fkey
    FOREIGN KEY (question_id) REFERENCES public.exam_questions(id) ON DELETE CASCADE;

-- 3. Update dashboard stats function without archive filtering
CREATE OR REPLACE FUNCTION public.fn_get_dashboard_stats()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total_exams', (SELECT COUNT(*) FROM public.exams),
    'open_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'published'),
    'closed_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'closed'),
    'draft_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'draft'),
    'total_students', (SELECT COUNT(*) FROM public.students),
    'total_authorized', (SELECT COUNT(*) FROM public.exam_students),
    'completed_attempts', (
      SELECT COUNT(*) FROM public.exam_attempts WHERE status = 'submitted'
    ),
    'pending_attempts', (
      SELECT COUNT(*)
      FROM public.exam_students es
      LEFT JOIN public.exam_attempts ea
        ON ea.exam_id = es.exam_id AND ea.student_id = es.student_id AND ea.status = 'submitted'
      WHERE ea.id IS NULL
    )
  );
$$;
