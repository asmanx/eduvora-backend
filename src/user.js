/** Bentuk user yang dikirim ke klien (tanpa password_hash dan storage key). */
export function toUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    hasAvatar: Boolean(row.avatar_key),
  };
}
