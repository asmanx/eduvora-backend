import { Router } from 'express';

import { findClassAccess, requireTeacherAccess } from '../access.js';
import { pool } from '../db.js';
import { toMaterial } from '../material.js';
import { validateCreateMaterial } from '../materialValidation.js';
import { authenticate } from '../middleware/authenticate.js';
import { withTransaction } from '../transaction.js';

export const materialsRouter = Router();

// Dipasang di /api/classes. authenticate dipasang per route, bukan router.use,
// agar request ke route kelas lain tidak diautentikasi dua kali.
materialsRouter.post('/:id/materials', authenticate, async (req, res) => {
  // Hak akses diperiksa SEBELUM validasi: pengguna tanpa hak tidak
  // boleh mendapat umpan balik validasi.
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