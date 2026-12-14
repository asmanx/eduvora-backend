import { Router } from 'express';

import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import {
  validateCreateFlashcard,
  validateUpdateFlashcard,
} from '../flashcardValidation.js';

export const flashcardsRouter = Router();

flashcardsRouter.use(authenticate, requireRole('siswa'));

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () =>
  new ApiError(404, 'FLASHCARD_NOT_FOUND', 'Flashcard tidak ditemukan.');

function toFlashcard(row) {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    subject: row.subject,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const FLASHCARD_COLUMNS = `
  id, question, answer, subject, created_at, updated_at
`;

// Daftar hanya berisi flashcard milik siswa yang sedang login.
flashcardsRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${FLASHCARD_COLUMNS}
     FROM student_flashcards
     WHERE student_id = $1
     ORDER BY updated_at DESC, id DESC`,
    [req.user.id],
  );

  res.json({ flashcards: rows.map(toFlashcard) });
});

// Membuat flashcard baru.
flashcardsRouter.post('/', async (req, res) => {
  const data = validateCreateFlashcard(req.body);

  const { rows } = await pool.query(
    `INSERT INTO student_flashcards
       (student_id, question, answer, subject)
     VALUES ($1, $2, $3, $4)
     RETURNING ${FLASHCARD_COLUMNS}`,
    [req.user.id, data.question, data.answer, data.subject],
  );

  res.status(201).json({ flashcard: toFlashcard(rows[0]) });
});

// Memperbarui flashcard milik siswa yang sedang login.
flashcardsRouter.patch('/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw notFound();

  const data = validateUpdateFlashcard(req.body);

  const columns = {
    question: 'question',
    answer: 'answer',
    subject: 'subject',
  };

  const entries = Object.entries(data);
  const values = entries.map(([, value]) => value);

  const assignments = entries.map(
    ([field], index) => `${columns[field]} = $${index + 1}`,
  );

  assignments.push('updated_at = now()');

  values.push(req.params.id, req.user.id);

  const { rows } = await pool.query(
    `UPDATE student_flashcards
     SET ${assignments.join(', ')}
     WHERE id = $${values.length - 1}
       AND student_id = $${values.length}
     RETURNING ${FLASHCARD_COLUMNS}`,
    values,
  );

  if (rows.length === 0) throw notFound();

  res.json({ flashcard: toFlashcard(rows[0]) });
});

// Menghapus hanya flashcard milik siswa yang sedang login.
flashcardsRouter.delete('/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw notFound();

  const { rowCount } = await pool.query(
    `DELETE FROM student_flashcards
     WHERE id = $1 AND student_id = $2`,
    [req.params.id, req.user.id],
  );

  if (rowCount === 0) throw notFound();

  res.status(204).end();
});