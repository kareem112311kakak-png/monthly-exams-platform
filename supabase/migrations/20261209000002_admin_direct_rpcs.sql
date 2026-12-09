-- Migration: Allow authenticated admins to call read RPCs directly via PostgREST
-- Bypasses Edge Function cold starts & redundant auth.getUser() HTTP hops while enforcing fn_is_admin().

CREATE OR REPLACE FUNCTION public.fn_get_exam_counts(p_exam_ids UUID[])
RETURNS TABLE (
  exam_id UUID,
  questions_count BIGINT,
  authorized_count BIGINT,
  submitted_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH auth_check AS (
    SELECT (auth.role() = 'service_role' OR public.fn_is_admin()) AS ok
  ),
  ids AS (
    SELECT unnest(COALESCE(p_exam_ids, ARRAY[]::UUID[])) AS id
    FROM auth_check
    WHERE auth_check.ok
  ),
  q AS (
    SELECT eq.exam_id, count(*)::BIGINT AS cnt
    FROM public.exam_questions eq
    WHERE eq.exam_id = ANY(p_exam_ids)
    GROUP BY eq.exam_id
  ),
  es AS (
    SELECT s.exam_id, count(*)::BIGINT AS cnt
    FROM public.exam_students s
    WHERE s.exam_id = ANY(p_exam_ids)
    GROUP BY s.exam_id
  ),
  ea AS (
    SELECT a.exam_id, count(*)::BIGINT AS cnt
    FROM public.exam_attempts a
    WHERE a.exam_id = ANY(p_exam_ids)
      AND a.status = 'submitted'
    GROUP BY a.exam_id
  )
  SELECT
    ids.id AS exam_id,
    COALESCE(q.cnt, 0) AS questions_count,
    COALESCE(es.cnt, 0) AS authorized_count,
    COALESCE(ea.cnt, 0) AS submitted_count
  FROM ids
  LEFT JOIN q ON q.exam_id = ids.id
  LEFT JOIN es ON es.exam_id = ids.id
  LEFT JOIN ea ON ea.exam_id = ids.id;
$$;

REVOKE ALL ON FUNCTION public.fn_get_exam_counts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_exam_counts(UUID[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_get_exam_details_rows(
  p_exam_id UUID,
  p_search TEXT DEFAULT '',
  p_status_filter TEXT DEFAULT 'all',
  p_limit INTEGER DEFAULT 25,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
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
      st.id AS student_id,
      st.national_id,
      st.full_name,
      (ea.status = 'submitted') AS completed,
      CASE WHEN ea.status = 'submitted' THEN ea.score ELSE NULL END AS score,
      CASE WHEN ea.status = 'submitted' THEN ea.submitted_at ELSE NULL END AS submitted_at,
      es.added_at
    FROM public.exam_students es
    CROSS JOIN auth_check
    INNER JOIN public.students st ON st.id = es.student_id
    LEFT JOIN public.exam_attempts ea
      ON ea.exam_id = es.exam_id
     AND ea.student_id = es.student_id
    WHERE auth_check.ok
      AND es.exam_id = p_exam_id
      AND (
        COALESCE(trim(p_search), '') = ''
        OR st.national_id ILIKE '%' || trim(p_search) || '%'
        OR st.full_name ILIKE '%' || trim(p_search) || '%'
      )
      AND (
        COALESCE(p_status_filter, 'all') = 'all'
        OR (p_status_filter = 'completed' AND ea.status = 'submitted')
        OR (p_status_filter = 'pending' AND (ea.status IS NULL OR ea.status <> 'submitted'))
      )
  )
  SELECT
    f.student_id,
    f.national_id,
    f.full_name,
    f.completed,
    f.score,
    f.submitted_at,
    f.added_at,
    count(*) OVER()::BIGINT AS total_count
  FROM filtered f
  ORDER BY f.added_at DESC
  LIMIT GREATEST(1, LEAST(100, COALESCE(p_limit, 25)))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.fn_get_exam_details_rows(UUID, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_exam_details_rows(UUID, TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.fn_get_exam_stats_admin(p_exam_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.fn_is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  RETURN public.fn_get_exam_stats(p_exam_id);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_get_exam_stats_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_get_exam_stats_admin(UUID) TO authenticated, service_role;
