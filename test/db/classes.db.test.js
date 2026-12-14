import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';

import jwt from 'jsonwebtoken';

import {
  addMember,
  assertTestDatabase,
  createClass,
  createUser,
  deleteUsers,
  pool,
} from './helper.js';

const { app } = await import('../../src/app.js');
const { config } = await import('../../src/config.js');

const userIds = [];

let server;
let base;

let guru;
let guruLain;
let siswa;
let siswaLain;

let classId;
let classLainId;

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

  guru = await createUser(pool, 'guru');
  guruLain = await createUser(pool, 'guru');
  siswa = await createUser(pool, 'siswa');
  siswaLain = await createUser(pool, 'siswa');

  userIds.push(guru.id, guruLain.id, siswa.id, siswaLain.id);

  classId = await createClass(pool, guru.id);
  classLainId = await createClass(pool, guruLain.id);

  await pool.query(
    `UPDATE classes
     SET join_code = upper(join_code)
     WHERE id = ANY($1::uuid[])`,
    [[classId, classLainId]],
  );

  await addMember(pool, classId, siswa.id);

  server = app.listen(0);
  await once(server, 'listening');

  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }

    await deleteUsers(pool, userIds);
  } finally {
    await pool.end();
  }
});

test('daftar kelas tanpa token ditolak: 401', async () => {
  const result = await request('/api/classes');

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});

test('guru hanya melihat kelas yang diampunya dan memperoleh kode gabung', async () => {
  const result = await request('/api/classes', { user: guru });

  assert.equal(result.status, 200);
  assert.equal(result.json.classes.length, 1);
  assert.equal(result.json.classes[0].id, classId);
  assert.ok(result.json.classes[0].joinCode);
});

test('siswa hanya melihat kelas yang diikuti tanpa kode gabung', async () => {
  const result = await request('/api/classes', { user: siswa });

  assert.equal(result.status, 200);
  assert.equal(result.json.classes.length, 1);
  assert.equal(result.json.classes[0].id, classId);
  assert.equal('joinCode' in result.json.classes[0], false);
});

test('pengguna tanpa kelas mendapatkan daftar kosong', async () => {
  const result = await request('/api/classes', { user: siswaLain });

  assert.equal(result.status, 200);
  assert.deepEqual(result.json.classes, []);
});

test('guru dapat membuat kelas dan kode gabung dibuat otomatis', async () => {
  const result = await request('/api/classes', {
    user: guru,
    method: 'POST',
    body: {
      name: '  Basis    Data  ',
      description: ' Kelas pengujian ',
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.class.name, 'Basis Data');
  assert.equal(result.json.class.description, 'Kelas pengujian');
  assert.equal(result.json.class.memberCount, 0);
  assert.equal(result.json.class.teacherName, 'Tes guru');
  assert.match(result.json.class.joinCode, /^[A-HJ-NP-Z2-9]{8}$/);

  const saved = await pool.query(
    `SELECT name, description, join_code
     FROM classes
     WHERE id = $1 AND teacher_id = $2`,
    [result.json.class.id, guru.id],
  );

  assert.equal(saved.rows.length, 1);
  assert.equal(saved.rows[0].name, 'Basis Data');
  assert.equal(saved.rows[0].description, 'Kelas pengujian');
  assert.equal(saved.rows[0].join_code, result.json.class.joinCode);
});

test('guru dapat membuat kelas tanpa deskripsi', async () => {
  const result = await request('/api/classes', {
    user: guru,
    method: 'POST',
    body: { name: 'Pemrograman Web' },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.class.description, null);
});

test('siswa tidak boleh membuat kelas: 403', async () => {
  const result = await request('/api/classes', {
    user: siswa,
    method: 'POST',
    body: { name: 'Kelas Terlarang' },
  });

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('pembuatan kelas dengan nama tidak valid ditolak: 422', async () => {
  const result = await request('/api/classes', {
    user: guru,
    method: 'POST',
    body: { name: 'A' },
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
  assert.ok(result.json.fields?.name);
});

test('deskripsi kelas melebihi batas ditolak: 422', async () => {
  const result = await request('/api/classes', {
    user: guru,
    method: 'POST',
    body: {
      name: 'Kelas Valid',
      description: 'x'.repeat(201),
    },
  });

  assert.equal(result.status, 422);
  assert.ok(result.json.fields?.description);
});

test('siswa dapat bergabung menggunakan kode kelas: 201', async () => {
  const detail = await request(`/api/classes/${classLainId}`, {
    user: guruLain,
  });

  assert.equal(detail.status, 200);
  assert.ok(detail.json.class.joinCode);

  const result = await request('/api/classes/join', {
    user: siswaLain,
    method: 'POST',
    body: { joinCode: detail.json.class.joinCode.toLowerCase() },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.class.id, classLainId);
  assert.equal(result.json.class.memberCount, 1);
  assert.equal('joinCode' in result.json.class, false);

  const saved = await pool.query(
    'SELECT 1 FROM class_members WHERE class_id = $1 AND student_id = $2',
    [classLainId, siswaLain.id],
  );

  assert.equal(saved.rowCount, 1);
});

test('siswa yang sudah menjadi anggota ditolak: 409', async () => {
  const detail = await request(`/api/classes/${classId}`, {
    user: guru,
  });

  const result = await request('/api/classes/join', {
    user: siswa,
    method: 'POST',
    body: { joinCode: detail.json.class.joinCode },
  });

  assert.equal(result.status, 409);
  assert.equal(result.json.code, 'ALREADY_JOINED');
});

test('kode gabung yang tidak ditemukan ditolak: 404', async () => {
  const result = await request('/api/classes/join', {
    user: siswaLain,
    method: 'POST',
    body: { joinCode: 'ZZZZZZZZ' },
  });

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});

test('kode gabung kosong ditolak: 422', async () => {
  const result = await request('/api/classes/join', {
    user: siswaLain,
    method: 'POST',
    body: { joinCode: '   ' },
  });

  assert.equal(result.status, 422);
  assert.ok(result.json.fields?.joinCode);
});

test('guru tidak boleh bergabung menggunakan kode kelas: 403', async () => {
  const result = await request('/api/classes/join', {
    user: guruLain,
    method: 'POST',
    body: { joinCode: 'ABCDEFGH' },
  });

  assert.equal(result.status, 403);
});

test('guru pengampu melihat detail kelas beserta daftar siswa dan kode gabung', async () => {
  const result = await request(`/api/classes/${classId}`, {
    user: guru,
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.class.id, classId);
  assert.ok(result.json.class.joinCode);
  assert.equal(result.json.students.length, 1);
  assert.equal(result.json.students[0].id, siswa.id);
  assert.equal(result.json.students[0].displayName, 'Tes siswa');
});

test('siswa anggota dapat melihat detail kelas tanpa data daftar siswa', async () => {
  const result = await request(`/api/classes/${classId}`, {
    user: siswa,
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.class.id, classId);
  assert.equal('joinCode' in result.json.class, false);
  assert.equal('students' in result.json, false);
});

test('siswa non-anggota tidak dapat melihat detail kelas: 404', async () => {
  const result = await request(`/api/classes/${classId}`, {
    user: siswaLain,
  });

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});

test('guru lain tidak dapat melihat detail kelas: 404', async () => {
  const result = await request(`/api/classes/${classId}`, {
    user: guruLain,
  });

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});

test('UUID kelas tidak valid ditolak: 404', async () => {
  const result = await request('/api/classes/bukan-uuid', {
    user: guru,
  });

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});