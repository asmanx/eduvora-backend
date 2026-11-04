/** Bentuk user yang dikirim ke klien (tanpa password_hash). */
export function toUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
  };
}