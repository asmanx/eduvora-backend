ALTER TABLE users
  ADD COLUMN avatar_key UUID,
  ADD COLUMN avatar_mime VARCHAR(30);
