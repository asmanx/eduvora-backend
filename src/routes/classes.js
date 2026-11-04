import { randomInt } from 'node:crypto';

import { Router } from 'express';

import { toClass, toStudent } from '../class.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validateCreateClass, validateJoinCode } from '../validation.js';

export const classesRouter = Router();
classesRouter.use(authenticate);

// Tanpa I, O, 0, 1 agar tidak tertukar saat diketik.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CLASS_COLUMNS = `
  c.id, c.teacher_id, c.name, c.description, c.join_code, c.created_at,
  u.display_name AS teacher_name,
  (SELECT count(*) FROM class_members m WHERE m.class_id = c.id)::int
    AS member_count`;

const notFound = () =>
  new ApiError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');

function generateJoinCode() {
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

// Guru: kelas yang diampu. Siswa: kelas yang diikuti.
classesRouter.get('/', async (req, res) => {
  const isTeacher = req.user.role === 'guru';
  const { rows } = await pool.query(
    `SELECT ${CLASS_COLUMNS}
     FROM classes c
     JOIN users u ON u.id = c.teacher_id
     ${isTeacher ? '' : 'JOIN class_members mm ON mm.class_id = c.id AND mm.student_id = $1'}
     ${isTeacher ? 'WHERE c.teacher_id = $1' : ''}
     ORDER BY c.created_at DESC`,
    [req.user.id],
  );
  res.json({
    classes: rows.map((row) => toClass(row, { includeCode: isTeacher })),
  });
});

classesRouter.post('/', requireRole('guru'), async (req, res) => {
  const data = validateCreateClass(req.body);

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const { rows } = await pool.query(
        `INSERT INTO classes (teacher_id, name, description, join_code)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, description, join_code, created_at`,
        [req.user.id, data.name, data.description, generateJoinCode()],
      );
      const row = {
        ...rows[0],
        teacher_name: req.user.displayName,
        member_count: 0,
      };
      return res.status(201).json({ class: toClass(row, { includeCode: true }) });
    } catch (err) {
      // Kode gabung bentrok: coba kode lain.
      if (err.code === '23505' && err.constraint === 'classes_join_code_key') {
        continue;
      }
      throw err;
    }
  }
  throw new ApiError(
    500,
    'SERVER_ERROR',
    'Gagal membuat kode kelas. Coba lagi.',
  );
});

classesRouter.post('/join', requireRole('siswa'), async (req, res) => {
  const { joinCode } = validateJoinCode(req.body);

  const found = await pool.query(
    `SELECT ${CLASS_COLUMNS}
     FROM classes c JOIN users u ON u.id = c.teacher_id
     WHERE c.join_code = $1`,
    [joinCode],
  );
  if (found.rows.length === 0) {
    throw new ApiError(404, 'CLASS_NOT_FOUND', 'Kode kelas tidak ditemukan.');
  }
  const row = found.rows[0];

  const inserted = await pool.query(
    `INSERT INTO class_members (class_id, student_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [row.id, req.user.id],
  );
  if (inserted.rowCount === 0) {
    throw new ApiError(
      409,
      'ALREADY_JOINED',
      'Kamu sudah tergabung di kelas ini.',
    );
  }

  res
    .status(201)
    .json({ class: toClass({ ...row, member_count: row.member_count + 1 }) });
});

classesRouter.get('/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw notFound();

  const found = await pool.query(
    `SELECT ${CLASS_COLUMNS}
     FROM classes c JOIN users u ON u.id = c.teacher_id
     WHERE c.id = $1`,
    [req.params.id],
  );
  if (found.rows.length === 0) throw notFound();
  const row = found.rows[0];

  if (row.teacher_id === req.user.id) {
    const students = await pool.query(
      `SELECT u.id, u.username, u.display_name, m.joined_at
       FROM class_members m JOIN users u ON u.id = m.student_id
       WHERE m.class_id = $1
       ORDER BY m.joined_at`,
      [row.id],
    );
    return res.json({
      class: toClass(row, { includeCode: true }),
      students: students.rows.map(toStudent),
    });
  }

  const member = await pool.query(
    'SELECT 1 FROM class_members WHERE class_id = $1 AND student_id = $2',
    [row.id, req.user.id],
  );
  if (member.rowCount === 0) throw notFound();

  res.json({ class: toClass(row) });
});