CREATE TABLE student_notes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      VARCHAR(100) NOT NULL
               CHECK (char_length(title) >= 2),
  subject    VARCHAR(60) NOT NULL
               CHECK (char_length(subject) >= 1),
  content    TEXT NOT NULL
               CHECK (char_length(content) <= 10000),
  is_pinned  BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX student_notes_student_updated_idx
  ON student_notes (student_id, updated_at DESC, id DESC);