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
let asing;

let classId;
let classLainId;

let jadwalPertama;
let jadwalKedua;
let jadwalGuruLain;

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

  return {
    status: response.status,
    json: await response.json(),
  };
}

async function buatJadwal(
  targetClassId,
  { dayOfWeek = 1, startTime = '08:00', endTime = '09:00', room = null, isActive = true } = {},
) {
  const { rows } = await pool.query(
    `INSERT INTO class_schedules
      (class_id, day_of_week, start_time, end_time, room, is_active)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [targetClassId, dayOfWeek, startTime, endTime, room, isActive],
  );

  return rows[0].id;
}

const endpoint = (id = classId) => `/api/classes/${id}/schedules`;
const daftarJadwal = '/api/schedules';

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

  jadwalPertama = await buatJadwal(classId, {
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '09:00',
    room: 'Ruang A',
  });

  jadwalKedua = await buatJadwal(classId, {
    dayOfWeek: 2,
    startTime: '10:00',
    endTime: '11:00',
  });

  jadwalGuruLain = await buatJadwal(classLainId, {
    dayOfWeek: 3,
    startTime: '13:00',
    endTime: '14:00',
    room: 'Ruang B',
  });

  await buatJadwal(classId, {
    dayOfWeek: 4,
    startTime: '15:00',
    endTime: '16:00',
    isActive: false,
  });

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

test('daftar jadwal tanpa token ditolak: 401', async () => {
  const result = await request(daftarJadwal);

  assert.equal(result.status, 401);
  assert.equal(result.json.code, 'INVALID_TOKEN');
});

test('guru melihat semua jadwal dari kelas yang diampu', async () => {
  const result = await request(daftarJadwal, { user: guru });

  assert.equal(result.status, 200);
  assert.equal(result.json.schedules.length, 3);

  assert.ok(
    result.json.schedules.every((item) => item.classId === classId),
  );

  assert.equal(
    result.json.schedules.filter((item) => item.isActive).length,
    2,
  );

  assert.equal(
    result.json.schedules.filter((item) => !item.isActive).length,
    1,
  );
});

test('siswa hanya melihat jadwal aktif dari kelas yang diikuti', async () => {
  const result = await request(daftarJadwal, { user: siswa });

  assert.equal(result.status, 200);
  assert.equal(result.json.schedules.length, 2);

  assert.ok(
    result.json.schedules.every((item) => item.classId === classId),
  );
});

test('pengguna tanpa kelas mendapatkan daftar kosong', async () => {
  const result = await request(daftarJadwal, { user: asing });

  assert.equal(result.status, 200);
  assert.deepEqual(result.json.schedules, []);
});

test('guru lain hanya melihat jadwal kelas yang diampunya', async () => {
  const result = await request(daftarJadwal, { user: guruLain });

  assert.equal(result.status, 200);
  assert.equal(result.json.schedules.length, 1);
  assert.equal(result.json.schedules[0].classId, classLainId);
});

test('siswa tidak boleh membuat jadwal: 403', async () => {
  const result = await request(endpoint(), {
    user: siswa,
    method: 'POST',
    body: {
      dayOfWeek: 5,
      startTime: '08:00',
      endTime: '09:00',
    },
  });

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('guru lain tidak boleh membuat jadwal pada kelas orang lain: 404', async () => {
  const result = await request(endpoint(), {
    user: guruLain,
    method: 'POST',
    body: {
      dayOfWeek: 5,
      startTime: '08:00',
      endTime: '09:00',
    },
  });

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});

test('guru dapat membuat jadwal tanpa mengisi ruang kelas', async () => {
  const result = await request(endpoint(), {
    user: guru,
    method: 'POST',
    body: {
      dayOfWeek: 5,
      startTime: '08:00',
      endTime: '09:30',
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.json.schedule.dayOfWeek, 5);
  assert.equal(result.json.schedule.startTime, '08:00');
  assert.equal(result.json.schedule.endTime, '09:30');
  assert.equal(result.json.schedule.room, null);
  assert.equal(result.json.schedule.isActive, true);

  const saved = await pool.query(
    'SELECT room FROM class_schedules WHERE id = $1',
    [result.json.schedule.id],
  );

  assert.equal(saved.rows[0].room, null);
});

test('guru dapat mengubah jadwal dan mengosongkan ruang kelas', async () => {
  const result = await request(
    `${endpoint()}/${jadwalPertama}`,
    {
      user: guru,
      method: 'PATCH',
      body: {
        dayOfWeek: 6,
        startTime: '09:00',
        endTime: '10:30',
        room: '   ',
      },
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.schedule.dayOfWeek, 6);
  assert.equal(result.json.schedule.room, null);

  const saved = await pool.query(
    `SELECT day_of_week, room
     FROM class_schedules
     WHERE id = $1`,
    [jadwalPertama],
  );

  assert.equal(saved.rows[0].day_of_week, 6);
  assert.equal(saved.rows[0].room, null);
});

test('siswa tidak boleh mengubah jadwal: 403', async () => {
  const result = await request(
    `${endpoint()}/${jadwalKedua}`,
    {
      user: siswa,
      method: 'PATCH',
      body: {
        dayOfWeek: 2,
        startTime: '10:00',
        endTime: '11:00',
      },
    },
  );

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('guru lain tidak boleh mengubah jadwal kelas orang lain: 404', async () => {
  const result = await request(
    `${endpoint()}/${jadwalPertama}`,
    {
      user: guruLain,
      method: 'PATCH',
      body: {
        dayOfWeek: 2,
        startTime: '10:00',
        endTime: '11:00',
      },
    },
  );

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});

test('guru dapat menonaktifkan jadwal dan tetap melihatnya', async () => {
  const result = await request(
    `${endpoint()}/${jadwalKedua}/status`,
    {
      user: guru,
      method: 'PATCH',
      body: { isActive: false },
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.schedule.isActive, false);

  const daftarGuru = await request(daftarJadwal, { user: guru });
  const jadwalNonaktif = daftarGuru.json.schedules.find(
    (item) => item.id === jadwalKedua,
  );

  assert.ok(jadwalNonaktif);
  assert.equal(jadwalNonaktif.isActive, false);

  const daftarSiswa = await request(daftarJadwal, { user: siswa });

  assert.ok(
    daftarSiswa.json.schedules.every(
      (item) => item.id !== jadwalKedua,
    ),
  );
});

test('status jadwal harus berupa boolean: 422', async () => {
  const result = await request(
    `${endpoint()}/${jadwalPertama}/status`,
    {
      user: guru,
      method: 'PATCH',
      body: { isActive: 'false' },
    },
  );

  assert.equal(result.status, 422);
  assert.equal(result.json.code, 'VALIDATION_ERROR');
});

test('siswa tidak boleh menonaktifkan jadwal: 403', async () => {
  const result = await request(
    `${endpoint()}/${jadwalPertama}/status`,
    {
      user: siswa,
      method: 'PATCH',
      body: { isActive: false },
    },
  );

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('siswa tidak boleh menghapus jadwal: 403', async () => {
  const result = await request(
    `${endpoint()}/${jadwalPertama}`,
    {
      user: siswa,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 403);
  assert.equal(result.json.code, 'FORBIDDEN');
});

test('guru dapat menghapus jadwal milik kelasnya', async () => {
  const result = await request(
    `${endpoint()}/${jadwalPertama}`,
    {
      user: guru,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.message, 'Jadwal kelas berhasil dihapus.');

  const saved = await pool.query(
    'SELECT id FROM class_schedules WHERE id = $1',
    [jadwalPertama],
  );

  assert.equal(saved.rows.length, 0);
});

test('guru tidak boleh menghapus jadwal kelas guru lain', async () => {
  const result = await request(
    `${endpoint(classLainId)}/${jadwalGuruLain}`,
    {
      user: guru,
      method: 'DELETE',
    },
  );

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'CLASS_NOT_FOUND');
});

test('UUID jadwal tidak valid ditolak: 404', async () => {
  const result = await request(
    `${endpoint()}/bukan-uuid`,
    {
      user: guru,
      method: 'PATCH',
      body: {
        dayOfWeek: 1,
        startTime: '08:00',
        endTime: '09:00',
      },
    },
  );

  assert.equal(result.status, 404);
  assert.equal(result.json.code, 'SCHEDULE_NOT_FOUND');
});