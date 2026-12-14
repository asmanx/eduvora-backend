import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';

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
let catatanSiswa;
let catatanSiswaLain;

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

  let json = null;

  if (response.status !== 204) {
    json = await response.json();
  }

  return {
    status: response.status,
    json,
  };
}

const endpoint = '/api/notes';

before(async () => {
  await assertTestDatabase();

  siswa = await createUser(pool, 'siswa');
  siswaLain = await createUser(pool, 'siswa');
  guru = await createUser(pool, 'guru');

  userIds.push(siswa.id, siswaLain.id, guru.id);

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

    const sisa = await pool.query(
      "SELECT count(*)::int AS n FROM users WHERE username LIKE 'tes\\_%'",
    );

    assert.equal(
      sisa.rows[0].n,
      0,
      'masih ada data pengguna tes yang tersisa',
    );
  } finally {
    await pool.end();
  }
});

test('tanpa token: 401 INVALID_TOKEN', async () => {
  const { status, json } = await request(endpoint);

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('guru ditolak mengakses catatan siswa: 403', async () => {
  const { status } = await request(endpoint, { user: guru });

  assert.equal(status, 403);
});

test('siswa dapat membuat catatan baru', async () => {
  const { status, json } = await request(endpoint, {
    method: 'POST',
    user: siswa,
    body: {
      title: '  Catatan Database  ',
      subject: '  Basis Data  ',
      content: '  Materi relasi dan tabel.  ',
    },
  });

  assert.equal(status, 201);
  assert.equal(json.note.title, 'Catatan Database');
  assert.equal(json.note.subject, 'Basis Data');
  assert.equal(json.note.content, 'Materi relasi dan tabel.');
  assert.equal(json.note.isPinned, false);
  assert.ok(json.note.id);

  catatanSiswa = json.note.id;
});

test('siswa lain dapat membuat catatan miliknya sendiri', async () => {
  const { status, json } = await request(endpoint, {
    method: 'POST',
    user: siswaLain,
    body: {
      title: 'Catatan Siswa Lain',
      subject: 'Pemrograman Web',
      content: 'Isi catatan pribadi.',
    },
  });

  assert.equal(status, 201);
  catatanSiswaLain = json.note.id;
});

test('daftar catatan hanya menampilkan milik siswa yang login', async () => {
  const pertama = await request(endpoint, { user: siswa });
  const kedua = await request(endpoint, { user: siswaLain });

  assert.equal(pertama.status, 200);
  assert.equal(kedua.status, 200);

  assert.equal(pertama.json.notes.length, 1);
  assert.equal(pertama.json.notes[0].id, catatanSiswa);

  assert.equal(kedua.json.notes.length, 1);
  assert.equal(kedua.json.notes[0].id, catatanSiswaLain);
});

test('siswa tidak dapat mengubah catatan siswa lain', async () => {
  const { status, json } = await request(
    `${endpoint}/${catatanSiswaLain}`,
    {
      method: 'PATCH',
      user: siswa,
      body: { title: 'Diubah orang lain' },
    },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'NOTE_NOT_FOUND');
});

test('siswa tidak dapat menghapus catatan siswa lain', async () => {
  const { status, json } = await request(
    `${endpoint}/${catatanSiswaLain}`,
    {
      method: 'DELETE',
      user: siswa,
    },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'NOTE_NOT_FOUND');
});

test('siswa dapat memperbarui judul, isi, dan mata pelajaran', async () => {
  const { status, json } = await request(
    `${endpoint}/${catatanSiswa}`,
    {
      method: 'PATCH',
      user: siswa,
      body: {
        title: 'Database Relasional',
        subject: 'Basis Data Lanjutan',
        content: 'Pembahasan normalisasi database.',
      },
    },
  );

  assert.equal(status, 200);
  assert.equal(json.note.title, 'Database Relasional');
  assert.equal(json.note.subject, 'Basis Data Lanjutan');
  assert.equal(json.note.content, 'Pembahasan normalisasi database.');
});

test('siswa dapat memasang pin pada catatan', async () => {
  const { status, json } = await request(
    `${endpoint}/${catatanSiswa}`,
    {
      method: 'PATCH',
      user: siswa,
      body: { isPinned: true },
    },
  );

  assert.equal(status, 200);
  assert.equal(json.note.isPinned, true);
});

test('catatan pinned muncul lebih dahulu', async () => {
  const dibuat = await request(endpoint, {
    method: 'POST',
    user: siswa,
    body: {
      title: 'Catatan Kedua',
      subject: 'UI/UX',
      content: 'Prinsip desain antarmuka.',
    },
  });

  assert.equal(dibuat.status, 201);

  const { json } = await request(endpoint, { user: siswa });

  assert.equal(json.notes.length, 2);
  assert.equal(json.notes[0].id, catatanSiswa);
  assert.equal(json.notes[0].isPinned, true);
});

test('siswa dapat melepas pin catatan', async () => {
  const { status, json } = await request(
    `${endpoint}/${catatanSiswa}`,
    {
      method: 'PATCH',
      user: siswa,
      body: { isPinned: false },
    },
  );

  assert.equal(status, 200);
  assert.equal(json.note.isPinned, false);
});

test('judul tidak valid ditolak dengan 422', async () => {
  const { status, json } = await request(endpoint, {
    method: 'POST',
    user: siswa,
    body: {
      title: 'A',
      subject: 'Basis Data',
      content: 'Isi catatan.',
    },
  });

  assert.equal(status, 422);
  assert.equal(json.code, 'VALIDATION_ERROR');
});

test('update tanpa field yang didukung ditolak dengan 422', async () => {
  const { status, json } = await request(
    `${endpoint}/${catatanSiswa}`,
    {
      method: 'PATCH',
      user: siswa,
      body: {},
    },
  );

  assert.equal(status, 422);
  assert.equal(json.code, 'VALIDATION_ERROR');
});

test('UUID tidak valid menghasilkan 404', async () => {
  const patch = await request(`${endpoint}/bukan-uuid`, {
    method: 'PATCH',
    user: siswa,
    body: { title: 'Judul Baru' },
  });

  const hapus = await request(`${endpoint}/bukan-uuid`, {
    method: 'DELETE',
    user: siswa,
  });

  assert.equal(patch.status, 404);
  assert.equal(patch.json.code, 'NOTE_NOT_FOUND');

  assert.equal(hapus.status, 404);
  assert.equal(hapus.json.code, 'NOTE_NOT_FOUND');
});

test('siswa dapat menghapus catatannya sendiri', async () => {
  const { status } = await request(
    `${endpoint}/${catatanSiswa}`,
    {
      method: 'DELETE',
      user: siswa,
    },
  );

  assert.equal(status, 204);
});

test('catatan yang dihapus tidak muncul lagi', async () => {
  const { status, json } = await request(endpoint, { user: siswa });

  assert.equal(status, 200);
  assert.equal(
    json.notes.some((note) => note.id === catatanSiswa),
    false,
  );
});

test('penghapusan catatan siswa tidak memengaruhi siswa lain', async () => {
  const { status, json } = await request(endpoint, {
    user: siswaLain,
  });

  assert.equal(status, 200);
  assert.equal(json.notes.length, 1);
  assert.equal(json.notes[0].id, catatanSiswaLain);
});