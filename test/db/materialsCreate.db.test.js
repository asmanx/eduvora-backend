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

// helper.js sudah selesai dimuat (memaksa DB_NAME=eduvora_test) sebelum baris ini.
const { app } = await import('../../src/app.js');
const { config } = await import('../../src/config.js');

const EMOJI = '\u{1F600}';
const userIds = [];
let server;
let base;
let guru;
let guruLain;
let siswa;
let asing;
let classId;

const token = (u) =>
  jwt.sign({ sub: u.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

async function post(path, { user, body } = {}) {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(user ? { Authorization: `Bearer ${token(user)}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: await res.json() };
}

const jumlahMateri = async () =>
  Number(
    (
      await pool.query('SELECT count(*) FROM materials WHERE class_id = $1', [
        classId,
      ])
    ).rows[0].count,
  );

// Menjalankan fn lalu memastikan jumlah materi pada kelas tes tidak berubah.
async function tanpaPerubahan(fn) {
  const sebelum = await jumlahMateri();
  await fn();
  assert.equal(await jumlahMateri(), sebelum, 'jumlah materi berubah');
}

before(async () => {
  await assertTestDatabase();
  guru = await createUser(pool, 'guru');
  guruLain = await createUser(pool, 'guru');
  siswa = await createUser(pool, 'siswa');
  asing = await createUser(pool, 'siswa');
  userIds.push(guru.id, guruLain.id, siswa.id, asing.id);
  classId = await createClass(pool, guru.id);
  await addMember(pool, classId, siswa.id);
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

const url = () => `/api/classes/${classId}/materials`;

test('guru pengampu membuat materi dengan dua link: 201', async () => {
  const { status, json } = await post(url(), {
    user: guru,
    body: {
      title: '  Bab   1  ',
      body: 'Pengantar',
      links: [
        { url: 'https://example.com/a', name: 'Contoh A' },
        { url: 'https://www.youtube.com/watch?v=abc123' },
      ],
    },
  });
  assert.equal(status, 201);
  const m = json.material;
  assert.equal(m.title, 'Bab 1');
  assert.equal(m.body, 'Pengantar');
  assert.equal(m.classId, classId);
  assert.equal(m.authorId, guru.id);
  assert.deepEqual(
    m.attachments.map((a) => [a.kind, a.name, a.url]),
    [
      ['link', 'Contoh A', 'https://example.com/a'],
      ['link', 'www.youtube.com', 'https://www.youtube.com/watch?v=abc123'],
    ],
  );
  assert.ok(!JSON.stringify(json).includes('storage'), 'storage bocor');
  const { rows } = await pool.query(
    'SELECT count(*)::int AS n FROM material_attachments WHERE material_id = $1',
    [m.id],
  );
  assert.equal(rows[0].n, 2);
});

test('judul dua emoji diterima dari ujung ke ujung', async () => {
  const { status, json } = await post(url(), {
    user: guru,
    body: { title: EMOJI.repeat(2) },
  });
  assert.equal(status, 201);
  assert.equal(json.material.title, EMOJI.repeat(2));
  assert.deepEqual(json.material.attachments, []);
});

test('tanpa token: 401 INVALID_TOKEN', async () => {
  const { status, json } = await post(url(), { body: { title: 'Bab 1' } });
  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('siswa anggota: 403 FORBIDDEN dan tidak ada materi dibuat', async () => {
  await tanpaPerubahan(async () => {
    const { status, json } = await post(url(), {
      user: siswa,
      body: { title: 'Bab 1' },
    });
    assert.equal(status, 403);
    assert.equal(json.code, 'FORBIDDEN');
  });
});

test('siswa anggota dengan body tidak valid tetap 403, bukan 422', async () => {
  const { status, json } = await post(url(), {
    user: siswa,
    body: { title: 'a' },
  });
  assert.equal(status, 403);
  assert.equal(json.code, 'FORBIDDEN');
});

test('siswa non-anggota: 404 CLASS_NOT_FOUND', async () => {
  await tanpaPerubahan(async () => {
    const { status, json } = await post(url(), {
      user: asing,
      body: { title: 'Bab 1' },
    });
    assert.equal(status, 404);
    assert.equal(json.code, 'CLASS_NOT_FOUND');
  });
});

test('guru lain yang bukan pengampu: 404 CLASS_NOT_FOUND', async () => {
  await tanpaPerubahan(async () => {
    const { status, json } = await post(url(), {
      user: guruLain,
      body: { title: 'Bab 1' },
    });
    assert.equal(status, 404);
    assert.equal(json.code, 'CLASS_NOT_FOUND');
  });
});

test('UUID kelas tidak valid: 404 CLASS_NOT_FOUND', async () => {
  const { status, json } = await post('/api/classes/bukan-uuid/materials', {
    user: guru,
    body: { title: 'Bab 1' },
  });
  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('judul 1 karakter: 422 pada field title dan tidak ada materi dibuat', async () => {
  await tanpaPerubahan(async () => {
    const { status, json } = await post(url(), {
      user: guru,
      body: { title: EMOJI },
    });
    assert.equal(status, 422);
    assert.equal(json.code, 'VALIDATION_ERROR');
    assert.equal(typeof json.fields?.title, 'string');
  });
});

test('link tidak valid: 422 pada field links dan tidak ada materi dibuat', async () => {
  await tanpaPerubahan(async () => {
    const { status, json } = await post(url(), {
      user: guru,
      body: { title: 'Bab 1', links: [{ url: 'javascript:alert(1)' }] },
    });
    assert.equal(status, 422);
    assert.equal(typeof json.fields?.links, 'string');
  });
});
// Membuktikan materi dan lampiran pertama ikut dibatalkan
// ketika insert lampiran kedua gagal di tengah transaksi.
test('rollback: kegagalan lampiran kedua membatalkan seluruh materi', async () => {
  await assertTestDatabase();

  const triggerName = 'test_force_material_attachment_failure';
  const functionName = 'test_force_material_attachment_failure_fn';

  const hitungData = async () => {
    const { rows } = await pool.query(
      `SELECT
        (SELECT count(*)::int
         FROM materials
         WHERE class_id = $1) AS materials,
        (SELECT count(*)::int
         FROM material_attachments a
         JOIN materials m ON m.id = a.material_id
         WHERE m.class_id = $1) AS attachments`,
      [classId],
    );
    return rows[0];
  };

  try {
    const sebelum = await hitungData();

    await pool.query(
      `CREATE OR REPLACE FUNCTION ${functionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $$
       BEGIN
         IF NEW.name = 'ROLLBACK_SENTINEL' THEN
           RAISE EXCEPTION 'Forced failure for rollback integration test';
         END IF;
         RETURN NEW;
       END;
       $$`,
    );

    await pool.query(
      `CREATE TRIGGER ${triggerName}
       BEFORE INSERT ON material_attachments
       FOR EACH ROW
       EXECUTE FUNCTION ${functionName}()`,
    );

    const { status, json } = await post(url(), {
      user: guru,
      body: {
        title: 'Materi uji rollback',
        links: [
          {
            url: 'https://example.com/first',
            name: 'Lampiran pertama',
          },
          {
            url: 'https://example.com/second',
            name: 'ROLLBACK_SENTINEL',
          },
        ],
      },
    });

    assert.equal(status, 500);
    assert.equal(json.code, 'SERVER_ERROR');
    assert.equal(
      json.message,
      'Terjadi kesalahan pada server.',
    );
    assert.ok(
      !JSON.stringify(json).includes('Forced failure'),
      'detail error database bocor ke klien',
    );

    const sesudah = await hitungData();

    assert.deepEqual(
      sesudah,
      sebelum,
      'materi atau lampiran tertinggal setelah rollback',
    );
  } finally {
    await pool.query(
      `DROP TRIGGER IF EXISTS ${triggerName} ON material_attachments`,
    );
    await pool.query(
      `DROP FUNCTION IF EXISTS ${functionName}()`,
    );
  }
});
