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
