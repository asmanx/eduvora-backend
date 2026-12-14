CREATE TABLE student_flashcards (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question   VARCHAR(500) NOT NULL
               CHECK (char_length(question) BETWEEN 2 AND 500),
  answer     TEXT NOT NULL
               CHECK (char_length(answer) BETWEEN 1 AND 10000),
  subject    VARCHAR(60) NOT NULL
               CHECK (char_length(subject) BETWEEN 1 AND 60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX student_flashcards_student_updated_idx
  ON student_flashcards (student_id, updated_at DESC, id DESC);