-- Migration 002: Row-Level Security, Integrity Triggers, and Server-Side Functions

-- ============================================================
-- 1. Enable RLS on ALL tables
-- ============================================================
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attempt_answers ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 2. Admin verification helper
-- ============================================================
CREATE OR REPLACE FUNCTION public.fn_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.user_id = auth.uid()
      AND au.role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.fn_is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_is_admin() TO authenticated, service_role;

-- ============================================================
-- 3. RLS Policies (Default Deny for anon/students on sensitive tables)
-- ============================================================

-- platform_settings: public can read non-sensitive institute metadata; only admin can update
DROP POLICY IF EXISTS "platform_settings_public_read" ON public.platform_settings;
CREATE POLICY "platform_settings_public_read"
  ON public.platform_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "platform_settings_admin_write" ON public.platform_settings;
CREATE POLICY "platform_settings_admin_write"
  ON public.platform_settings
  FOR ALL
  TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- admin_users: only admin can read own row
DROP POLICY IF EXISTS "admin_users_self_read" ON public.admin_users;
CREATE POLICY "admin_users_self_read"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND public.fn_is_admin());

-- exams: public/student can see only published exam id/title/status (Edge Function handles access); admin full access
DROP POLICY IF EXISTS "exams_public_published_read" ON public.exams;
CREATE POLICY "exams_public_published_read"
  ON public.exams
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS "exams_admin_all" ON public.exams;
CREATE POLICY "exams_admin_all"
  ON public.exams
  FOR ALL
  TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- students: ONLY admin (students NEVER get direct SELECT)
DROP POLICY IF EXISTS "students_admin_all" ON public.students;
CREATE POLICY "students_admin_all"
  ON public.students
  FOR ALL
  TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- exam_questions: ONLY admin (contains correct_answer — NEVER exposed to anon/student)
DROP POLICY IF EXISTS "exam_questions_admin_all" ON public.exam_questions;
CREATE POLICY "exam_questions_admin_all"
  ON public.exam_questions
  FOR ALL
  TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- exam_students: ONLY admin
DROP POLICY IF EXISTS "exam_students_admin_all" ON public.exam_students;
CREATE POLICY "exam_students_admin_all"
  ON public.exam_students
  FOR ALL
  TO authenticated
  USING (public.fn_is_admin())
  WITH CHECK (public.fn_is_admin());

-- exam_attempts: ONLY admin (students submit via Edge Function with service_role)
DROP POLICY IF EXISTS "exam_attempts_admin_select" ON public.exam_attempts;
CREATE POLICY "exam_attempts_admin_select"
  ON public.exam_attempts
  FOR SELECT
  TO authenticated
  USING (public.fn_is_admin());

-- attempt_answers: ONLY admin
DROP POLICY IF EXISTS "attempt_answers_admin_select" ON public.attempt_answers;
CREATE POLICY "attempt_answers_admin_select"
  ON public.attempt_answers
  FOR SELECT
  TO authenticated
  USING (public.fn_is_admin());

-- ============================================================
-- 4. Integrity Triggers (Protect results & questions)
-- ============================================================

-- Prevent modifying/deleting exam_questions once any attempt exists
CREATE OR REPLACE FUNCTION public.trg_protect_questions_with_attempts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam_id UUID;
BEGIN
  v_exam_id := COALESCE(NEW.exam_id, OLD.exam_id);
  IF EXISTS (SELECT 1 FROM public.exam_attempts WHERE exam_id = v_exam_id) THEN
    RAISE EXCEPTION 'CANNOT_MODIFY_QUESTIONS_WITH_ATTEMPTS: لا يمكن تعديل الأسئلة بعد بدء وجود محاولات مسجلة';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS protect_questions_on_update_delete ON public.exam_questions;
CREATE TRIGGER protect_questions_on_update_delete
  BEFORE INSERT OR UPDATE OR DELETE ON public.exam_questions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_questions_with_attempts();

-- Prevent removing student from exam_students if they have a submitted attempt
CREATE OR REPLACE FUNCTION public.trg_protect_completed_exam_student()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.exam_attempts
    WHERE exam_id = OLD.exam_id
      AND student_id = OLD.student_id
      AND status = 'submitted'
  ) THEN
    RAISE EXCEPTION 'CANNOT_REMOVE_COMPLETED_STUDENT: لا يمكن إزالة طالب بعد إتمامه الاختبار';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS protect_completed_student_delete ON public.exam_students;
