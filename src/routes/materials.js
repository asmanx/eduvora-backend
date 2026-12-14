import { Router } from 'express';

import {
  findClassAccess,
  findMaterialAccess,
  isUuid,
  requireTeacherAccess,
} from '../access.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { toAttachment, toMaterial } from '../material.js';
import { validateCreateMaterial } from '../materialValidation.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { MAX_ATTACHMENTS_PER_MATERIAL, sanitizeDisplayName } from '../uploadPolicy.js';
import { createUpload } from '../upload.js';
import { storage, newStorageKey } from '../storage/index.js';
import { withTransaction } from '../transaction.js';

export const materialsRouter = Router();

const uploadFiles = createUpload({
  storage,
  newKey: newStorageKey,
});

const notFound = () =>
  new ApiError(404, 'MATERIAL_NOT_FOUND', 'Materi tidak ditemukan.');
// Daftar materi untuk guru pengampu dan siswa anggota kelas.
materialsRouter.get('/:id/materials', authenticate, async (req, res) => {
  const access = await findClassAccess(pool, req.params.id, req.user);

  const { rows } = await pool.query(
    `SELECT
       m.id,
       m.class_id,
       m.author_id,
       m.title,
       m.body,
       m.created_at,
       p.status AS progress_status,
       p.started_at AS progress_started_at,
       p.completed_at AS progress_completed_at,
       a.id AS attachment_id,
       a.kind AS attachment_kind,
       a.name AS attachment_name,
       a.url AS attachment_url,
       a.mime_type AS attachment_mime_type,
       a.size_bytes AS attachment_size_bytes,
       a.created_at AS attachment_created_at
     FROM materials m
     LEFT JOIN material_attachments a
       ON a.material_id = m.id
     LEFT JOIN student_material_progress p
       ON p.material_id = m.id
      AND p.student_id = $2
     WHERE m.class_id = $1
     ORDER BY
       m.created_at DESC,
       m.id DESC,
       a.created_at ASC NULLS LAST,
       a.id ASC`,
    [access.class.id, access.role === 'anggota' ? req.user.id : null],
  );

  const materials = new Map();

  for (const row of rows) {
    if (!materials.has(row.id)) {
      materials.set(row.id, {
        material: {
          id: row.id,
          class_id: row.class_id,
          author_id: row.author_id,
          title: row.title,
          body: row.body,
          created_at: row.created_at,
          progress_status: row.progress_status,
          progress_started_at: row.progress_started_at,
          progress_completed_at: row.progress_completed_at,
        },
        attachments: [],
      });
    }

    if (row.attachment_id) {
      materials.get(row.id).attachments.push({
        id: row.attachment_id,
        kind: row.attachment_kind,
        name: row.attachment_name,
        url: row.attachment_url,
        mime_type: row.attachment_mime_type,
        size_bytes: row.attachment_size_bytes,
        created_at: row.attachment_created_at,
      });
    }
  }

  res.json({
    materials: Array.from(materials.values()).map(
      ({ material, attachments }) => toMaterial(material, attachments),
    ),
  });
});


