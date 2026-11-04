/** Bentuk kelas yang dikirim ke klien. Kode gabung hanya untuk pengampu. */
export function toClass(row, { includeCode = false } = {}) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    teacherName: row.teacher_name,
    memberCount: row.member_count,
    createdAt: row.created_at,
    ...(includeCode ? { joinCode: row.join_code } : {}),
  };
}

export function toStudent(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    joinedAt: row.joined_at,
  };
}