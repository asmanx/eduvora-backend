import { ApiError } from './errors.js';

const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{1,28}[A-Za-z0-9]$/;
const str = (value) => (typeof value === 'string' ? value : '');

function fail(fields) {
  throw new ApiError(
    422,
    'VALIDATION_ERROR',
    Object.values(fields)[0],
    fields,
  );
}

export function validateProfileUpdate(body = {}) {
  const displayName = str(body?.displayName).trim().replace(/\s+/g, ' ');
  const username = str(body?.username).trim();

  const fields = {};

  if (displayName.length < 2 || displayName.length > 50) {
    fields.displayName = 'Nama lengkap harus 2-50 karakter.';
  }

  if (!USERNAME_RE.test(username)) {
    fields.username =
      'Username harus 3-30 karakter, diawali huruf, dan hanya berisi huruf, angka, atau underscore.';
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return { displayName, username };
}

export function validatePasswordChange(body = {}) {
  const currentPassword = str(body?.currentPassword);
  const newPassword = str(body?.newPassword);

  const fields = {};

  if (!currentPassword) {
    fields.currentPassword = 'Password saat ini wajib diisi.';
  }

  if (newPassword.length < 8) {
    fields.newPassword = 'Password baru minimal 8 karakter.';
  } else if (Buffer.byteLength(newPassword, 'utf8') > 72) {
    fields.newPassword = 'Password baru maksimal 72 byte.';
  }

  if (currentPassword && currentPassword === newPassword) {
    fields.newPassword = 'Password baru harus berbeda dari password saat ini.';
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return { currentPassword, newPassword };
}
