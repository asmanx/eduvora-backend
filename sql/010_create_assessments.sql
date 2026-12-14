CREATE TABLE assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  type VARCHAR(20) NOT NULL,
  title VARCHAR(150) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instruction TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  attempt_limit INTEGER NOT NULL DEFAULT 1,
  assignment_points INTEGER NOT NULL DEFAULT 100,
  due_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT assessments_type_check
    CHECK (type IN ('quiz', 'assignment')),
  CONSTRAINT assessments_status_check
    CHECK (status IN ('published', 'draft', 'closed')),
  CONSTRAINT assessments_title_check
    CHECK (char_length(btrim(title)) BETWEEN 1 AND 150),
  CONSTRAINT assessments_duration_check
    CHECK (duration_minutes BETWEEN 0 AND 1440),
  CONSTRAINT assessments_attempt_limit_check
    CHECK (attempt_limit BETWEEN 1 AND 100),
  CONSTRAINT assessments_assignment_points_check
    CHECK (assignment_points BETWEEN 1 AND 100000)
);

CREATE INDEX assessments_class_created_idx
  ON assessments (class_id, created_at DESC);

CREATE INDEX assessments_class_status_idx
  ON assessments (class_id, status);

CREATE TABLE assessment_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL
    REFERENCES assessments(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  type VARCHAR(20) NOT NULL,
  points INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT assessment_questions_type_check
    CHECK (type IN ('multiple_choice', 'essay')),
  CONSTRAINT assessment_questions_points_check
    CHECK (points BETWEEN 1 AND 100000),
  CONSTRAINT assessment_questions_position_check
    CHECK (position > 0),
  CONSTRAINT assessment_questions_prompt_check
    CHECK (char_length(btrim(prompt)) > 0),
  CONSTRAINT assessment_questions_id_assessment_unique
    UNIQUE (id, assessment_id)
);

CREATE INDEX assessment_questions_assessment_position_idx
  ON assessment_questions (assessment_id, position);

CREATE TABLE assessment_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL
    REFERENCES assessment_questions(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL,

  CONSTRAINT assessment_options_position_check
    CHECK (position > 0),
  CONSTRAINT assessment_options_text_check
    CHECK (char_length(btrim(text)) > 0),
  CONSTRAINT assessment_options_id_question_unique
    UNIQUE (id, question_id),
  CONSTRAINT assessment_options_question_position_unique
    UNIQUE (question_id, position)
);

CREATE TABLE assessment_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL
    REFERENCES assessments(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime_type VARCHAR(150) NOT NULL,
  size_bytes BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT assessment_attachments_size_check
    CHECK (size_bytes > 0)
);

CREATE INDEX assessment_attachments_assessment_idx
  ON assessment_attachments (assessment_id, created_at);

CREATE TABLE assessment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL
    REFERENCES assessments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL
    REFERENCES users(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  response_text TEXT NOT NULL DEFAULT '',
  auto_earned_points INTEGER NOT NULL DEFAULT 0,
  auto_maximum_points INTEGER NOT NULL DEFAULT 0,
  assignment_score INTEGER,
  assignment_feedback TEXT NOT NULL DEFAULT '',
  assignment_graded_at TIMESTAMPTZ,

  CONSTRAINT assessment_submissions_attempt_check
    CHECK (attempt_number > 0),
  CONSTRAINT assessment_submissions_auto_score_check
    CHECK (
      auto_earned_points >= 0
      AND auto_maximum_points >= auto_earned_points
    ),
  CONSTRAINT assessment_submissions_assignment_score_check
    CHECK (assignment_score IS NULL OR assignment_score >= 0),
  CONSTRAINT assessment_submissions_attempt_unique
    UNIQUE (assessment_id, student_id, attempt_number),
  CONSTRAINT assessment_submissions_id_assessment_unique
    UNIQUE (id, assessment_id)
);

CREATE INDEX assessment_submissions_assessment_submitted_idx
  ON assessment_submissions (assessment_id, submitted_at DESC);

CREATE INDEX assessment_submissions_student_idx
  ON assessment_submissions (student_id, submitted_at DESC);

CREATE TABLE assessment_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL,
  assessment_id UUID NOT NULL,
  question_id UUID NOT NULL,
  selected_option_id UUID,
  essay_answer TEXT,
  earned_points INTEGER,
  feedback TEXT NOT NULL DEFAULT '',
  graded_at TIMESTAMPTZ,

  CONSTRAINT assessment_answers_submission_fk
    FOREIGN KEY (submission_id, assessment_id)
    REFERENCES assessment_submissions(id, assessment_id)
    ON DELETE CASCADE,
  CONSTRAINT assessment_answers_question_fk
    FOREIGN KEY (question_id, assessment_id)
    REFERENCES assessment_questions(id, assessment_id)
    ON DELETE CASCADE,
  CONSTRAINT assessment_answers_submission_question_unique
    UNIQUE (submission_id, question_id),
  CONSTRAINT assessment_answers_earned_points_check
    CHECK (earned_points IS NULL OR earned_points >= 0),
  CONSTRAINT assessment_answers_selected_option_fk
    FOREIGN KEY (selected_option_id, question_id)
    REFERENCES assessment_options(id, question_id)
);

CREATE TABLE assessment_submission_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL
    REFERENCES assessment_submissions(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime_type VARCHAR(150) NOT NULL,
  size_bytes BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT assessment_submission_attachments_size_check
    CHECK (size_bytes > 0)
);

CREATE INDEX assessment_submission_attachments_submission_idx
  ON assessment_submission_attachments (submission_id, created_at);