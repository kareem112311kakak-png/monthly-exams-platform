-- Migration 001: Initial Schema for Saudi Institute Monthly Exams Platform
-- Non-destructive, idempotent where possible, production-ready constraints and indexes.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Platform Settings (single-row config)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  institute_name TEXT NOT NULL DEFAULT 'المعهد السعودي المتخصص العالي للتدريب',
  platform_title TEXT NOT NULL DEFAULT 'منصة الاختبارات الشهرية',
  national_id_length INTEGER NOT NULL DEFAULT 10 CHECK (national_id_length BETWEEN 5 AND 20),
  national_id_digits_only BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.platform_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 2. Admin Users (single-admin / explicit allowlist)
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role = 'admin'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Exams
CREATE TABLE IF NOT EXISTS public.exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 2),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ NULL,
  closed_at TIMESTAMPTZ NULL,
  archived_at TIMESTAMPTZ NULL,
  created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL
);

-- 4. Students
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  national_id TEXT UNIQUE NOT NULL CHECK (char_length(trim(national_id)) BETWEEN 5 AND 20),
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Exam Questions (exact 10 questions per exam enforced before publish)
CREATE TABLE IF NOT EXISTS public.exam_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL CHECK (char_length(trim(question_text)) >= 1),
  option_a TEXT NOT NULL CHECK (char_length(trim(option_a)) >= 1),
  option_b TEXT NOT NULL CHECK (char_length(trim(option_b)) >= 1),
  option_c TEXT NULL,
  option_d TEXT NULL,
  question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'true_false')),
  correct_answer TEXT NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
  sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 1 AND 10),
  CONSTRAINT uq_exam_question_order UNIQUE (exam_id, sort_order),
  CONSTRAINT chk_question_type_options CHECK (
    (
      question_type = 'true_false'
      AND option_c IS NULL
      AND option_d IS NULL
      AND correct_answer IN ('A', 'B')
    )
    OR
    (
      question_type = 'mcq'
      AND option_c IS NOT NULL AND char_length(trim(option_c)) >= 1
      AND option_d IS NOT NULL AND char_length(trim(option_d)) >= 1
      AND correct_answer IN ('A', 'B', 'C', 'D')
    )
  )
);

-- 6. Exam Students (authorized roster per exam)
CREATE TABLE IF NOT EXISTS public.exam_students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_exam_student UNIQUE (exam_id, student_id)
);

-- 7. Exam Attempts (one attempt per student per exam)
CREATE TABLE IF NOT EXISTS public.exam_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id UUID NOT NULL REFERENCES public.exams(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  score INTEGER NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 10),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('in_progress', 'submitted')),
  idempotency_key TEXT NULL,
  submitted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_exam_attempt_student UNIQUE (exam_id, student_id),
  CONSTRAINT uq_exam_attempt_idempotency UNIQUE (exam_id, student_id, idempotency_key)
);

-- 8. Attempt Answers
CREATE TABLE IF NOT EXISTS public.attempt_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES public.exam_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.exam_questions(id) ON DELETE RESTRICT,
  selected_answer TEXT NOT NULL CHECK (selected_answer IN ('A', 'B', 'C', 'D')),
  CONSTRAINT uq_attempt_question UNIQUE (attempt_id, question_id)
);

-- Required Performance Indexes
CREATE INDEX IF NOT EXISTS idx_students_national_id ON public.students(national_id);
CREATE INDEX IF NOT EXISTS idx_exams_status ON public.exams(status);
CREATE INDEX IF NOT EXISTS idx_exam_questions_exam_id ON public.exam_questions(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_students_exam_id ON public.exam_students(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_students_student_id ON public.exam_students(student_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_id ON public.exam_attempts(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_id ON public.exam_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt_id ON public.attempt_answers(attempt_id);