CREATE TRIGGER protect_completed_student_delete
  BEFORE DELETE ON public.exam_students
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_completed_exam_student();

-- Prevent deleting an exam if it has attempts (must archive instead)
CREATE OR REPLACE FUNCTION public.trg_protect_exam_delete_with_attempts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.exam_attempts WHERE exam_id = OLD.id) THEN
    RAISE EXCEPTION 'CANNOT_DELETE_EXAM_WITH_ATTEMPTS: لا يمكن حذف اختبار يحتوي على نتائج؛ استخدم الأرشفة';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS protect_exam_delete ON public.exams;
CREATE TRIGGER protect_exam_delete
  BEFORE DELETE ON public.exams
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_exam_delete_with_attempts();

-- ============================================================
-- 5. Transactional Server-Side RPCs (Service Role Only)
-- ============================================================

-- Publish exam: enforces exactly 10 questions
CREATE OR REPLACE FUNCTION public.fn_publish_exam(p_exam_id UUID)
RETURNS public.exams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_question_count INTEGER;
  v_exam public.exams;
BEGIN
  SELECT * INTO v_exam FROM public.exams WHERE id = p_exam_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXAM_NOT_FOUND';
  END IF;

  IF v_exam.status = 'archived' THEN
    RAISE EXCEPTION 'EXAM_ARCHIVED';
  END IF;

  SELECT COUNT(*) INTO v_question_count
  FROM public.exam_questions
  WHERE exam_id = p_exam_id;

  IF v_question_count <> 10 THEN
    RAISE EXCEPTION 'INVALID_QUESTION_COUNT: يجب أن يحتوي الاختبار على 10 أسئلة بالضبط قبل النشر (الحالي: %)', v_question_count;
  END IF;

  UPDATE public.exams
  SET status = 'published',
      published_at = COALESCE(published_at, now()),
      closed_at = NULL
  WHERE id = p_exam_id
  RETURNING * INTO v_exam;

  RETURN v_exam;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_publish_exam(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_publish_exam(UUID) TO service_role;

-- Submit exam attempt in a single atomic transaction with server-side grading & idempotency
CREATE OR REPLACE FUNCTION public.fn_submit_exam_attempt(
  p_exam_id UUID,
  p_student_id UUID,
  p_answers JSONB,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam public.exams;
  v_existing public.exam_attempts;
  v_attempt_id UUID;
  v_submitted_at TIMESTAMPTZ := now();
  v_score INTEGER := 0;
  v_answer_count INTEGER;
  v_valid_count INTEGER;
BEGIN
  -- 1. Check exam exists and is published/open
  SELECT * INTO v_exam FROM public.exams WHERE id = p_exam_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXAM_NOT_FOUND';
  END IF;

  IF v_exam.status <> 'published' THEN
    RAISE EXCEPTION 'EXAM_NOT_OPEN';
  END IF;

  -- 2. Check student authorization
  IF NOT EXISTS (
    SELECT 1 FROM public.exam_students
    WHERE exam_id = p_exam_id AND student_id = p_student_id
  ) THEN
    RAISE EXCEPTION 'STUDENT_NOT_AUTHORIZED';
  END IF;

  -- 3. Lock/check existing attempt (handles concurrent duplicate submissions + idempotency)
  SELECT * INTO v_existing
  FROM public.exam_attempts
  WHERE exam_id = p_exam_id AND student_id = p_student_id
  FOR UPDATE;

  IF FOUND AND v_existing.status = 'submitted' THEN
    IF p_idempotency_key IS NOT NULL AND v_existing.idempotency_key = p_idempotency_key THEN
      RETURN jsonb_build_object(
        'status', 'submitted',
        'idempotent', true,
        'attempt_id', v_existing.id,
        'submitted_at', v_existing.submitted_at
      );
    END IF;
    RAISE EXCEPTION 'ALREADY_SUBMITTED';
  END IF;

  -- 4. Validate answers array has exactly 10 distinct valid questions for this exam
  IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'array' OR jsonb_array_length(p_answers) <> 10 THEN
    RAISE EXCEPTION 'INVALID_ANSWERS_COUNT';
  END IF;

  WITH parsed AS (
    SELECT DISTINCT
      (elem->>'question_id')::UUID AS question_id,
      upper(trim(elem->>'selected_answer')) AS selected_answer
    FROM jsonb_array_elements(p_answers) AS elem
  ),
  matched AS (
    SELECT
      p.question_id,
      p.selected_answer,
      q.correct_answer,
      q.question_type
    FROM parsed p
    JOIN public.exam_questions q
      ON q.id = p.question_id
     AND q.exam_id = p_exam_id
    WHERE (
      (q.question_type = 'true_false' AND p.selected_answer IN ('A', 'B'))
      OR
      (q.question_type = 'mcq' AND p.selected_answer IN ('A', 'B', 'C', 'D'))
    )
  )
  SELECT
    (SELECT COUNT(*) FROM parsed),
    COUNT(*),
    COALESCE(SUM(CASE WHEN selected_answer = correct_answer THEN 1 ELSE 0 END), 0)
  INTO v_answer_count, v_valid_count, v_score
  FROM matched;

  IF v_answer_count <> 10 OR v_valid_count <> 10 THEN
    RAISE EXCEPTION 'INVALID_ANSWERS_PAYLOAD';
  END IF;

  -- 5. Insert attempt
  INSERT INTO public.exam_attempts (
    exam_id,
    student_id,
    score,
    status,
    idempotency_key,
    submitted_at
  )
  VALUES (
    p_exam_id,
    p_student_id,
    v_score,
    'submitted',
    p_idempotency_key,
    v_submitted_at
  )
  RETURNING id INTO v_attempt_id;

  -- 6. Insert all 10 answers
  INSERT INTO public.attempt_answers (attempt_id, question_id, selected_answer)
  SELECT
    v_attempt_id,
    (elem->>'question_id')::UUID,
    upper(trim(elem->>'selected_answer'))
  FROM jsonb_array_elements(p_answers) AS elem;

  -- 7. Return confirmation WITHOUT score or correct answers
  RETURN jsonb_build_object(
    'status', 'submitted',
    'idempotent', false,
    'attempt_id', v_attempt_id,
    'submitted_at', v_submitted_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_submit_exam_attempt(UUID, UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_submit_exam_attempt(UUID, UUID, JSONB, TEXT) TO service_role;

-- Dashboard aggregate statistics (real DB counts)
CREATE OR REPLACE FUNCTION public.fn_get_dashboard_stats()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total_exams', (SELECT COUNT(*) FROM public.exams WHERE status <> 'archived'),
    'open_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'published'),
    'closed_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'closed'),
    'draft_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'draft'),
    'archived_exams', (SELECT COUNT(*) FROM public.exams WHERE status = 'archived'),
    'total_students', (SELECT COUNT(*) FROM public.students),
    'total_authorized', (
      SELECT COUNT(*)
      FROM public.exam_students es
      JOIN public.exams e ON e.id = es.exam_id
      WHERE e.status <> 'archived'
    ),
    'completed_attempts', (
      SELECT COUNT(*)
      FROM public.exam_attempts ea
      JOIN public.exams e ON e.id = ea.exam_id
      WHERE ea.status = 'submitted' AND e.status <> 'archived'
    ),
    'pending_attempts', (
      SELECT COUNT(*)
      FROM public.exam_students es
      JOIN public.exams e ON e.id = es.exam_id
      LEFT JOIN public.exam_attempts ea
        ON ea.exam_id = es.exam_id AND ea.student_id = es.student_id AND ea.status = 'submitted'
      WHERE e.status <> 'archived' AND ea.id IS NULL
    )
  );
$$;

REVOKE ALL ON FUNCTION public.fn_get_dashboard_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_dashboard_stats() TO service_role;

-- Exam-specific statistics (real DB counts)
CREATE OR REPLACE FUNCTION public.fn_get_exam_stats(p_exam_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH roster AS (
    SELECT
      es.student_id,
      ea.id AS attempt_id,
      ea.score,
      ea.status AS attempt_status
    FROM public.exam_students es
    LEFT JOIN public.exam_attempts ea
      ON ea.exam_id = es.exam_id AND ea.student_id = es.student_id AND ea.status = 'submitted'
    WHERE es.exam_id = p_exam_id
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
  FROM roster;
$$;

REVOKE ALL ON FUNCTION public.fn_get_exam_stats(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_exam_stats(UUID) TO service_role;
