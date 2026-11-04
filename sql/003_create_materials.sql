CREATE TABLE materials (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id   UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  author_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      VARCHAR(100) NOT NULL CHECK (char_length(title) >= 2),
  body       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Daftar materi sebuah kelas, terbaru di atas.
CREATE INDEX materials_class_id_created_at_idx
  ON materials (class_id, created_at DESC);

CREATE TABLE material_attachments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  kind        VARCHAR(4)  NOT NULL CHECK (kind IN ('file', 'link')),
  name        VARCHAR(255) NOT NULL,
  url         TEXT,
  storage_key TEXT UNIQUE,
  mime_type   VARCHAR(127),
  size_bytes  BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Link hanya punya url. File hanya punya storage_key, mime_type, dan ukuran.
  CONSTRAINT material_attachments_kind_fields_check CHECK (
    (kind = 'link'
      AND url IS NOT NULL AND char_length(url) <= 2048
      AND storage_key IS NULL AND mime_type IS NULL AND size_bytes IS NULL)
    OR
    (kind = 'file'
      AND storage_key IS NOT NULL AND mime_type IS NOT NULL
      AND size_bytes IS NOT NULL AND size_bytes > 0
      AND url IS NULL)
  )
);

CREATE INDEX material_attachments_material_id_idx
  ON material_attachments (material_id, created_at);