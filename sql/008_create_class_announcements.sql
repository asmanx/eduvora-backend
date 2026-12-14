CREATE TABLE class_announcements (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id   UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  author_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      VARCHAR(100) NOT NULL,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (char_length(title) BETWEEN 2 AND 100),
  CHECK (char_length(body) BETWEEN 1 AND 5000)
);

CREATE INDEX class_announcements_class_created_idx
  ON class_announcements (class_id, created_at DESC, id DESC);
