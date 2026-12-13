import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';

import { config } from '../config.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import {
  validateProfileUpdate,
  validatePasswordChange,
} from '../profileValidation.js';
import { toUser } from '../user.js';
import { storage, newStorageKey } from '../storage/index.js';
import { createUpload } from '../upload.js';
import { validateLogin, validateRegister } from '../validation.js';

export const authRouter = Router();

const BCRYPT_COST = 12;
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

const avatarUpload = createUpload({
  storage,
  newKey: newStorageKey,
  fieldName: 'avatar',
  maxFiles: 1,
  maxFileBytes: AVATAR_MAX_BYTES,
  allowedMimes: ['image/jpeg', 'image/png'],
  single: true,
});


// Dipakai agar waktu respons login tetap mirip saat username tidak ada.
const DUMMY_HASH = bcrypt.hashSync('password-pembanding', BCRYPT_COST);

function signToken(userId) {
  return jwt.sign({}, config.jwtSecret, {
    subject: userId,
    expiresIn: config.jwtExpiresIn,
    algorithm: 'HS256',
  });
}

authRouter.post('/register', async (req, res) => {
  const data = validateRegister(req.body);
  const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST);

  try {
    const { rows } = await pool.query(
      `INSERT INTO users (username, display_name, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, username, display_name, role, avatar_key, avatar_mime`,
      [data.username, data.displayName, passwordHash, data.role],
    );
    const user = toUser(rows[0]);
    res.status(201).json({ token: signToken(user.id), user });
  } catch (err) {
    if (err.code === '23505') {
      throw new ApiError(
        409,
        'USERNAME_TAKEN',
        'Username sudah dipakai. Coba username lain.',
      );
    }
    throw err;
  }
});

authRouter.post('/login', async (req, res) => {
  const { username, password } = validateLogin(req.body);

  const { rows } = await pool.query(
    `SELECT id, username, display_name, role, password_hash, avatar_key, avatar_mime
     FROM users WHERE lower(username) = lower($1)`,
    [username],
  );
  const row = rows[0];

  const match = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !match) {
    throw new ApiError(
      401,
      'INVALID_CREDENTIALS',
      'Username atau password salah.',
    );
  }

  const user = toUser(row);
  res.json({ token: signToken(user.id), user });
});

authRouter.patch(
  '/profile',
  authenticate,
  async (req, res) => {
    const data = validateProfileUpdate(req.body);

    try {
      const { rows } = await pool.query(
        `UPDATE users
         SET display_name = $1, username = $2
         WHERE id = $3
         RETURNING id, username, display_name, role, avatar_key, avatar_mime`,
        [data.displayName, data.username, req.user.id],
      );

      if (rows.length === 0) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
      }

      res.json({ user: toUser(rows[0]) });
    } catch (err) {
      if (err.code === '23505') {
        throw new ApiError(
          409,
          'USERNAME_TAKEN',
          'Username sudah digunakan. Silakan pilih username lain.',
          { username: 'Username sudah digunakan.' },
        );
      }
      throw err;
    }
  },
);

authRouter.patch(
  '/password',
  authenticate,
  async (req, res) => {
    const data = validatePasswordChange(req.body);

    const { rows } = await pool.query(
      'SELECT password_hash FROM users WHERE id = $1',
      [req.user.id],
    );

    if (rows.length === 0) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
    }

    const passwordMatches = await bcrypt.compare(
      data.currentPassword,
      rows[0].password_hash,
    );

    if (!passwordMatches) {
      throw new ApiError(
        400,
        'INVALID_CURRENT_PASSWORD',
        'Password saat ini tidak sesuai.',
        { currentPassword: 'Password saat ini tidak sesuai.' },
      );
    }

    const passwordHash = await bcrypt.hash(data.newPassword, BCRYPT_COST);

    await pool.query(
      'UPDATE users SET password_hash = $1 WHERE id = $2',
      [passwordHash, req.user.id],
    );

    res.json({ message: 'Password berhasil diperbarui.' });
  },
);

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});


/**
 * Mengunggah atau mengganti foto profil akun.
 */
authRouter.post(
  '/avatar',
  authenticate,
  avatarUpload,
  async (req, res) => {
    if (!req.file) {
      throw new ApiError(
        422,
        'VALIDATION_ERROR',
        'Pilih foto profil terlebih dahulu.',
        { avatar: 'Foto profil wajib dipilih.' },
      );
    }

    const newKey = req.file.storageKey;

    try {
      const previous = await pool.query(
        'SELECT avatar_key FROM users WHERE id = $1',
        [req.user.id],
      );

      const previousKey = previous.rows[0]?.avatar_key;

      const { rows } = await pool.query(
        `UPDATE users
         SET avatar_key = $1, avatar_mime = $2
         WHERE id = $3
         RETURNING id, username, display_name, role, avatar_key, avatar_mime`,
        [newKey, req.file.detectedMime, req.user.id],
      );

      if (rows.length === 0) {
        throw new ApiError(
          404,
          'USER_NOT_FOUND',
          'Pengguna tidak ditemukan.',
        );
      }

      if (previousKey && previousKey !== newKey) {
        await storage.remove(previousKey).catch(() => {});
      }

      res.json({ user: toUser(rows[0]) });
    } catch (err) {
      await storage.remove(newKey).catch(() => {});
      throw err;
    }
  },
);

/** Mengambil foto profil akun yang sedang login. */
authRouter.get('/avatar', authenticate, async (req, res) => {
  const { rows } = await pool.query(
    'SELECT avatar_key, avatar_mime FROM users WHERE id = $1',
    [req.user.id],
  );

  if (!rows.length || !rows[0].avatar_key) {
    throw new ApiError(
      404,
      'AVATAR_NOT_FOUND',
      'Foto profil belum tersedia.',
    );
  }

  const opened = await storage.open(rows[0].avatar_key);

  if (!opened) {
    throw new ApiError(
      404,
      'AVATAR_NOT_FOUND',
      'File foto profil tidak ditemukan.',
    );
  }

  res.setHeader('Content-Type', rows[0].avatar_mime);
  res.setHeader('Content-Length', String(opened.size));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');

  opened.stream.on('error', (err) => {
    console.error('Gagal membaca foto profil:', err);
    if (!res.headersSent) {
      res.status(500).end();
    } else {
      res.destroy(err);
    }
  });

  opened.stream.pipe(res);
});