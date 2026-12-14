import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { readdir } from 'node:fs/promises';

import jwt from 'jsonwebtoken';

import {
  assertTestDatabase,
  createUser,
  deleteUsers,
  pool,
} from './helper.js';

const { app } = await import('../../src/app.js');
const { config } = await import('../../src/config.js');
const { storage } = await import('../../src/storage/index.js');

const userIds = [];

let server;
let base;
let siswa;
let guru;

const token = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

// Gambar PNG 1x1 dan JPEG kecil untuk fixture pengujian.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AR//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AR//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Al//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IT//2Q==',
  'base64',
);

function buatForm(bytes = png, mime = 'image/png', name = 'avatar.png', field = 'avatar') {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type: mime }), name);
  return form;
}

async function upload({ user, form } = {}) {
  const res = await fetch(`${base}/api/auth/avatar`, {
    method: 'POST',
    headers: user
      ? { Authorization: `Bearer ${token(user)}` }
      : {},
    body: form ?? buatForm(),
  });

  return {
    status: res.status,
    json: await res.json(),
  };
}

async function download({ user } = {}) {
  const res = await fetch(`${base}/api/auth/avatar`, {
    headers: user
      ? { Authorization: `Bearer ${token(user)}` }
      : {},
  });

  return {
    status: res.status,
    headers: res.headers,
    body: Buffer.from(await res.arrayBuffer()),
  };
}

async function daftarStorage() {
  try {
    return new Set(await readdir(config.uploadDir));
  } catch (err) {
    if (err.code === 'ENOENT') return new Set();
    throw err;
  }
}

before(async () => {
  await assertTestDatabase();

  siswa = await createUser(pool, 'siswa');
  guru = await createUser(pool, 'guru');

  userIds.push(siswa.id, guru.id);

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
    const { rows } = await pool.query(
      `SELECT avatar_key
       FROM users
       WHERE id = ANY($1::uuid[])
         AND avatar_key IS NOT NULL`,
      [userIds],
    );

    await Promise.allSettled(
      rows.map((row) => storage.remove(row.avatar_key)),
    );

    await deleteUsers(pool, userIds);
  }

  await pool.end();
});

test('akun siswa yang belum memiliki avatar mendapat 404', async () => {
  const result = await download({ user: siswa });

  assert.equal(result.status, 404);
  assert.ok(result.headers.get('content-type')?.startsWith('application/json'));
});

test('upload tanpa token ditolak: 401', async () => {
  const result = await upload();

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});

test('guru dapat mengunggah PNG dan metadata avatarnya tersimpan', async () => {
  const result = await upload({ user: guru });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.hasAvatar, true);
  assert.equal(result.json.user.id, guru.id);
  assert.equal(result.json.user.role, 'guru');
  assert.equal('avatar_key' in result.json.user, false);
  assert.equal('avatar_mime' in result.json.user, false);

  const { rows } = await pool.query(
    `SELECT avatar_key, avatar_mime
     FROM users
     WHERE id = $1`,
    [guru.id],
  );

  assert.equal(rows.length, 1);
  assert.ok(rows[0].avatar_key);
  assert.equal(rows[0].avatar_mime, 'image/png');

  assert.ok(
    await storage.open(rows[0].avatar_key),
    'file avatar guru harus tersimpan secara fisik',
  );
});

