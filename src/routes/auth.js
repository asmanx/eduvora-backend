import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';

import { config } from '../config.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { authenticate } from '../middleware/authenticate.js';
import { toUser } from '../user.js';
import { validateLogin, validateRegister } from '../validation.js';

export const authRouter = Router();

const BCRYPT_COST = 12;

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
       RETURNING id, username, display_name, role`,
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
    `SELECT id, username, display_name, role, password_hash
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

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});