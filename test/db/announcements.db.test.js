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

let announcementId;
let announcementMilikGuruLain;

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

const endpoint = (id = classId) =>
  `/api/classes/${id}/announcements`;

before(async () => {
  await assertTestDatabase();

  guru = await createUser(pool, 'guru');
  guruLain = await createUser(pool, 'guru');
  siswa = await createUser(pool, 'siswa');
  siswaLain = await createUser(pool, 'siswa');

  userIds.push(guru.id, guruLain.id, siswa.id, siswaLain.id);

  classId = await createClass(pool, guru.id);
  classLainId = await createClass(pool, guruLain.id);

  await addMember(pool, classId, siswa.id);

  const first = await pool.query(
    `INSERT INTO class_announcements
       (class_id, author_id, title, body, created_at)
     VALUES ($1, $2, $3, $4, now() - interval '2 minutes')
     RETURNING id`,
    [classId, guru.id, 'Pengumuman Lama', 'Isi pengumuman lama.'],
  );

  announcementId = first.rows[0].id;

  const second = await pool.query(
    `INSERT INTO class_announcements
       (class_id, author_id, title, body, created_at)
     VALUES ($1, $2, $3, $4, now() - interval '1 minute')
     RETURNING id`,
    [classId, guruLain.id, 'Pengumuman Guru Lain', 'Isi dari guru lain.'],
  );

  announcementMilikGuruLain = second.rows[0].id;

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

test('daftar pengumuman tanpa token ditolak: 401', async () => {
  const result = await request(endpoint());

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});

test('guru pengampu dapat melihat seluruh pengumuman kelas', async () => {
  const result = await request(endpoint(), { user: guru });

  assert.equal(result.status, 200);
  assert.equal(result.json.announcements.length, 2);

  assert.ok(
    result.json.announcements.every(
      (item) => item.classId === classId,
    ),
  );
});

test('siswa anggota dapat melihat pengumuman kelas', async () => {
  const result = await request(endpoint(), { user: siswa });

  assert.equal(result.status, 200);
  assert.equal(result.json.announcements.length, 2);

  assert.ok(
    result.json.announcements.every(
      (item) => item.classId === classId,
    ),
  );

  assert.ok(
    result.json.announcements.every((item) => item.isMine === false),
  );
});

test('daftar pengumuman diurutkan dari yang terbaru', async () => {
  const result = await request(endpoint(), { user: guru });

  assert.equal(result.status, 200);
  assert.equal(
    result.json.announcements[0].id,
    announcementMilikGuruLain,
  );
  assert.equal(
    result.json.announcements[1].id,
    announcementId,
  );
});

test('penanda isMine sesuai dengan pembuat pengumuman', async () => {
  const result = await request(endpoint(), { user: guru });

  const milikSendiri = result.json.announcements.find(
    (item) => item.id === announcementId,
  );

  const milikGuruLain = result.json.announcements.find(
    (item) => item.id === announcementMilikGuruLain,
  );

  assert.equal(milikSendiri.isMine, true);
  assert.equal(milikGuruLain.isMine, false);
});

test('siswa non-anggota tidak dapat melihat pengumuman: 404', async () => {
  const result = await request(endpoint(), { user: siswaLain });

  assert.equal(result.status, 404);
});

test('guru lain tidak dapat melihat pengumuman kelas: 404', async () => {
  const result = await request(endpoint(), { user: guruLain });

  assert.equal(result.status, 404);
});

test('guru pengampu dapat membuat pengumuman', async () => {
  const result = await request(endpoint(), {
    user: guru,
    method: 'POST',
    body: {
      title: '  Jadwal   Ujian  ',
      body: 'Ujian dilaksanakan pada minggu depan.',
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.announcement.title, 'Jadwal Ujian');
  assert.equal(
    result.json.announcement.body,
    'Ujian dilaksanakan pada minggu depan.',
  );
  assert.equal(result.json.announcement.classId, classId);
  assert.equal(result.json.announcement.authorId, guru.id);
  assert.equal(result.json.announcement.authorName, 'Tes guru');
  assert.equal(result.json.announcement.isMine, true);

  const saved = await pool.query(
    `SELECT class_id, author_id, title, body
     FROM class_announcements
     WHERE id = $1`,
    [result.json.announcement.id],
  );

  assert.equal(saved.rows.length, 1);
  assert.equal(saved.rows[0].class_id, classId);
  assert.equal(saved.rows[0].author_id, guru.id);
  assert.equal(saved.rows[0].title, 'Jadwal Ujian');
  assert.equal(
    saved.rows[0].body,
    'Ujian dilaksanakan pada minggu depan.',
  );
});

test('siswa anggota tidak boleh membuat pengumuman: 403', async () => {
  const result = await request(endpoint(), {
    user: siswa,
    method: 'POST',
    body: { title: 'Info', body: 'Isi pengumuman.' },
  });

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('siswa non-anggota tidak boleh membuat pengumuman: 404', async () => {
  const result = await request(endpoint(), {
    user: siswaLain,
    method: 'POST',
    body: { title: 'Info', body: 'Isi pengumuman.' },
  });

  assert.equal(result.status, 404);
});

test('guru lain tidak boleh membuat pengumuman di kelas orang lain: 404', async () => {
  const result = await request(endpoint(), {
    user: guruLain,
    method: 'POST',
    body: { title: 'Info', body: 'Isi pengumuman.' },
  });

  assert.equal(result.status, 404);
});

test('judul pengumuman tidak valid ditolak: 422', async () => {
  const result = await request(endpoint(), {
    user: guru,
    method: 'POST',
    body: { title: 'A', body: 'Isi pengumuman.' },
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
  assert.ok(result.json.fields?.title);
});

test('isi pengumuman kosong ditolak: 422', async () => {
  const result = await request(endpoint(), {
    user: guru,
    method: 'POST',
    body: { title: 'Informasi', body: '   ' },
  });

  assert.equal(result.status, 422);
  assert.ok(result.json.fields?.body);
});

test('isi pengumuman melebihi 5000 karakter ditolak: 422', async () => {
  const result = await request(endpoint(), {
    user: guru,
    method: 'POST',
    body: { title: 'Informasi', body: 'x'.repeat(5001) },
  });

  assert.equal(result.status, 422);
  assert.ok(result.json.fields?.body);
});

test('guru dapat mengubah pengumuman miliknya', async () => {
  const result = await request(
    `${endpoint()}/${announcementId}`,
    {
      user: guru,
      method: 'PATCH',
      body: {
        title: 'Informasi Diperbarui',
        body: 'Isi pengumuman sudah diperbarui.',
      },
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.announcement.id, announcementId);
  assert.equal(result.json.announcement.title, 'Informasi Diperbarui');
  assert.equal(
    result.json.announcement.body,
    'Isi pengumuman sudah diperbarui.',
  );
  assert.equal(result.json.announcement.isMine, true);

  const saved = await pool.query(
    'SELECT title, body FROM class_announcements WHERE id = $1',
    [announcementId],
  );

  assert.equal(saved.rows[0].title, 'Informasi Diperbarui');
  assert.equal(saved.rows[0].body, 'Isi pengumuman sudah diperbarui.');
});

test('guru tidak dapat mengubah pengumuman milik guru lain: 404', async () => {
  const result = await request(
    `${endpoint()}/${announcementMilikGuruLain}`,
    {
      user: guru,
      method: 'PATCH',
      body: {
        title: 'Perubahan Tidak Sah',
        body: 'Isi tidak boleh berubah.',
      },
    },
  );

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'ANNOUNCEMENT_NOT_FOUND');

  const saved = await pool.query(
    'SELECT title FROM class_announcements WHERE id = $1',
    [announcementMilikGuruLain],
  );

  assert.equal(saved.rows[0].title, 'Pengumuman Guru Lain');
});

test('siswa tidak boleh mengubah pengumuman: 403', async () => {
  const result = await request(
    `${endpoint()}/${announcementId}`,
    {
      user: siswa,
      method: 'PATCH',
      body: {
        title: 'Perubahan Siswa',
        body: 'Isi perubahan.',
      },
    },
  );

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('UUID pengumuman tidak valid ditolak: 404', async () => {
  const result = await request(
    `${endpoint()}/bukan-uuid`,
    {
      user: guru,
      method: 'PATCH',
      body: {
        title: 'Informasi',
        body: 'Isi pengumuman.',
      },
    },
  );

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'ANNOUNCEMENT_NOT_FOUND');
});

test('guru dapat menghapus pengumuman miliknya', async () => {
  const result = await request(
    `${endpoint()}/${announcementId}`,
    {
      user: guru,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.message, 'Pengumuman berhasil dihapus.');

  const saved = await pool.query(
    'SELECT id FROM class_announcements WHERE id = $1',
    [announcementId],
  );

  assert.equal(saved.rows.length, 0);
});

test('guru tidak dapat menghapus pengumuman milik guru lain: 404', async () => {
  const result = await request(
    `${endpoint()}/${announcementMilikGuruLain}`,
    {
      user: guru,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'ANNOUNCEMENT_NOT_FOUND');

  const saved = await pool.query(
    'SELECT id FROM class_announcements WHERE id = $1',
    [announcementMilikGuruLain],
  );

  assert.equal(saved.rows.length, 1);
});

test('siswa tidak boleh menghapus pengumuman: 403', async () => {
  const result = await request(
    `${endpoint()}/${announcementMilikGuruLain}`,
    {
      user: siswa,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('guru lain tidak dapat menghapus pengumuman kelas orang lain: 404', async () => {
  const result = await request(
    `${endpoint(classId)}/${announcementMilikGuruLain}`,
    {
      user: guruLain,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 404);
});