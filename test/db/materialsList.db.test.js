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
let materialLama;
let materialBaru;

const token = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

async function get(path, user) {
  const res = await fetch(base + path, {
    headers: user
      ? { Authorization: `Bearer ${token(user)}` }
      : {},
  });

  return {
    status: res.status,
    json: await res.json(),
  };
}

const endpoint = () => `/api/classes/${classId}/materials`;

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

  materialLama = await createMaterial(pool, classId, guru.id);
  materialBaru = await createMaterial(pool, classId, guru.id);

  await pool.query(
    `INSERT INTO material_attachments
      (material_id, kind, name, url)
     VALUES ($1, 'link', 'Referensi Tes', 'https://example.com')`,
    [materialBaru],
  );

  await pool.query(
    `INSERT INTO material_attachments
      (material_id, kind, name, storage_key, mime_type, size_bytes)
     VALUES ($1, 'file', 'Dokumen Tes.pdf', 'test-storage-key', 'application/pdf', 123)`,
    [materialBaru],
  );

  server = app.listen(0);
  await once(server, 'listening');

  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.closeAllConnections();
  server?.close();

  await deleteUsers(pool, userIds);
  await pool.end();
});

test('tanpa token: 401 INVALID_TOKEN', async () => {
  const { status, json } = await get(endpoint());

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('guru pengampu dapat melihat daftar materi', async () => {
  const { status, json } = await get(endpoint(), guru);

  assert.equal(status, 200);
  assert.ok(Array.isArray(json.materials));
  assert.equal(json.materials.length, 2);
});

test('siswa anggota dapat melihat daftar materi', async () => {
  const { status, json } = await get(endpoint(), siswa);

  assert.equal(status, 200);
  assert.equal(json.materials.length, 2);
});

test('siswa non-anggota mendapat 404 CLASS_NOT_FOUND', async () => {
  const { status, json } = await get(endpoint(), asing);

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('guru kelas lain mendapat 404 CLASS_NOT_FOUND', async () => {
  const { status, json } = await get(endpoint(), guruLain);

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('UUID kelas tidak valid mendapat 404 CLASS_NOT_FOUND', async () => {
  const { status, json } = await get('/api/classes/bukan-uuid/materials', guru);

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('materi terbaru muncul lebih dahulu', async () => {
  const { json } = await get(endpoint(), guru);

  assert.equal(json.materials[0].id, materialBaru);
  assert.equal(json.materials[1].id, materialLama);
});

test('materi tanpa lampiran tetap ditampilkan', async () => {
  const { json } = await get(endpoint(), guru);
  const material = json.materials.find((item) => item.id === materialLama);

  assert.ok(material);
  assert.deepEqual(material.attachments, []);
});

test('lampiran link dan file disertakan tanpa storage_key', async () => {
  const { json } = await get(endpoint(), guru);
  const material = json.materials.find((item) => item.id === materialBaru);

  assert.equal(material.attachments.length, 2);

  const link = material.attachments.find((item) => item.kind === 'link');
  const file = material.attachments.find((item) => item.kind === 'file');

  assert.equal(link.url, 'https://example.com');
  assert.equal(file.mimeType, 'application/pdf');
  assert.equal(file.sizeBytes, 123);

  assert.ok(!JSON.stringify(json).includes('storage_key'));
  assert.ok(!JSON.stringify(json).includes('test-storage-key'));
});
