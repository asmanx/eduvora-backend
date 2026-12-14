import { randomInt } from 'node:crypto';

import { Router } from 'express';

import { toClass, toStudent } from '../class.js';
import { pool } from '../db.js';
import {
  findClassAccess,
  isUuid,
  requireTeacherAccess,
} from '../access.js';
import { ApiError } from '../errors.js';
import { validateCreateAnnouncement } from '../announcementValidation.js';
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

// Ringkasan progres seluruh siswa pada kelas yang diampu guru.
classesRouter.get('/:id/progress', requireRole('guru'), async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw notFound();

  const classResult = await pool.query(
    `SELECT id
     FROM classes
     WHERE id = $1 AND teacher_id = $2`,
    [req.params.id, req.user.id],
  );

  if (classResult.rowCount === 0) throw notFound();

  const classId = classResult.rows[0].id;

  const { rows } = await pool.query(
    `SELECT
       u.id AS student_id,
       u.username,
       u.display_name,
       COUNT(m.id)::int AS total_materials,
       COUNT(m.id) FILTER (
         WHERE m.id IS NOT NULL AND p.id IS NULL
       )::int AS not_started,
       COUNT(p.id) FILTER (
         WHERE p.status = 'in_progress'
       )::int AS in_progress,
       COUNT(p.id) FILTER (
         WHERE p.status = 'completed'
       )::int AS completed
     FROM class_members cm
     JOIN users u ON u.id = cm.student_id
     LEFT JOIN materials m ON m.class_id = cm.class_id
     LEFT JOIN student_material_progress p
       ON p.student_id = cm.student_id
      AND p.material_id = m.id
     WHERE cm.class_id = $1
     GROUP BY u.id, u.username, u.display_name, cm.joined_at
     ORDER BY cm.joined_at ASC, lower(u.display_name), u.id`,
    [classId],
  );

  const students = rows.map((row) => {
    const total = row.total_materials;

    return {
      studentId: row.student_id,
      username: row.username,
      displayName: row.display_name,
      totalMaterials: total,
      notStarted: row.not_started,
      inProgress: row.in_progress,
      completed: row.completed,
      completionPercentage:
        total === 0 ? 0 : Math.round((row.completed / total) * 100),
    };
  });

  const totals = students.reduce(
    (result, student) => {
      result.totalMaterials += student.totalMaterials;
      result.notStarted += student.notStarted;
      result.inProgress += student.inProgress;
      result.completed += student.completed;
      return result;
    },
    {
      totalMaterials: 0,
      notStarted: 0,
      inProgress: 0,
      completed: 0,
    },
  );

  const studentCount = students.length;
  const materialCountResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM materials WHERE class_id = $1',
    [classId],
  );
  const materialCount = materialCountResult.rows[0].total;
  const totalAssignments = studentCount * materialCount;

  res.json({
    summary: {
      studentCount,
      materialCount,
      notStarted: totals.notStarted,
      inProgress: totals.inProgress,
      completed: totals.completed,
      completionPercentage:
        totalAssignments === 0
          ? 0
          : Math.round((totals.completed / totalAssignments) * 100),
    },
    students,
  });
});
// Daftar pengumuman untuk guru pengampu dan siswa anggota kelas.
classesRouter.get('/:id/announcements', async (req, res) => {
  const access = await findClassAccess(pool, req.params.id, req.user);

  const { rows } = await pool.query(
    `SELECT
       a.id,
       a.class_id,
       a.author_id,
       u.display_name AS author_name,
       a.title,
       a.body,
       a.created_at
     FROM class_announcements a
     JOIN users u ON u.id = a.author_id
     WHERE a.class_id = $1
     ORDER BY a.created_at DESC, a.id DESC`,
    [access.class.id],
  );

  res.json({
    announcements: rows.map((row) => ({
      id: row.id,
      classId: row.class_id,
      authorId: row.author_id,
      authorName: row.author_name,
      isMine: row.author_id === req.user.id,
      title: row.title,
      body: row.body,
      createdAt: row.created_at,
    })),
  });
});

// Membuat pengumuman baru. Hanya guru pengampu kelas.
classesRouter.post('/:id/announcements', async (req, res) => {
  const access = await findClassAccess(pool, req.params.id, req.user);
  requireTeacherAccess(access);

  const data = validateCreateAnnouncement(req.body);

  const inserted = await pool.query(
    `INSERT INTO class_announcements
       (class_id, author_id, title, body)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [access.class.id, req.user.id, data.title, data.body],
  );

  const { rows } = await pool.query(
    `SELECT
       a.id,
       a.class_id,
       a.author_id,
       u.display_name AS author_name,
       a.title,
       a.body,
       a.created_at
     FROM class_announcements a
     JOIN users u ON u.id = a.author_id
     WHERE a.id = $1`,
    [inserted.rows[0].id],
  );

  const row = rows[0];

  res.status(201).json({
    announcement: {
      id: row.id,
      classId: row.class_id,
      authorId: row.author_id,
      authorName: row.author_name,
      isMine: true,
      title: row.title,
      body: row.body,
      createdAt: row.created_at,
    },
  });
});

// Memperbarui pengumuman milik guru pengampu.
classesRouter.patch(
  '/:id/announcements/:announcementId',
  async (req, res) => {
    const access = await findClassAccess(pool, req.params.id, req.user);
    requireTeacherAccess(access);

    if (!isUuid(req.params.announcementId)) {
      throw new ApiError(
        404,
        'ANNOUNCEMENT_NOT_FOUND',
        'Pengumuman tidak ditemukan.',
      );
    }

    const data = validateCreateAnnouncement(req.body);

    const { rows } = await pool.query(
      `UPDATE class_announcements
       SET title = $1, body = $2
       WHERE id = $3
         AND class_id = $4
         AND author_id = $5
       RETURNING id, class_id, author_id, title, body, created_at`,
      [
        data.title,
        data.body,
        req.params.announcementId,
        access.class.id,
        req.user.id,
      ],
    );

    if (rows.length === 0) {
      throw new ApiError(
        404,
        'ANNOUNCEMENT_NOT_FOUND',
        'Pengumuman tidak ditemukan.',
      );
    }

    const row = rows[0];
    const author = await pool.query(
      'SELECT display_name FROM users WHERE id = $1',
      [row.author_id],
    );

    res.json({
      announcement: {
        id: row.id,
        classId: row.class_id,
        authorId: row.author_id,
        authorName: author.rows[0].display_name,
        isMine: true,
        title: row.title,
        body: row.body,
        createdAt: row.created_at,
      },
    });
  },
);
// Guru hanya dapat menghapus pengumuman miliknya sendiri.
classesRouter.delete(
  '/:id/announcements/:announcementId',
  async (req, res) => {
    const access = await findClassAccess(pool, req.params.id, req.user);
    requireTeacherAccess(access);

    if (!isUuid(req.params.announcementId)) {
      throw new ApiError(
        404,
        'ANNOUNCEMENT_NOT_FOUND',
        'Pengumuman tidak ditemukan.',
      );
    }

    const deleted = await pool.query(
      `DELETE FROM class_announcements
       WHERE id = $1
         AND class_id = $2
         AND author_id = $3
       RETURNING id`,
      [req.params.announcementId, access.class.id, req.user.id],
    );

    if (deleted.rowCount === 0) {
      throw new ApiError(
        404,
        'ANNOUNCEMENT_NOT_FOUND',
        'Pengumuman tidak ditemukan.',
      );
    }

    res.json({ message: 'Pengumuman berhasil dihapus.' });
  },
);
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