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
let flashcardSiswa;
let flashcardSiswaLain;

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

  return { status: response.status, json };
}

const endpoint = '/api/flashcards';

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

test('guru ditolak mengakses flashcard siswa: 403', async () => {
  const { status } = await request(endpoint, { user: guru });

  assert.equal(status, 403);
});

test('siswa dapat membuat flashcard baru', async () => {
  const { status, json } = await request(endpoint, {
    method: 'POST',
    user: siswa,
    body: {
      question: '  Apa fungsi primary key?  ',
      answer: '  Mengidentifikasi baris secara unik.  ',
      subject: '  Basis Data  ',
    },
  });

  assert.equal(status, 201);
  assert.equal(json.flashcard.question, 'Apa fungsi primary key?');
  assert.equal(
    json.flashcard.answer,
    'Mengidentifikasi baris secara unik.',
  );
  assert.equal(json.flashcard.subject, 'Basis Data');
  assert.ok(json.flashcard.id);
  assert.equal(Object.hasOwn(json.flashcard, 'student_id'), false);

  flashcardSiswa = json.flashcard.id;
});

test('siswa lain dapat membuat flashcard miliknya sendiri', async () => {
  const { status, json } = await request(endpoint, {
    method: 'POST',
    user: siswaLain,
    body: {
      question: 'Apa itu HTML?',
      answer: 'Bahasa markup untuk menyusun struktur halaman web.',
      subject: 'Pemrograman Web',
    },
  });

  assert.equal(status, 201);
  flashcardSiswaLain = json.flashcard.id;
});

test('daftar flashcard hanya menampilkan milik siswa yang login', async () => {
  const pertama = await request(endpoint, { user: siswa });
  const kedua = await request(endpoint, { user: siswaLain });

  assert.equal(pertama.status, 200);
  assert.equal(kedua.status, 200);

  assert.equal(pertama.json.flashcards.length, 1);
  assert.equal(pertama.json.flashcards[0].id, flashcardSiswa);

  assert.equal(kedua.json.flashcards.length, 1);
  assert.equal(kedua.json.flashcards[0].id, flashcardSiswaLain);
});

test('siswa tidak dapat mengubah flashcard siswa lain', async () => {
  const { status, json } = await request(
    `${endpoint}/${flashcardSiswaLain}`,
    {
      method: 'PATCH',
      user: siswa,
      body: { question: 'Pertanyaan yang diubah orang lain?' },
    },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'FLASHCARD_NOT_FOUND');
});

test('siswa tidak dapat menghapus flashcard siswa lain', async () => {
  const { status, json } = await request(
    `${endpoint}/${flashcardSiswaLain}`,
    {
      method: 'DELETE',
      user: siswa,
    },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'FLASHCARD_NOT_FOUND');
});

test('siswa dapat memperbarui pertanyaan, jawaban, dan subject', async () => {
  const { status, json } = await request(
    `${endpoint}/${flashcardSiswa}`,
    {
      method: 'PATCH',
      user: siswa,
      body: {
        question: 'Apa itu foreign key?',
        answer: 'Kolom yang merujuk primary key tabel lain.',
        subject: 'Basis Data Lanjutan',
      },
    },
  );

  assert.equal(status, 200);
  assert.equal(json.flashcard.question, 'Apa itu foreign key?');
  assert.equal(
    json.flashcard.answer,
    'Kolom yang merujuk primary key tabel lain.',
  );
  assert.equal(json.flashcard.subject, 'Basis Data Lanjutan');
});

test('update tanpa field yang didukung ditolak dengan 422', async () => {
  const { status, json } = await request(
    `${endpoint}/${flashcardSiswa}`,
    {
      method: 'PATCH',
      user: siswa,
      body: {},
    },
  );

  assert.equal(status, 422);
  assert.equal(json.code, 'VALIDATION_ERROR');
});

test('data create tidak valid ditolak dengan 422', async () => {
  const { status, json } = await request(endpoint, {
    method: 'POST',
    user: siswa,
    body: {
      question: 'A',
      answer: 'Jawaban',
      subject: 'Basis Data',
    },
  });

  assert.equal(status, 422);
  assert.equal(json.code, 'VALIDATION_ERROR');
});

test('UUID tidak valid menghasilkan 404', async () => {
  const patch = await request(`${endpoint}/bukan-uuid`, {
    method: 'PATCH',
    user: siswa,
    body: { question: 'Pertanyaan baru?' },
  });

  const hapus = await request(`${endpoint}/bukan-uuid`, {
    method: 'DELETE',
    user: siswa,
  });

  assert.equal(patch.status, 404);
  assert.equal(patch.json.code, 'FLASHCARD_NOT_FOUND');

  assert.equal(hapus.status, 404);
  assert.equal(hapus.json.code, 'FLASHCARD_NOT_FOUND');
});

test('siswa dapat menghapus flashcard miliknya sendiri', async () => {
  const { status } = await request(
    `${endpoint}/${flashcardSiswa}`,
    {
      method: 'DELETE',
      user: siswa,
    },
  );

  assert.equal(status, 204);
});

test('flashcard yang dihapus tidak muncul lagi', async () => {
  const { status, json } = await request(endpoint, { user: siswa });

  assert.equal(status, 200);
  assert.equal(
    json.flashcards.some((item) => item.id === flashcardSiswa),
    false,
  );
});

test('penghapusan flashcard siswa tidak memengaruhi siswa lain', async () => {
  const { status, json } = await request(endpoint, {
    user: siswaLain,
  });

  assert.equal(status, 200);
  assert.equal(json.flashcards.length, 1);
  assert.equal(json.flashcards[0].id, flashcardSiswaLain);
});