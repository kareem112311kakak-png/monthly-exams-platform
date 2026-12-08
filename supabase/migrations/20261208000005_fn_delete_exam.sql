-- Migration 005: Transactional exam deletion RPC (deletes attempts before questions/students)
CREATE OR REPLACE FUNCTION public.fn_delete_exam(p_exam_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.exams WHERE id = p_exam_id) THEN
    RAISE EXCEPTION 'EXAM_NOT_FOUND';
  END IF;

  -- Delete answers and attempts first so question/student protection triggers do not block exam deletion
  DELETE FROM public.attempt_answers
  WHERE attempt_id IN (SELECT id FROM public.exam_attempts WHERE exam_id = p_exam_id);

  DELETE FROM public.exam_attempts WHERE exam_id = p_exam_id;
  DELETE FROM public.exam_students WHERE exam_id = p_exam_id;
  DELETE FROM public.exam_questions WHERE exam_id = p_exam_id;
  DELETE FROM public.exams WHERE id = p_exam_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_delete_exam(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_delete_exam(UUID) TO service_role;