// Detail materi untuk guru pengampu dan siswa anggota kelas.
materialsRouter.get(
  '/:id/materials/:materialId',
  authenticate,
  async (req, res) => {
    const classAccess = await findClassAccess(
      pool,
      req.params.id,
      req.user,
    );

    const materialAccess = await findMaterialAccess(
      pool,
      req.params.materialId,
      req.user,
    );

    if (materialAccess.material.class_id !== classAccess.class.id) {
      throw notFound();
    }

    const studentId =
      classAccess.role === 'anggota' ? req.user.id : null;

    const { rows } = await pool.query(
      `SELECT
         m.id,
         m.class_id,
         m.author_id,
         m.title,
         m.body,
         m.created_at,
         p.status AS progress_status,
         p.started_at AS progress_started_at,
         p.completed_at AS progress_completed_at,
         a.id AS attachment_id,
         a.kind AS attachment_kind,
         a.name AS attachment_name,
         a.url AS attachment_url,
         a.mime_type AS attachment_mime_type,
         a.size_bytes AS attachment_size_bytes,
         a.created_at AS attachment_created_at
       FROM materials m
       LEFT JOIN student_material_progress p
         ON p.material_id = m.id
        AND p.student_id = $2
       LEFT JOIN material_attachments a
         ON a.material_id = m.id
       WHERE m.id = $1
       ORDER BY
         a.created_at ASC NULLS LAST,
         a.id ASC`,
      [materialAccess.material.id, studentId],
    );

    if (rows.length === 0) {
      throw notFound();
    }

    const first = rows[0];

    const material = {
      id: first.id,
      class_id: first.class_id,
      author_id: first.author_id,
      title: first.title,
      body: first.body,
      created_at: first.created_at,
      progress_status: first.progress_status,
      progress_started_at: first.progress_started_at,
      progress_completed_at: first.progress_completed_at,
    };

    const attachments = rows
      .filter((row) => row.attachment_id)
      .map((row) => ({
        id: row.attachment_id,
        kind: row.attachment_kind,
        name: row.attachment_name,
        url: row.attachment_url,
        mime_type: row.attachment_mime_type,
        size_bytes: row.attachment_size_bytes,
        created_at: row.attachment_created_at,
      }));

    res.json({
      material: toMaterial(material, attachments),
    });
  },
);
// Progres seluruh siswa pada satu materi, khusus guru pengampu.
materialsRouter.get(
  '/:id/materials/:materialId/progress',
  authenticate,
  async (req, res) => {
    const classAccess = await findClassAccess(
      pool,
      req.params.id,
      req.user,
    );
    requireTeacherAccess(classAccess);

    const materialAccess = await findMaterialAccess(
      pool,
      req.params.materialId,
      req.user,
    );

    if (materialAccess.material.class_id !== classAccess.class.id) {
      throw notFound();
    }

    const { rows } = await pool.query(
      `SELECT
         u.id AS student_id,
         u.username,
         u.display_name,
         cm.joined_at,
         p.status,
         p.started_at,
         p.completed_at
       FROM class_members cm
       JOIN users u ON u.id = cm.student_id
       LEFT JOIN student_material_progress p
         ON p.student_id = cm.student_id
        AND p.material_id = $2
       WHERE cm.class_id = $1
       ORDER BY cm.joined_at ASC, lower(u.display_name), u.id`,
      [classAccess.class.id, materialAccess.material.id],
    );

    res.json({
      materialId: materialAccess.material.id,
      students: rows.map((row) => ({
        studentId: row.student_id,
        username: row.username,
        displayName: row.display_name,
        status: row.status ?? 'not_started',
        startedAt: row.started_at,
        completedAt: row.completed_at,
      })),
    });
  },
);
materialsRouter.post('/:id/materials', authenticate, async (req, res) => {
  // Hak akses diperiksa sebelum validasi input.
  const access = await findClassAccess(pool, req.params.id, req.user);
  requireTeacherAccess(access);

  const data = validateCreateMaterial(req.body);

  const material = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO materials (class_id, author_id, title, body)
       VALUES ($1, $2, $3, $4)
       RETURNING id, class_id, author_id, title, body, created_at`,
      [access.class.id, req.user.id, data.title, data.body],
    );

    const attachments = [];
    for (const link of data.links) {
      const inserted = await client.query(
        `INSERT INTO material_attachments (material_id, kind, name, url)
         VALUES ($1, 'link', $2, $3)
         RETURNING id, kind, name, url, mime_type, size_bytes, created_at`,
        [rows[0].id, link.name, link.url],
      );
      attachments.push(inserted.rows[0]);
    }

    return toMaterial(rows[0], attachments);
  });

  res.status(201).json({ material });
});

/**
 * Unggah file untuk materi yang sudah ada.
 * Urutan middleware penting: autentikasi dan otorisasi harus selesai
 * sebelum Multer menyimpan file ke storage.
 */

// Mulai mempelajari materi. Status completed tidak akan diturunkan.
materialsRouter.post(
  '/:id/materials/:materialId/progress/start',
  authenticate,
  requireRole('siswa'),
  async (req, res) => {
    const materialAccess = await findMaterialAccess(
      pool,
      req.params.materialId,
      req.user,
    );

    if (
      materialAccess.material.class_id !== req.params.id ||
      materialAccess.role !== 'anggota'
    ) {
      throw notFound();
    }

    await pool.query(
      `INSERT INTO student_material_progress
         (student_id, material_id, status)
       VALUES ($1, $2, 'in_progress')
       ON CONFLICT (student_id, material_id) DO NOTHING`,
      [req.user.id, materialAccess.material.id],
    );

    const { rows } = await pool.query(
      `SELECT status, started_at, completed_at
       FROM student_material_progress
       WHERE student_id = $1 AND material_id = $2`,
      [req.user.id, materialAccess.material.id],
    );

    const progress = rows[0];

    res.json({
      progress: {
        status: progress.status,
        startedAt: progress.started_at,
        completedAt: progress.completed_at,
      },
    });
  },
);

// Tandai materi selesai. Aman dipanggil berulang kali.
materialsRouter.patch(
  '/:id/materials/:materialId/progress/complete',
  authenticate,
  requireRole('siswa'),
  async (req, res) => {
    const materialAccess = await findMaterialAccess(
      pool,
      req.params.materialId,
      req.user,
    );

    if (
      materialAccess.material.class_id !== req.params.id ||
      materialAccess.role !== 'anggota'
    ) {
      throw notFound();
    }

    const { rows } = await pool.query(
      `INSERT INTO student_material_progress
         (student_id, material_id, status, completed_at)
       VALUES ($1, $2, 'completed', now())
       ON CONFLICT (student_id, material_id)
       DO UPDATE SET
         status = 'completed',
         completed_at = COALESCE(
           student_material_progress.completed_at,
           now()
         ),
         updated_at = now()
       RETURNING status, started_at, completed_at`,
      [req.user.id, materialAccess.material.id],
    );

    const progress = rows[0];

    res.json({
      progress: {
        status: progress.status,
        startedAt: progress.started_at,
        completedAt: progress.completed_at,
      },
    });
  },
);
materialsRouter.post(
  '/:id/materials/:materialId/attachments',
  authenticate,
  async (req, res, next) => {
    const classAccess = await findClassAccess(pool, req.params.id, req.user);
    requireTeacherAccess(classAccess);

    const materialAccess = await findMaterialAccess(
      pool,
      req.params.materialId,
      req.user,
    );
    requireTeacherAccess(materialAccess);

    if (materialAccess.material.class_id !== classAccess.class.id) {
      throw notFound();
    }

    next();
  },
  uploadFiles,
  async (req, res) => {
    const files = req.files ?? [];

    if (files.length === 0) {
      throw new ApiError(
        422,
        'VALIDATION_ERROR',
        'Pilih minimal satu file untuk diunggah.',
        { files: 'Minimal satu file wajib dipilih.' },
      );
    }

    try {
      const attachments = await withTransaction(async (client) => {
        // Kunci baris materi agar dua unggahan bersamaan tidak melewati
        // batas jumlah lampiran.
        const material = await client.query(
          'SELECT id FROM materials WHERE id = $1 FOR UPDATE',
          [req.params.materialId],
        );

        if (material.rowCount === 0) throw notFound();

        const count = await client.query(
          'SELECT count(*)::int AS total FROM material_attachments WHERE material_id = $1',
          [req.params.materialId],
        );

        const total = count.rows[0].total + files.length;

        if (total > MAX_ATTACHMENTS_PER_MATERIAL) {
          throw new ApiError(
            422,
            'VALIDATION_ERROR',
            'Maksimal 10 lampiran per materi.',
            { files: 'Jumlah seluruh lampiran materi maksimal 10.' },
          );
        }

        const insertedFiles = [];

        for (const file of files) {
          const inserted = await client.query(
            `INSERT INTO material_attachments
              (material_id, kind, name, storage_key, mime_type, size_bytes)
             VALUES ($1, 'file', $2, $3, $4, $5)
             RETURNING id, kind, name, url, mime_type, size_bytes, created_at`,
            [
              req.params.materialId,
              sanitizeDisplayName(file.originalname),
              file.storageKey,
              file.detectedMime,
              file.size,
            ],
          );

          insertedFiles.push(inserted.rows[0]);
        }

        return insertedFiles;
      });

      res.status(201).json({
        attachments: attachments.map(toAttachment),
      });
    } catch (err) {
      // File sudah tersimpan secara fisik, tetapi transaksi database gagal.
      // Hapus semua file baru tanpa menutupi error utama.
      await Promise.allSettled(
        files.map((file) => storage.remove(file.storageKey)),
      );
      throw err;
    }
  },
);


// Download lampiran file untuk guru pengampu dan siswa anggota kelas.
materialsRouter.get(
  '/:id/materials/:materialId/attachments/:attachmentId/download',
  authenticate,
  async (req, res, next) => {
    const classAccess = await findClassAccess(
      pool,
      req.params.id,
      req.user,
    );

    const materialAccess = await findMaterialAccess(
      pool,
      req.params.materialId,
      req.user,
    );

    if (materialAccess.material.class_id !== classAccess.class.id) {
      throw notFound();
    }

    if (!isUuid(req.params.attachmentId)) {
      throw notFound();
    }

    const { rows } = await pool.query(
      `SELECT id, name, mime_type, size_bytes, storage_key
       FROM material_attachments
       WHERE id = $1
         AND material_id = $2
         AND kind = 'file'`,
      [req.params.attachmentId, req.params.materialId],
    );

    if (rows.length === 0) {
      throw notFound();
    }

    const attachment = rows[0];
    const opened = await storage.open(attachment.storage_key);

    if (!opened) {
      throw notFound();
    }

    res.setHeader('Content-Type', attachment.mime_type);
    res.setHeader('Content-Length', String(opened.size));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(attachment.name).replace(
        /[!'()*]/g,
        (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
      )}`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    opened.stream.on('error', (err) => {
      if (res.headersSent) {
        res.destroy(err);
      } else {
        next(err);
      }
    });

    opened.stream.pipe(res);
  },
);
