import { Router } from 'express';

import {
  findClassAccess,
  isUuid,
  requireTeacherAccess,
} from '../access.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { toAssessment } from '../assessment.js';
import { validateCreateAssessment } from '../assessmentValidation.js';
import { authenticate } from '../middleware/authenticate.js';
import { withTransaction } from '../transaction.js';

export const assessmentsRouter = Router();

assessmentsRouter.use(authenticate);

const notFound = () =>
  new ApiError(
    404,
    'ASSESSMENT_NOT_FOUND',
    'Assessment tidak ditemukan.',
  );

async function loadAssessment(
  db,
  assessmentId,
  {
    includeAnswerKey = false,
    includeStatistics = false,
  } = {},
) {
  const { rows } = await db.query(
    `SELECT
       a.*,
       CASE WHEN $2::boolean
         THEN (
           SELECT count(*)::int
           FROM class_members cm
           WHERE cm.class_id = a.class_id
         )
         ELSE 0
       END AS participant_count,
       CASE WHEN $2::boolean
         THEN (
           SELECT count(*)::int
           FROM assessment_submissions s
           WHERE s.assessment_id = a.id
         )
         ELSE 0
       END AS submission_count
     FROM assessments a
     WHERE a.id = $1`,
    [assessmentId, includeStatistics],
  );

  if (rows.length === 0) throw notFound();

  const assessment = rows[0];

  const questionResult = await db.query(
    `SELECT
       q.id,
       q.prompt,
       q.type,
       q.points,
       q.position,
       o.id AS option_id,
       o.text AS option_text,
       o.is_correct AS option_is_correct,
       o.position AS option_position
     FROM assessment_questions q
     LEFT JOIN assessment_options o
       ON o.question_id = q.id
     WHERE q.assessment_id = $1
     ORDER BY q.position ASC, o.position ASC`,
    [assessmentId],
  );

  const questionMap = new Map();

  for (const row of questionResult.rows) {
    if (!questionMap.has(row.id)) {
      questionMap.set(row.id, {
        id: row.id,
        prompt: row.prompt,
        type: row.type,
        points: row.points,
        position: row.position,
        options: [],
      });
    }

    if (row.option_id) {
      questionMap.get(row.id).options.push({
        id: row.option_id,
        text: row.option_text,
        is_correct: row.option_is_correct,
        position: row.option_position,
      });
    }
  }

  const attachmentResult = await db.query(
    `SELECT id, name, mime_type, size_bytes, created_at
     FROM assessment_attachments
     WHERE assessment_id = $1
     ORDER BY created_at ASC, id ASC`,
    [assessmentId],
  );

  return toAssessment(assessment, {
    questions: Array.from(questionMap.values()),
    attachments: attachmentResult.rows,
    includeAnswerKey,
    participantCount: assessment.participant_count,
    submissionCount: assessment.submission_count,
  });
}

// Daftar Assessment guru pengampu atau siswa anggota kelas.
assessmentsRouter.get('/:id/assessments', async (req, res) => {
  const access = await findClassAccess(pool, req.params.id, req.user);
  const isTeacher = access.role === 'pengampu';

  const { rows } = await pool.query(
    `SELECT id
     FROM assessments
     WHERE class_id = $1
       AND ($2::boolean OR status IN ('published', 'closed'))
     ORDER BY created_at DESC, id DESC`,
    [access.class.id, isTeacher],
  );

  const assessments = await Promise.all(
    rows.map((row) =>
      loadAssessment(pool, row.id, {
        includeAnswerKey: isTeacher,
        includeStatistics: isTeacher,
      }),
    ),
  );

  res.json({ assessments });
});

// Membuat Assessment baru, khusus guru pengampu kelas.
assessmentsRouter.post('/:id/assessments', async (req, res) => {
  const access = await findClassAccess(pool, req.params.id, req.user);
  requireTeacherAccess(access);

  const data = validateCreateAssessment(req.body);

  const assessmentId = await withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO assessments (
         class_id,
         author_id,
         type,
         title,
         description,
         instruction,
         status,
         duration_minutes,
         attempt_limit,
         assignment_points,
         due_date
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        access.class.id,
        req.user.id,
        data.type,
        data.title,
        data.description,
        data.instruction,
        data.status,
        data.durationMinutes,
        data.attemptLimit,
        data.assignmentPoints,
        data.dueDate,
      ],
    );

    const id = inserted.rows[0].id;

    for (const [index, question] of data.questions.entries()) {
      const questionResult = await client.query(
        `INSERT INTO assessment_questions (
           assessment_id,
           prompt,
           type,
           points,
           position
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [
          id,
          question.prompt,
          question.type,
          question.points,
          index + 1,
        ],
      );

      const questionId = questionResult.rows[0].id;

      for (const [optionIndex, option] of question.options.entries()) {
        await client.query(
          `INSERT INTO assessment_options (
             question_id,
             text,
             is_correct,
             position
           )
           VALUES ($1, $2, $3, $4)`,
          [
            questionId,
            option.text,
            optionIndex === question.correctOptionIndex,
            optionIndex + 1,
          ],
        );
      }
    }

    return id;
  });

  const assessment = await loadAssessment(pool, assessmentId, {
    includeAnswerKey: true,
    includeStatistics: true,
  });

  res.status(201).json({ assessment });
});

// Detail Assessment untuk guru pengampu atau siswa anggota kelas.
assessmentsRouter.get(
  '/:id/assessments/:assessmentId',
  async (req, res) => {
    const access = await findClassAccess(pool, req.params.id, req.user);

    if (!isUuid(req.params.assessmentId)) throw notFound();

    const { rows } = await pool.query(
      `SELECT id, status
       FROM assessments
       WHERE id = $1 AND class_id = $2`,
      [req.params.assessmentId, access.class.id],
    );

    if (rows.length === 0) throw notFound();

    const isTeacher = access.role === 'pengampu';

    if (!isTeacher && !['published', 'closed'].includes(rows[0].status)) {
      throw notFound();
    }

    const assessment = await loadAssessment(pool, rows[0].id, {
      includeAnswerKey: isTeacher,
      includeStatistics: isTeacher,
    });

    res.json({ assessment });
  },
);
