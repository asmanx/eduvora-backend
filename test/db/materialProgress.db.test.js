import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';

import {
  addMember,
  assertTestDatabase,
  createClass,
  createMaterial,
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
let asing;
let classId;
let classLainId;
let materialId;
let materialKeduaId;
let startedAt;
let completedAt;

const token = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

async function request(path, options = {}) {
  const headers = {};

  if (options.user) {
    headers.Authorization = `Bearer ${token(options.user)}`;
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(base + path, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });

  return {
    status: response.status,
    json: response.status === 204 ? null : await response.json(),
  };
}

const classMaterials = () => `/api/classes/${classId}/materials`;
const detailEndpoint = (id = materialId) => `${classMaterials()}/${id}`;
const startEndpoint = (id = materialId) =>
  `${detailEndpoint(id)}/progress/start`;
const completeEndpoint = (id = materialId) =>
  `${detailEndpoint(id)}/progress/complete`;

before(async () => {
  await assertTestDatabase();

  guru = await createUser(pool, 'guru');
  guruLain = await createUser(pool, 'guru');
  siswa = await createUser(pool, 'siswa');
  asing = await createUser(pool, 'siswa');

  userIds.push(guru.id, guruLain.id, siswa.id, asing.id);

  classId = await createClass(pool, guru.id);
  classLainId = await createClass(pool, guruLain.id);

  await addMember(pool, classId, siswa.id);

  materialId = await createMaterial(pool, classId, guru.id);
  materialKeduaId = await createMaterial(pool, classId, guru.id);

  server = app.listen(0);
  await once(server, 'listening');

  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  try {
    await deleteUsers(pool, userIds);
  } finally {
    await pool.end();
  }
});

test('detail materi tanpa token ditolak dengan 401', async () => {
  const { status, json } = await request(detailEndpoint());

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('guru pengampu dapat melihat detail tanpa progres pribadi siswa', async () => {
  const { status, json } = await request(detailEndpoint(), { user: guru });

  assert.equal(status, 200);
  assert.equal(json.material.id, materialId);
  assert.equal(json.material.progress, null);
  assert.deepEqual(json.material.attachments, []);
});

test('siswa anggota melihat materi dengan status awal null', async () => {
  const { status, json } = await request(detailEndpoint(), { user: siswa });

  assert.equal(status, 200);
  assert.equal(json.material.id, materialId);
  assert.equal(json.material.progress, null);
});

test('siswa non-anggota tidak dapat melihat detail materi', async () => {
  const { status, json } = await request(detailEndpoint(), { user: asing });

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('daftar materi siswa menampilkan progres null sebelum mulai belajar', async () => {
  const { status, json } = await request(classMaterials(), { user: siswa });

  assert.equal(status, 200);

  const material = json.materials.find((item) => item.id === materialId);
  assert.ok(material);
  assert.equal(material.progress, null);
});

test('guru tidak dapat menjalankan endpoint mulai belajar', async () => {
  const { status, json } = await request(startEndpoint(), {
    method: 'POST',
    user: guru,
  });

  assert.equal(status, 403);
  assert.equal(json.code, 'FORBIDDEN');
});

test('siswa non-anggota tidak dapat memulai materi', async () => {
  const { status, json } = await request(startEndpoint(), {
    method: 'POST',
    user: asing,
  });

  assert.equal(status, 404);
  assert.equal(json.code, 'MATERIAL_NOT_FOUND');
});

test('siswa anggota dapat memulai materi dan mendapat status in_progress', async () => {
  const { status, json } = await request(startEndpoint(), {
    method: 'POST',
    user: siswa,
  });

  assert.equal(status, 200);
  assert.equal(json.progress.status, 'in_progress');
  assert.ok(json.progress.startedAt);
  assert.equal(json.progress.completedAt, null);

  startedAt = json.progress.startedAt;
});

test('memulai materi berulang kali tidak mengubah startedAt', async () => {
  const { status, json } = await request(startEndpoint(), {
    method: 'POST',
    user: siswa,
  });

  assert.equal(status, 200);
  assert.equal(json.progress.status, 'in_progress');
  assert.equal(json.progress.startedAt, startedAt);
});

test('daftar materi menampilkan progres in_progress milik siswa yang login', async () => {
  const { status, json } = await request(classMaterials(), { user: siswa });

  assert.equal(status, 200);

  const material = json.materials.find((item) => item.id === materialId);
  assert.equal(material.progress.status, 'in_progress');
  assert.equal(material.progress.startedAt, startedAt);
  assert.equal(material.progress.completedAt, null);
});

test('siswa dapat menandai materi selesai', async () => {
  const { status, json } = await request(completeEndpoint(), {
    method: 'PATCH',
    user: siswa,
  });

  assert.equal(status, 200);
  assert.equal(json.progress.status, 'completed');
  assert.equal(json.progress.startedAt, startedAt);
  assert.ok(json.progress.completedAt);

  completedAt = json.progress.completedAt;
});

test('menandai selesai berulang kali tidak mengubah completedAt', async () => {
  const { status, json } = await request(completeEndpoint(), {
    method: 'PATCH',
    user: siswa,
  });

  assert.equal(status, 200);
  assert.equal(json.progress.status, 'completed');
  assert.equal(json.progress.startedAt, startedAt);
  assert.equal(json.progress.completedAt, completedAt);
});

test('memulai ulang materi yang selesai tidak menurunkan statusnya', async () => {
  const { status, json } = await request(startEndpoint(), {
    method: 'POST',
    user: siswa,
  });

  assert.equal(status, 200);
  assert.equal(json.progress.status, 'completed');
  assert.equal(json.progress.startedAt, startedAt);
  assert.equal(json.progress.completedAt, completedAt);
});

test('detail materi menampilkan status completed setelah diselesaikan', async () => {
  const { status, json } = await request(detailEndpoint(), { user: siswa });

  assert.equal(status, 200);
  assert.equal(json.material.progress.status, 'completed');
  assert.equal(json.material.progress.startedAt, startedAt);
  assert.equal(json.material.progress.completedAt, completedAt);
});

test('materi dapat langsung ditandai selesai tanpa tahap mulai sebelumnya', async () => {
  const { status, json } = await request(completeEndpoint(materialKeduaId), {
    method: 'PATCH',
    user: siswa,
  });

  assert.equal(status, 200);
  assert.equal(json.progress.status, 'completed');
  assert.ok(json.progress.startedAt);
  assert.ok(json.progress.completedAt);
});

test('akses detail dengan kelas yang tidak dapat diakses ditolak', async () => {
  const path = `/api/classes/${classLainId}/materials/${materialId}`;
  const { status } = await request(path, { user: siswa });

  assert.equal(status, 404);
});