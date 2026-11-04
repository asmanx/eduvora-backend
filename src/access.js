import { ApiError } from './errors.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (id) => typeof id === 'string' && UUID_RE.test(id);

const classNotFound = () =>
  new ApiError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');
const materialNotFound = () =>
  new ApiError(404, 'MATERIAL_NOT_FOUND', 'Materi tidak ditemukan.');

/** Peran pengguna di sebuah kelas, atau null jika tidak punya akses. */
async function roleInClass(db, row, user) {
  if (row.teacher_id === user.id) return 'pengampu';
  const member = await db.query(
    'SELECT 1 FROM class_members WHERE class_id = $1 AND student_id = $2',
    [row.id, user.id],
  );
  return member.rowCount > 0 ? 'anggota' : null;
}

/**
 * Mengembalikan { class, role }. Kelas tidak ada dan non-anggota sama-sama
 * dijawab 404 agar keberadaan kelas tidak bocor.
 */
export async function findClassAccess(db, classId, user) {
  if (!isUuid(classId)) throw classNotFound();
  const { rows } = await db.query(
    'SELECT id, teacher_id, name FROM classes WHERE id = $1',
    [classId],
  );
  if (rows.length === 0) throw classNotFound();
  const role = await roleInClass(db, rows[0], user);
  if (!role) throw classNotFound();
  return { class: rows[0], role };
}

/** Mengembalikan { material, role }. Tidak berhak dijawab 404. */
export async function findMaterialAccess(db, materialId, user) {
  if (!isUuid(materialId)) throw materialNotFound();
  const { rows } = await db.query(
    `SELECT m.id, m.class_id, m.author_id, m.title, m.body, m.created_at,
            c.teacher_id
     FROM materials m JOIN classes c ON c.id = m.class_id
     WHERE m.id = $1`,
    [materialId],
  );
  if (rows.length === 0) throw materialNotFound();
  const role = await roleInClass(
    db,
    { id: rows[0].class_id, teacher_id: rows[0].teacher_id },
    user,
  );
  if (!role) throw materialNotFound();
  return { material: rows[0], role };
}

/** Hanya guru pengampu yang boleh mengubah materi. */
export function requireTeacherAccess(access) {
  if (access.role !== 'pengampu') {
    throw new ApiError(
      403,
      'FORBIDDEN',
      'Hanya guru pengampu yang dapat melakukan ini.',
    );
  }
  return access;
}