import { ApiError } from './errors.js';

// 3-30 karakter, diawali huruf, tidak diakhiri underscore.
const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{1,28}[A-Za-z0-9]$/;

const str = (v) => (typeof v === 'string' ? v : '');

function fail(fields) {
  throw new ApiError(
    422,
    'VALIDATION_ERROR',
    Object.values(fields)[0],
    fields,
  );
}

export function validateRegister(body = {}) {
  const displayName = str(body.displayName).trim().replace(/\s+/g, ' ');
  const username = str(body.username).trim();
  const password = str(body.password);
  const role = str(body.role).trim().toLowerCase();

  const fields = {};

  if (!['siswa', 'guru'].includes(role)) {
    fields.role = 'Pilih peran Siswa atau Guru.';
  }

  if (displayName.length < 2 || displayName.length > 50) {
    fields.displayName = 'Nama pengguna harus 2-50 karakter.';
  }

  if (!USERNAME_RE.test(username)) {
    fields.username =
      'Username 3-30 karakter, diawali huruf, hanya huruf, angka, dan underscore, dan tidak diakhiri underscore.';
  }

  if (password.length < 8) {
    fields.password = 'Password minimal 8 karakter.';
  } else if (Buffer.byteLength(password, 'utf8') > 72) {
    fields.password = 'Password terlalu panjang (maksimal 72 byte).';
  }

  if (Object.keys(fields).length > 0) fail(fields);
  return { displayName, username, password, role };
}

export function validateLogin(body = {}) {
  const username = str(body.username).trim();
  const password = str(body.password);

  const fields = {};

  if (!username) fields.username = 'Username wajib diisi.';
  if (!password) fields.password = 'Password wajib diisi.';

  if (Object.keys(fields).length > 0) fail(fields);
  return { username, password };
}

export function validateCreateClass(body = {}) {
  const name = str(body.name).trim().replace(/\s+/g, ' ');
  const description = str(body.description).trim();

  const fields = {};

  if (name.length < 2 || name.length > 60) {
    fields.name = 'Nama kelas harus 2-60 karakter.';
  }

  if (description.length > 200) {
    fields.description = 'Deskripsi maksimal 200 karakter.';
  }

  if (Object.keys(fields).length > 0) fail(fields);
  return { name, description: description || null };
}

export function validateJoinCode(body = {}) {
  const joinCode = str(body.joinCode).trim().toUpperCase();

  if (!joinCode) fail({ joinCode: 'Kode kelas wajib diisi.' });
  return { joinCode };
}