import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Folder induk proyek (satu tingkat di atas src/). Dipakai agar lokasi
// uploads/ tidak bergantung pada folder tempat server dijalankan.
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

function required(name) {
  const value = process.env[name];
  if (!value || value.startsWith('GANTI_')) {
    throw new Error(`Variabel ${name} belum diisi di file .env`);
  }
  return value;
}

function requiredSecret(name) {
  const value = required(name);
  if (value.length < 32) {
    throw new Error(`${name} minimal 32 karakter.`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    database: process.env.DB_NAME ?? 'eduvora',
    user: process.env.DB_USER ?? 'postgres',
    password: required('DB_PASSWORD'),
  },
  jwtSecret: requiredSecret('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  fileUrlSecret: requiredSecret('FILE_URL_SECRET'),
  uploadDir: path.resolve(projectRoot, process.env.UPLOAD_DIR ?? 'uploads'),
};