test('siswa dapat mengunggah PNG dan metadata tersimpan', async () => {
  const result = await upload({ user: siswa });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.hasAvatar, true);
  assert.ok(result.json.user.id);

  assert.equal('avatar_key' in result.json.user, false);
  assert.equal('avatar_mime' in result.json.user, false);

  const { rows } = await pool.query(
    `SELECT avatar_key, avatar_mime
     FROM users
     WHERE id = $1`,
    [siswa.id],
  );

  assert.equal(rows.length, 1);
  assert.ok(rows[0].avatar_key);
  assert.equal(rows[0].avatar_mime, 'image/png');

  const opened = await storage.open(rows[0].avatar_key);

  assert.ok(opened, 'file PNG harus tersimpan secara fisik');

  const resultDownload = await download({ user: siswa });

  assert.equal(resultDownload.status, 200);
  assert.equal(resultDownload.headers.get('content-type'), 'image/png');
  assert.equal(resultDownload.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(resultDownload.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(resultDownload.body, png);
});

test('upload JPEG mengganti avatar lama dan membersihkan file sebelumnya', async () => {
  const sebelumnya = await pool.query(
    'SELECT avatar_key FROM users WHERE id = $1',
    [siswa.id],
  );

  const oldKey = sebelumnya.rows[0].avatar_key;
  assert.ok(oldKey);

  const result = await upload({
    user: siswa,
    form: buatForm(jpeg, 'image/jpeg', 'avatar.jpg'),
  });

  assert.equal(result.status, 200);
  assert.equal(result.json.user.hasAvatar, true);

  const sesudah = await pool.query(
    `SELECT avatar_key, avatar_mime
     FROM users
     WHERE id = $1`,
    [siswa.id],
  );

  assert.equal(sesudah.rows[0].avatar_mime, 'image/jpeg');
  assert.notEqual(sesudah.rows[0].avatar_key, oldKey);

  assert.equal(
    await storage.open(oldKey),
    null,
    'file avatar lama harus sudah dibersihkan',
  );

  const resultDownload = await download({ user: siswa });

  assert.equal(resultDownload.status, 200);
  assert.equal(resultDownload.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(resultDownload.body, jpeg);
});

test('format selain JPG dan PNG ditolak tanpa mengubah avatar lama', async () => {
  const sebelum = await pool.query(
    'SELECT avatar_key, avatar_mime FROM users WHERE id = $1',
    [siswa.id],
  );

  const storageSebelum = await daftarStorage();

  const result = await upload({
    user: siswa,
    form: buatForm(
      Buffer.from('<svg></svg>'),
      'image/svg+xml',
      'avatar.svg',
    ),
  });

  assert.equal(result.status, 415);

  const sesudah = await pool.query(
    'SELECT avatar_key, avatar_mime FROM users WHERE id = $1',
    [siswa.id],
  );

  assert.deepEqual(sesudah.rows[0], sebelum.rows[0]);
  assert.deepEqual(await daftarStorage(), storageSebelum);
});

test('foto lebih dari 5 MB ditolak tanpa mengubah avatar lama', async () => {
  const sebelum = await pool.query(
    'SELECT avatar_key, avatar_mime FROM users WHERE id = $1',
    [siswa.id],
  );

  const storageSebelum = await daftarStorage();

  const terlaluBesar = Buffer.alloc(5 * 1024 * 1024 + 1);
  png.copy(terlaluBesar, 0);

  const result = await upload({
    user: siswa,
    form: buatForm(terlaluBesar),
  });

  assert.equal(result.status, 413);
  assert.equal(result.json.code, 'FILE_TOO_LARGE');

  const sesudah = await pool.query(
    'SELECT avatar_key, avatar_mime FROM users WHERE id = $1',
    [siswa.id],
  );

  assert.deepEqual(sesudah.rows[0], sebelum.rows[0]);
  assert.deepEqual(await daftarStorage(), storageSebelum);
});

test('field upload yang salah ditolak', async () => {
  const storageSebelum = await daftarStorage();

  const result = await upload({
    user: siswa,
    form: buatForm(png, 'image/png', 'avatar.png', 'files'),
  });

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
  assert.deepEqual(await daftarStorage(), storageSebelum);
});

test('pengambilan avatar tanpa token ditolak: 401', async () => {
  const result = await download();

  assert.equal(result.status, 401);
});

test('guru mengambil avatar miliknya sendiri, bukan avatar siswa', async () => {
  const result = await download({ user: guru });

  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'image/png');
  assert.deepEqual(result.body, png);
});
