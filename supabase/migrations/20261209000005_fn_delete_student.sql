-- Migration: Admin RPC to permanently delete a student and all associated exam records

CREATE OR REPLACE FUNCTION public.fn_delete_student(p_student_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id) THEN
    RAISE EXCEPTION 'STUDENT_NOT_FOUND';
  END IF;

  DELETE FROM public.attempt_answers
  WHERE attempt_id IN (SELECT id FROM public.exam_attempts WHERE student_id = p_student_id);

  DELETE FROM public.exam_attempts WHERE student_id = p_student_id;
  DELETE FROM public.exam_students WHERE student_id = p_student_id;
  DELETE FROM public.students WHERE id = p_student_id;

  RETURN jsonb_build_object('deleted', true);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_delete_student(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_delete_student(UUID) TO authenticated, service_role;
