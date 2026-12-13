import jwt from 'jsonwebtoken';

import { config } from '../config.js';
import { pool } from '../db.js';
import { ApiError } from '../errors.js';
import { toUser } from '../user.js';

export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Token tidak ditemukan.');
  }

  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new ApiError(
      401,
      'INVALID_TOKEN',
      'Sesi tidak valid atau sudah berakhir.',
    );
  }

  const { rows } = await pool.query(
    'SELECT id, username, display_name, role, avatar_key, avatar_mime FROM users WHERE id = $1',
    [payload.sub],
  );
  if (rows.length === 0) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Pengguna tidak ditemukan.');
  }

  req.user = toUser(rows[0]);
  next();
}