import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value || value.startsWith('GANTI_')) {
    throw new Error(`Variabel ${name} belum diisi di file .env`);
  }
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) {
  throw new Error('JWT_SECRET minimal 32 karakter.');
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
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
};