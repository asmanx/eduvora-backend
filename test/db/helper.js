import { randomBytes } from 'node:crypto';

// Pengaman 1: paksa database tes SEBELUM db.js/config.js dimuat.
// dotenv tidak menimpa variabel yang sudah ada, jadi nilai ini menang atas .env.
process.env.DB_NAME = 'eduvora_test';
process.env.UPLOAD_DIR = 'uploads_test';

const { pool } = await import('../../src/db.js');
export { pool };

const NAMA_DB_TES = 'eduvora_test';
const MIGRASI_WAJIB = [
  '001_create_users.sql',
  '002_create_classes.sql',
  '003_create_materials.sql',
  '004_create_student_notes.sql',
  '005_create_student_flashcards.sql',
  '006_create_student_material_progress.sql',
  '007_add_user_avatar.sql',
  '008_create_class_announcements.sql',
  '009_create_class_schedules.sql',
  '010_create_assessments.sql',
];

/** Pengaman 2 dan 3: dipanggil sebelum tes menulis apa pun. */
export async function assertTestDatabase() {
  const { rows } = await pool.query('SELECT current_database() AS db');
  if (rows[0].db !== NAMA_DB_TES) {
    throw new Error(
      `Tes DB menolak berjalan: database aktif "${rows[0].db}", bukan ${NAMA_DB_TES}.`,
    );
  }
  let applied;
  try {
    applied = (await pool.query('SELECT name FROM schema_migrations')).rows.map(
      (r) => r.name,
    );
  } catch {
    throw new Error(
      'Tabel schema_migrations tidak ada. Jalankan migration pada eduvora_test dulu.',
    );
  }
  for (const nama of MIGRASI_WAJIB) {
    if (!applied.includes(nama)) {
      throw new Error(`Migration ${nama} belum diterapkan pada ${NAMA_DB_TES}.`);
    }
  }
}

const acak = () => randomBytes(6).toString('hex');

export async function createUser(db, role) {
  const { rows } = await db.query(
    `INSERT INTO users (username, display_name, password_hash, role)
     VALUES ($1, $2, 'hash-tes', $3) RETURNING id`,
    [`tes_${acak()}`, `Tes ${role}`, role],
  );
  return { id: rows[0].id };
}

export async function createClass(db, teacherId) {
  const { rows } = await db.query(
    `INSERT INTO classes (teacher_id, name, join_code)
     VALUES ($1, 'Kelas Tes', $2) RETURNING id`,
    [teacherId, randomBytes(4).toString('hex')],
  );
  return rows[0].id;
}

export async function addMember(db, classId, studentId) {
  await db.query(
    'INSERT INTO class_members (class_id, student_id) VALUES ($1, $2)',
    [classId, studentId],
  );
}

export async function createMaterial(db, classId, authorId) {
  const { rows } = await db.query(
    `INSERT INTO materials (class_id, author_id, title)
     VALUES ($1, $2, 'Materi Tes') RETURNING id`,
    [classId, authorId],
  );
  return rows[0].id;
}

/** Hanya menghapus user milik tes ini; cascade membersihkan turunannya. */
export async function deleteUsers(db, ids) {
  if (ids.length === 0) return;
  await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [ids]);
}

/** Jalankan fn di dalam transaksi yang SELALU di-rollback. */
export async function inTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}