import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

import {
  assertTestDatabase,
  createUser,
  deleteUsers,
  pool,
} from './helper.js';

const { app } = await import('../../src/app.js');
const { config } = await import('../../src/config.js');

const userIds = [];

let server;
let base;
let siswa;
let siswaLain;
let guru;
let usernameSiswaLain;

const passwordLama = 'PasswordLama123!';
const passwordBaru = 'PasswordBaru456!';

const token = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

async function request(path, { user, method = 'GET', body } = {}) {
  const headers = {};

  if (user) headers.Authorization = `Bearer ${token(user)}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await response.text();

  return {
    status: response.status,
    json: text ? JSON.parse(text) : null,
  };
}

before(async () => {
  await assertTestDatabase();

  siswa = await createUser(pool, 'siswa');
  siswaLain = await createUser(pool, 'siswa');
  guru = await createUser(pool, 'guru');

  userIds.push(siswa.id, siswaLain.id, guru.id);

  const passwordHash = await bcrypt.hash(passwordLama, 4);

  await pool.query(
    'UPDATE users SET password_hash = $1 WHERE id = ANY($2::uuid[])',
    [passwordHash, [siswa.id, siswaLain.id, guru.id]],
  );

  const result = await pool.query(
    'SELECT id, username FROM users WHERE id = ANY($1::uuid[])',
    [[siswa.id, siswaLain.id, guru.id]],
  );

  siswa.username = result.rows.find((row) => row.id === siswa.id).username;
  siswaLain.username = result.rows.find((row) => row.id === siswaLain.id).username;
  guru.username = result.rows.find((row) => row.id === guru.id).username;

  usernameSiswaLain = siswaLain.username;

  server = app.listen(0);
  await once(server, 'listening');

  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  if (userIds.length > 0) {
    await deleteUsers(pool, userIds);
  }

  await pool.end();
});

test('registrasi publik berhasil membuat akun siswa', async () => {
  const username = `register${randomUUID().replaceAll('-', '').slice(0, 12)}`;

  const result = await request('/api/auth/register', {
    method: 'POST',
    body: {
      displayName: 'Uji Registrasi Siswa',
      username,
      password: 'PasswordUji123!',
      role: 'siswa',
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.user.role, 'siswa');
  assert.ok(result.json.token);

  const saved = await pool.query(
    'SELECT id, role FROM users WHERE username = $1',
    [username],
  );

  assert.equal(saved.rows.length, 1);
  assert.equal(saved.rows[0].role, 'siswa');

  userIds.push(saved.rows[0].id);
});

test('registrasi publik berhasil membuat akun guru', async () => {
  const username = `register${randomUUID().replaceAll('-', '').slice(0, 12)}`;

  const result = await request('/api/auth/register', {
    method: 'POST',
    body: {
      displayName: 'Uji Registrasi Guru',
      username,
      password: 'PasswordUji123!',
      role: 'guru',
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.user.role, 'guru');
  assert.ok(result.json.token);

  const saved = await pool.query(
    'SELECT id, role FROM users WHERE username = $1',
    [username],
  );

  assert.equal(saved.rows.length, 1);
  assert.equal(saved.rows[0].role, 'guru');

  userIds.push(saved.rows[0].id);
});

test('registrasi publik menolak role yang tidak valid', async () => {
  const username = `register${randomUUID().replaceAll('-', '').slice(0, 12)}`;

  const result = await request('/api/auth/register', {
    method: 'POST',
    body: {
      displayName: 'Uji Registrasi Tidak Valid',
      username,
      password: 'PasswordUji123!',
      role: 'admin',
    },
  });

  assert.equal(result.status, 422);
  assert.ok(result.json.fields?.role);

  const saved = await pool.query(
    'SELECT id FROM users WHERE username = $1',
    [username],
  );

  assert.equal(saved.rows.length, 0);
});
test('edit profil tanpa token ditolak: 401', async () => {
  const result = await request('/api/auth/profile', {
    method: 'PATCH',
    body: {
      displayName: 'Nama Baru',
      username: `siswa${randomUUID().replaceAll('-', '').slice(0, 8)}`,
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});

test('siswa dapat memperbarui nama dan username', async () => {
  const usernameBaru = `siswa${randomUUID().replaceAll('-', '').slice(0, 8)}`;

  const result = await request('/api/auth/profile', {
    user: siswa,
    method: 'PATCH',
    body: {
      displayName: '  Nama    Siswa Baru  ',
      username: usernameBaru,
    },
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.displayName, 'Nama Siswa Baru');
  assert.equal(result.json.user.username, usernameBaru);
  assert.equal(result.json.user.role, 'siswa');
  assert.equal(result.json.user.hasAvatar, false);

  const saved = await pool.query(
    'SELECT display_name, username FROM users WHERE id = $1',
    [siswa.id],
  );

  assert.equal(saved.rows[0].display_name, 'Nama Siswa Baru');
  assert.equal(saved.rows[0].username, usernameBaru);

  siswa.username = usernameBaru;
});

test('username yang sudah digunakan ditolak: 409', async () => {
  const result = await request('/api/auth/profile', {
    user: siswa,
    method: 'PATCH',
    body: {
      displayName: 'Nama Tidak Berubah',
      username: usernameSiswaLain,
    },
  });

  assert.equal(result.status, 409);
  assert.equal(result.json.code, 'USERNAME_TAKEN');
  assert.ok(result.json.fields?.username);
});

test('data profil tidak valid ditolak: 422', async () => {
  const sebelumnya = await pool.query(
    'SELECT display_name, username FROM users WHERE id = $1',
    [siswa.id],
  );

  const result = await request('/api/auth/profile', {
    user: siswa,
    method: 'PATCH',
    body: {
      displayName: 'A',
      username: 'x!',
    },
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
  assert.ok(result.json.fields?.displayName);
  assert.ok(result.json.fields?.username);

  const sesudah = await pool.query(
    'SELECT display_name, username FROM users WHERE id = $1',
    [siswa.id],
  );

  assert.deepEqual(sesudah.rows[0], sebelumnya.rows[0]);
});

test('guru dapat memperbarui nama dan username', async () => {
  const usernameBaru = `guru${randomUUID().replaceAll('-', '').slice(0, 8)}`;

  const result = await request('/api/auth/profile', {
    user: guru,
    method: 'PATCH',
    body: {
      displayName: 'Nama Guru Baru',
      username: usernameBaru,
    },
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.displayName, 'Nama Guru Baru');
  assert.equal(result.json.user.username, usernameBaru);
  assert.equal(result.json.user.role, 'guru');

  const saved = await pool.query(
    'SELECT display_name, username, role FROM users WHERE id = $1',
    [guru.id],
  );

  assert.equal(saved.rows.length, 1);
  assert.equal(saved.rows[0].display_name, 'Nama Guru Baru');
  assert.equal(saved.rows[0].username, usernameBaru);
  assert.equal(saved.rows[0].role, 'guru');

  guru.username = usernameBaru;
});

test('password saat ini yang salah ditolak', async () => {
  const result = await request('/api/auth/password', {
    user: siswa,
    method: 'PATCH',
    body: {
      currentPassword: 'PasswordSalah123!',
      newPassword: passwordBaru,
    },
  });

  assert.equal(result.status, 400);
  assert.equal(result.json.code, 'INVALID_CURRENT_PASSWORD');
  assert.ok(result.json.fields?.currentPassword);
});

test('password baru yang tidak valid ditolak: 422', async () => {
  const result = await request('/api/auth/password', {
    user: siswa,
    method: 'PATCH',
    body: {
      currentPassword: passwordLama,
      newPassword: 'short',
    },
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
  assert.ok(result.json.fields?.newPassword);
});

test('password baru harus berbeda dari password saat ini', async () => {
  const result = await request('/api/auth/password', {
    user: siswa,
    method: 'PATCH',
    body: {
      currentPassword: passwordLama,
      newPassword: passwordLama,
    },
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
});

test('siswa dapat mengganti password dan login dengan password baru', async () => {
  const result = await request('/api/auth/password', {
    user: siswa,
    method: 'PATCH',
    body: {
      currentPassword: passwordLama,
      newPassword: passwordBaru,
    },
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.message, 'Password berhasil diperbarui.');

  const akunTerbaru = await pool.query(
    'SELECT username FROM users WHERE id = $1',
    [siswa.id],
  );
  const usernameAktif = akunTerbaru.rows[0].username;

  const loginBaru = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: usernameAktif,
      password: passwordBaru,
    },
  });

  assert.equal(loginBaru.status, 200);
  assert.ok(loginBaru.json.token);
  assert.equal(loginBaru.json.user.id, siswa.id);

  const loginLama = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: usernameAktif,
      password: passwordLama,
    },
  });

  assert.equal(loginLama.status, 401);
  assert.equal(loginLama.json.code, 'INVALID_CREDENTIALS');
});

test('guru dapat mengganti password dan login dengan password baru', async () => {
  const passwordGuruBaru = 'PasswordGuruBaru789!';

  const result = await request('/api/auth/password', {
    user: guru,
    method: 'PATCH',
    body: {
      currentPassword: passwordLama,
      newPassword: passwordGuruBaru,
    },
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.message, 'Password berhasil diperbarui.');

  const loginBaru = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: guru.username,
      password: passwordGuruBaru,
    },
  });

  assert.equal(loginBaru.status, 200);
  assert.ok(loginBaru.json.token);
  assert.equal(loginBaru.json.user.id, guru.id);
  assert.equal(loginBaru.json.user.role, 'guru');

  const loginLama = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: guru.username,
      password: passwordLama,
    },
  });

  assert.equal(loginLama.status, 401);
  assert.equal(loginLama.json.code, 'INVALID_CREDENTIALS');
});


test('siswa dapat login dengan username tanpa membedakan huruf besar dan kecil', async () => {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: siswa.username.toUpperCase(),
      password: passwordBaru,
    },
  });

  assert.equal(result.status, 200);
  assert.ok(result.json.token);
  assert.equal(result.json.user.id, siswa.id);
  assert.equal(result.json.user.role, 'siswa');
});

test('login dengan password salah ditolak: 401', async () => {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: siswa.username,
      password: 'PasswordSalah123!',
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_CREDENTIALS');
});

test('login dengan username yang tidak ditemukan ditolak: 401', async () => {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: {
      username: `tidakada${randomUUID().replaceAll('-', '').slice(0, 8)}`,
      password: passwordLama,
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_CREDENTIALS');
});

test('login dengan data kosong ditolak: 422', async () => {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: {},
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
  assert.ok(result.json.fields?.username);
  assert.ok(result.json.fields?.password);
});

test('registrasi dengan username yang sudah digunakan ditolak: 409', async () => {
  const result = await request('/api/auth/register', {
    method: 'POST',
    body: {
      displayName: 'Akun Duplikat',
      username: siswa.username,
      password: 'PasswordUji123!',
      role: 'siswa',
    },
  });

  assert.equal(result.status, 409);
  assert.equal(result.json.code, 'USERNAME_TAKEN');
});

test('siswa dapat mengambil identitas akun melalui endpoint me', async () => {
  const result = await request('/api/auth/me', {
    user: siswa,
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.id, siswa.id);
  assert.equal(result.json.user.role, 'siswa');
  assert.equal(result.json.user.username, siswa.username);
});

test('guru dapat mengambil identitas akun melalui endpoint me', async () => {
  const result = await request('/api/auth/me', {
    user: guru,
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.id, guru.id);
  assert.equal(result.json.user.role, 'guru');
  assert.equal(result.json.user.username, guru.username);
});

test('endpoint me tanpa token ditolak: 401', async () => {
  const result = await request('/api/auth/me');

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});

test('endpoint me dengan token tidak valid ditolak: 401', async () => {
  const response = await fetch(`${base}/api/auth/me`, {
    headers: {
      Authorization: 'Bearer token.tidak.valid',
    },
  });

  const result = await response.json();

  assert.equal(response.status, 401);
  assert.equal(result.code, 'INVALID_TOKEN');
});

test('ganti password tanpa token ditolak: 401', async () => {
  const result = await request('/api/auth/password', {
    method: 'PATCH',
    body: {
      currentPassword: passwordLama,
      newPassword: 'PasswordBaru789!',
    },
  });

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});
