import { Router } from 'express';

import { findClassAccess, isUuid, requireTeacherAccess } from '../access.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { validateSchedule } from '../scheduleValidation.js';

export const schedulesRouter = Router();
export const classSchedulesRouter = Router();

schedulesRouter.use(authenticate);
classSchedulesRouter.use(authenticate);

const scheduleNotFound = () =>
  new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal kelas tidak ditemukan.');

function validateScheduleId(id) {
  if (!isUuid(id)) throw scheduleNotFound();
}

async function getSchedule(id, classId) {
  const { rows } = await pool.query(
    `SELECT
       s.id,
       s.class_id,
       c.name AS class_name,
       u.display_name AS teacher_name,
       s.day_of_week,
       to_char(s.start_time, 'HH24:MI') AS start_time,
       to_char(s.end_time, 'HH24:MI') AS end_time,
       s.room,
       s.is_active,
       s.created_at,
       s.updated_at
     FROM class_schedules s
     JOIN classes c ON c.id = s.class_id
     JOIN users u ON u.id = c.teacher_id
     WHERE s.id = $1 AND s.class_id = $2`,
    [id, classId],
  );

  if (rows.length === 0) throw scheduleNotFound();

  const row = rows[0];

  return {
    id: row.id,
    classId: row.class_id,
    className: row.class_name,
    teacherName: row.teacher_name,
    dayOfWeek: row.day_of_week,
    startTime: row.start_time,
    endTime: row.end_time,
    room: row.room,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Daftar jadwal aktif dari seluruh kelas yang dapat diakses pengguna.
schedulesRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT
       s.id,
       s.class_id,
       c.name AS class_name,
       u.display_name AS teacher_name,
       s.day_of_week,
       to_char(s.start_time, 'HH24:MI') AS start_time,
       to_char(s.end_time, 'HH24:MI') AS end_time,
       s.room,
       s.is_active,
       s.created_at,
       s.updated_at
     FROM class_schedules s
     JOIN classes c ON c.id = s.class_id
     JOIN users u ON u.id = c.teacher_id
     WHERE (
       (c.teacher_id = $1 AND $2 = 'guru')
       OR (
         $2 = 'siswa'
         AND s.is_active = TRUE
         AND EXISTS (
           SELECT 1
           FROM class_members cm
           WHERE cm.class_id = c.id
             AND cm.student_id = $1
         )
       )
     )
     ORDER BY s.day_of_week, s.start_time, c.name`,
    [req.user.id, req.user.role],
  );

  res.json({
    schedules: rows.map((row) => ({
      id: row.id,
      classId: row.class_id,
      className: row.class_name,
      teacherName: row.teacher_name,
      dayOfWeek: row.day_of_week,
      startTime: row.start_time,
      endTime: row.end_time,
      room: row.room,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  });
});

// Guru membuat jadwal pada kelas yang diampunya.
classSchedulesRouter.post('/:id/schedules', async (req, res) => {
  const access = await findClassAccess(pool, req.params.id, req.user);
  requireTeacherAccess(access);

  const data = validateSchedule(req.body);

  const { rows } = await pool.query(
    `INSERT INTO class_schedules
       (class_id, day_of_week, start_time, end_time, room)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [
      access.class.id,
      data.dayOfWeek,
      data.startTime,
      data.endTime,
      data.room,
    ],
  );

  const schedule = await getSchedule(rows[0].id, access.class.id);
  res.status(201).json({ schedule });
});

// Guru memperbarui jadwal pada kelas yang diampunya.
classSchedulesRouter.patch(
  '/:id/schedules/:scheduleId',
  async (req, res) => {
    const access = await findClassAccess(pool, req.params.id, req.user);
    requireTeacherAccess(access);
    validateScheduleId(req.params.scheduleId);

    const data = validateSchedule(req.body);

    const updated = await pool.query(
      `UPDATE class_schedules
       SET day_of_week = $1,
           start_time = $2,
           end_time = $3,
           room = $4,
           updated_at = now()
       WHERE id = $5 AND class_id = $6
       RETURNING id`,
      [
        data.dayOfWeek,
        data.startTime,
        data.endTime,
        data.room,
        req.params.scheduleId,
        access.class.id,
      ],
    );

    if (updated.rowCount === 0) throw scheduleNotFound();

    res.json({
      schedule: await getSchedule(req.params.scheduleId, access.class.id),
    });
  },
);

// Guru mengaktifkan atau menonaktifkan jadwal.
classSchedulesRouter.patch(
  '/:id/schedules/:scheduleId/status',
  async (req, res) => {
    const access = await findClassAccess(pool, req.params.id, req.user);
    requireTeacherAccess(access);
    validateScheduleId(req.params.scheduleId);

    if (typeof req.body?.isActive !== 'boolean') {
      throw new ApiError(
        422,
        'VALIDATION_ERROR',
        'Status jadwal harus berupa true atau false.',
        { isActive: 'Status jadwal tidak valid.' },
      );
    }

    const updated = await pool.query(
      `UPDATE class_schedules
       SET is_active = $1, updated_at = now()
       WHERE id = $2 AND class_id = $3
       RETURNING id`,
      [req.body.isActive, req.params.scheduleId, access.class.id],
    );

    if (updated.rowCount === 0) throw scheduleNotFound();

    res.json({
      schedule: await getSchedule(req.params.scheduleId, access.class.id),
    });
  },
);

// Guru menghapus jadwal.
classSchedulesRouter.delete(
  '/:id/schedules/:scheduleId',
  async (req, res) => {
    const access = await findClassAccess(pool, req.params.id, req.user);
    requireTeacherAccess(access);
    validateScheduleId(req.params.scheduleId);

    const deleted = await pool.query(
      `DELETE FROM class_schedules
       WHERE id = $1 AND class_id = $2
       RETURNING id`,
      [req.params.scheduleId, access.class.id],
    );

    if (deleted.rowCount === 0) throw scheduleNotFound();

    res.json({ message: 'Jadwal kelas berhasil dihapus.' });
  },
);