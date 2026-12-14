import assert from 'node:assert/strict';
import test from 'node:test';

import {
  validateProfileUpdate,
  validatePasswordChange,
} from '../src/profileValidation.js';

function gagal(fn, field) {
  assert.throws(
    fn,
    (err) =>
      err.status === 422 &&
      err.code === 'VALIDATION_ERROR' &&
      typeof err.fields?.[field] === 'string',
  );
}

test('profil menerima nama dan username valid', () => {
  assert.deepEqual(
    validateProfileUpdate({
      displayName: '  Nama   Siswa  ',
      username: 'siswa_baru',
    }),
    {
      displayName: 'Nama Siswa',
      username: 'siswa_baru',
    },
  );
});

test('profil menolak nama di luar batas karakter', () => {
  gagal(
    () => validateProfileUpdate({ displayName: 'A', username: 'siswa123' }),
    'displayName',
  );

  gagal(
    () =>
      validateProfileUpdate({
        displayName: 'A'.repeat(51),
        username: 'siswa123',
      }),
    'displayName',
  );
});

test('profil menolak username yang tidak sesuai aturan', () => {
  for (const username of ['ab', '1siswa', '_siswa', 'siswa_', 'siswa baru']) {
    gagal(
      () =>
        validateProfileUpdate({
          displayName: 'Nama Siswa',
          username,
        }),
      'username',
    );
  }
});

test('profil menolak body kosong dan field yang bukan string', () => {
  gagal(() => validateProfileUpdate({}), 'displayName');
  gagal(() => validateProfileUpdate(null), 'displayName');
  gagal(
    () =>
      validateProfileUpdate({
        displayName: 123,
        username: 'siswa123',
      }),
    'displayName',
  );
});

test('password baru valid diterima', () => {
  assert.deepEqual(
    validatePasswordChange({
      currentPassword: 'password-lama',
      newPassword: 'password-baru',
    }),
    {
      currentPassword: 'password-lama',
      newPassword: 'password-baru',
    },
  );
});

test('password baru minimal 8 karakter', () => {
  gagal(
    () =>
      validatePasswordChange({
        currentPassword: 'password-lama',
        newPassword: '1234567',
      }),
    'newPassword',
  );
});

test('password baru maksimal 72 byte', () => {
  gagal(
    () =>
      validatePasswordChange({
        currentPassword: 'password-lama',
        newPassword: 'a'.repeat(73),
      }),
    'newPassword',
  );
});

test('password baru harus berbeda dari password lama', () => {
  gagal(
    () =>
      validatePasswordChange({
        currentPassword: 'password-sama',
        newPassword: 'password-sama',
      }),
    'newPassword',
  );
});

test('password saat ini wajib diisi', () => {
  gagal(
    () =>
      validatePasswordChange({
        currentPassword: '',
        newPassword: 'password-baru',
      }),
    'currentPassword',
  );
});
