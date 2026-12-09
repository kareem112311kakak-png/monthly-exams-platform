-- Migration: Combined all-exams results RPCs + reset student exam attempt RPC

CREATE OR REPLACE FUNCTION public.fn_get_all_results_stats(p_exam_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  WITH roster AS (
    SELECT
      es.exam_id,
      es.student_id,
      ea.id AS attempt_id,
      ea.score
    FROM public.exam_students es
    LEFT JOIN public.exam_attempts ea
      ON ea.exam_id = es.exam_id
     AND ea.student_id = es.student_id
     AND ea.status = 'submitted'
    WHERE (p_exam_id IS NULL OR es.exam_id = p_exam_id)
  )
  SELECT jsonb_build_object(
    'authorized_count', COUNT(*),
    'completed_count', COUNT(*) FILTER (WHERE attempt_id IS NOT NULL),
    'pending_count', COUNT(*) FILTER (WHERE attempt_id IS NULL),
    'participation_rate', CASE
      WHEN COUNT(*) = 0 THEN 0
      ELSE ROUND((COUNT(*) FILTER (WHERE attempt_id IS NOT NULL)::NUMERIC / COUNT(*)::NUMERIC) * 100, 1)
    END,
    'average_score', COALESCE(ROUND(AVG(score) FILTER (WHERE attempt_id IS NOT NULL), 2), 0),
    'highest_score', COALESCE(MAX(score) FILTER (WHERE attempt_id IS NOT NULL), 0),
    'lowest_score', COALESCE(MIN(score) FILTER (WHERE attempt_id IS NOT NULL), 0)
  )
  INTO v_result
  FROM roster;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_all_results_stats(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_all_results_stats(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_get_all_results_rows(
  p_exam_id UUID DEFAULT NULL,
  p_search TEXT DEFAULT '',
  p_status_filter TEXT DEFAULT 'all',
  p_limit INTEGER DEFAULT 25,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  exam_id UUID,
  exam_title TEXT,
  student_id UUID,
  national_id TEXT,
  full_name TEXT,
  completed BOOLEAN,
  score INTEGER,
  submitted_at TIMESTAMPTZ,
  added_at TIMESTAMPTZ,
  total_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH auth_check AS (
    SELECT (auth.role() = 'service_role' OR public.fn_is_admin()) AS ok
  ),
  filtered AS (
    SELECT
      ex.id AS exam_id,
      ex.title AS exam_title,
      st.id AS student_id,
      st.national_id,
      st.full_name,
      (ea.status = 'submitted') AS completed,
      CASE WHEN ea.status = 'submitted' THEN ea.score ELSE NULL END AS score,
      CASE WHEN ea.status = 'submitted' THEN ea.submitted_at ELSE NULL END AS submitted_at,
      es.added_at
    FROM public.exam_students es
    CROSS JOIN auth_check
    INNER JOIN public.exams ex ON ex.id = es.exam_id
    INNER JOIN public.students st ON st.id = es.student_id
    LEFT JOIN public.exam_attempts ea
      ON ea.exam_id = es.exam_id
     AND ea.student_id = es.student_id
    WHERE auth_check.ok
      AND (p_exam_id IS NULL OR es.exam_id = p_exam_id)
      AND (
        COALESCE(trim(p_search), '') = ''
        OR st.national_id ILIKE '%' || trim(p_search) || '%'
        OR st.full_name ILIKE '%' || trim(p_search) || '%'
        OR ex.title ILIKE '%' || trim(p_search) || '%'
      )
      AND (
        COALESCE(p_status_filter, 'all') = 'all'
        OR (p_status_filter = 'completed' AND ea.status = 'submitted')
        OR (p_status_filter = 'pending' AND (ea.status IS NULL OR ea.status <> 'submitted'))
      )
  )
  SELECT
    f.exam_id,
    f.exam_title,
    f.student_id,
    f.national_id,
    f.full_name,
    f.completed,
    f.score,
    f.submitted_at,
    f.added_at,
    count(*) OVER()::BIGINT AS total_count
  FROM filtered f
  ORDER BY COALESCE(f.submitted_at, f.added_at) DESC
  LIMIT GREATEST(1, LEAST(1000, COALESCE(p_limit, 25)))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.fn_get_all_results_rows(UUID, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_all_results_rows(UUID, TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_reset_student_attempt(
  p_exam_id UUID,
  p_student_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  DELETE FROM public.exam_attempts
  WHERE exam_id = p_exam_id
    AND student_id = p_student_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN jsonb_build_object('deleted', v_deleted);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_reset_student_attempt(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_reset_student_attempt(UUID, UUID) TO authenticated, service_role;
