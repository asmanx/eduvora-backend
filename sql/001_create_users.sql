CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(30) NOT NULL,
  display_name  VARCHAR(50) NOT NULL,
  password_hash TEXT        NOT NULL,
  role          VARCHAR(10) NOT NULL CHECK (role IN ('siswa', 'guru')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Username unik tanpa membedakan huruf besar/kecil ("Asman" = "asman").
CREATE UNIQUE INDEX users_username_lower_key ON users (lower(username));