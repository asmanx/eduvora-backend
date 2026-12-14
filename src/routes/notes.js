import { Router } from 'express';

import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import {
  validateCreateNote,
  validateUpdateNote,
} from '../noteValidation.js';

export const notesRouter = Router();

notesRouter.use(authenticate, requireRole('siswa'));

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () =>
  new ApiError(404, 'NOTE_NOT_FOUND', 'Catatan tidak ditemukan.');

function toNote(row) {
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    content: row.content,
    isPinned: row.is_pinned,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const NOTE_COLUMNS = `
  id, title, subject, content, is_pinned, created_at, updated_at
`;

// Daftar hanya berisi catatan milik siswa yang sedang login.
notesRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${NOTE_COLUMNS}
     FROM student_notes
     WHERE student_id = $1
     ORDER BY is_pinned DESC, updated_at DESC, id DESC`,
    [req.user.id],
  );

  res.json({ notes: rows.map(toNote) });
});

// Membuat catatan baru.
notesRouter.post('/', async (req, res) => {
  const data = validateCreateNote(req.body);

  const { rows } = await pool.query(
    `INSERT INTO student_notes
       (student_id, title, subject, content)
     VALUES ($1, $2, $3, $4)
     RETURNING ${NOTE_COLUMNS}`,
    [req.user.id, data.title, data.subject, data.content],
  );

  res.status(201).json({ note: toNote(rows[0]) });
});

// Memperbarui catatan milik siswa yang sedang login.
notesRouter.patch('/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw notFound();

  const data = validateUpdateNote(req.body);

  const columns = {
    title: 'title',
    subject: 'subject',
    content: 'content',
    isPinned: 'is_pinned',
  };

  const entries = Object.entries(data);
  const values = entries.map(([, value]) => value);

  const assignments = entries.map(
    ([field], index) => `${columns[field]} = $${index + 1}`,
  );

  assignments.push('updated_at = now()');

  values.push(req.params.id, req.user.id);

  const { rows } = await pool.query(
    `UPDATE student_notes
     SET ${assignments.join(', ')}
     WHERE id = $${values.length - 1}
       AND student_id = $${values.length}
     RETURNING ${NOTE_COLUMNS}`,
    values,
  );

  if (rows.length === 0) throw notFound();

  res.json({ note: toNote(rows[0]) });
});

// Menghapus hanya catatan milik siswa yang sedang login.
notesRouter.delete('/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw notFound();

  const { rowCount } = await pool.query(
    `DELETE FROM student_notes
     WHERE id = $1 AND student_id = $2`,
    [req.params.id, req.user.id],
  );

  if (rowCount === 0) throw notFound();

  res.status(204).end();
});