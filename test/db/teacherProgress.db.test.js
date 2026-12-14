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
let siswaBelum;
let siswaBerjalan;
let siswaSelesai;
let asing;

let classId;
let classLainId;

let materialId;
let materialKeduaId;
let materialLainId;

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

  const response = await fetch(base + path, {
    method: options.method ?? 'GET',
    headers,
  });

  return {
    status: response.status,
    json: await response.json(),
  };
}

const classProgressEndpoint = () =>
  `/api/classes/${classId}/progress`;

const materialProgressEndpoint = (id = materialId) =>
  `/api/classes/${classId}/materials/${id}/progress`;

before(async () => {
  await assertTestDatabase();

  guru = await createUser(pool, 'guru');
  guruLain = await createUser(pool, 'guru');

  siswaBelum = await createUser(pool, 'siswa');
  siswaBerjalan = await createUser(pool, 'siswa');
  siswaSelesai = await createUser(pool, 'siswa');
  asing = await createUser(pool, 'siswa');

  userIds.push(
    guru.id,
    guruLain.id,
    siswaBelum.id,
    siswaBerjalan.id,
    siswaSelesai.id,
    asing.id,
  );

  classId = await createClass(pool, guru.id);
  classLainId = await createClass(pool, guruLain.id);

  await addMember(pool, classId, siswaBelum.id);
  await addMember(pool, classId, siswaBerjalan.id);
  await addMember(pool, classId, siswaSelesai.id);

  materialId = await createMaterial(pool, classId, guru.id);
  materialKeduaId = await createMaterial(pool, classId, guru.id);

  materialLainId = await createMaterial(pool, classLainId, guruLain.id);

  // Siswa B: materi pertama sedang dipelajari.
  await pool.query(
    `INSERT INTO student_material_progress
      (student_id, material_id, status)
     VALUES ($1, $2, 'in_progress')`,
    [siswaBerjalan.id, materialId],
  );

  // Siswa C: kedua materi sudah selesai.
  await pool.query(
    `INSERT INTO student_material_progress
      (student_id, material_id, status, completed_at)
     VALUES
      ($1, $2, 'completed', now()),
      ($1, $3, 'completed', now())`,
    [siswaSelesai.id, materialId, materialKeduaId],
  );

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

// ============================================================
// A. PROGRES SISWA PER MATERI
// ============================================================

test('progres materi tanpa token ditolak dengan 401', async () => {
  const { status, json } = await request(materialProgressEndpoint());

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('guru pengampu dapat melihat progres seluruh siswa pada materi', async () => {
  const { status, json } = await request(materialProgressEndpoint(), {
    user: guru,
  });

  assert.equal(status, 200);
  assert.equal(json.materialId, materialId);
  assert.equal(json.students.length, 3);

  const progressByStudent = new Map(
    json.students.map((student) => [
      student.studentId,
      student,
    ]),
  );

  assert.equal(
    progressByStudent.get(siswaBelum.id).status,
    'not_started',
  );

  assert.equal(
    progressByStudent.get(siswaBerjalan.id).status,
    'in_progress',
  );

  assert.equal(
    progressByStudent.get(siswaSelesai.id).status,
    'completed',
  );

  assert.ok(progressByStudent.get(siswaBerjalan.id).startedAt);
  assert.equal(
    progressByStudent.get(siswaBerjalan.id).completedAt,
    null,
  );

  assert.ok(progressByStudent.get(siswaSelesai.id).completedAt);
});

test('guru dari kelas lain tidak dapat melihat progres materi', async () => {
  const { status, json } = await request(materialProgressEndpoint(), {
    user: guruLain,
  });

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('siswa anggota tidak dapat membuka endpoint progres khusus guru', async () => {
  const { status, json } = await request(materialProgressEndpoint(), {
    user: siswaBelum,
  });

  assert.equal(status, 403);
  assert.equal(json.code, 'FORBIDDEN');
});

test('siswa non-anggota tidak dapat melihat progres materi', async () => {
  const { status, json } = await request(materialProgressEndpoint(), {
    user: asing,
  });

  assert.equal(status, 404);
});

test('guru tidak dapat meminta progres materi dari kelas lain melalui kelasnya sendiri', async () => {
  const { status } = await request(
    materialProgressEndpoint(materialLainId),
    { user: guru },
  );

  assert.equal(status, 404);
});

// ============================================================
// B. RINGKASAN PROGRES SELURUH KELAS
// ============================================================

test('ringkasan progres kelas tanpa token ditolak dengan 401', async () => {
  const { status, json } = await request(classProgressEndpoint());

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('guru pengampu dapat melihat ringkasan progres kelas', async () => {
  const { status, json } = await request(classProgressEndpoint(), {
    user: guru,
  });

  assert.equal(status, 200);

  assert.deepEqual(json.summary, {
    studentCount: 3,
    materialCount: 2,
    notStarted: 3,
    inProgress: 1,
    completed: 2,
    completionPercentage: 33,
  });

  assert.equal(json.students.length, 3);
});

test('ringkasan kelas menampilkan progres setiap siswa dengan benar', async () => {
  const { json } = await request(classProgressEndpoint(), {
    user: guru,
  });

  const progressByStudent = new Map(
    json.students.map((student) => [
      student.studentId,
      student,
    ]),
  );

  const belum = progressByStudent.get(siswaBelum.id);
  assert.equal(belum.totalMaterials, 2);
  assert.equal(belum.notStarted, 2);
  assert.equal(belum.inProgress, 0);
  assert.equal(belum.completed, 0);
  assert.equal(belum.completionPercentage, 0);

  const berjalan = progressByStudent.get(siswaBerjalan.id);
  assert.equal(berjalan.totalMaterials, 2);
  assert.equal(berjalan.notStarted, 1);
  assert.equal(berjalan.inProgress, 1);
  assert.equal(berjalan.completed, 0);
  assert.equal(berjalan.completionPercentage, 0);

  const selesai = progressByStudent.get(siswaSelesai.id);
  assert.equal(selesai.totalMaterials, 2);
  assert.equal(selesai.notStarted, 0);
  assert.equal(selesai.inProgress, 0);
  assert.equal(selesai.completed, 2);
  assert.equal(selesai.completionPercentage, 100);
});

test('guru dari kelas lain tidak dapat melihat ringkasan kelas', async () => {
  const { status, json } = await request(classProgressEndpoint(), {
    user: guruLain,
  });

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('siswa tidak dapat membuka ringkasan progres khusus guru', async () => {
  const { status, json } = await request(classProgressEndpoint(), {
    user: siswaBelum,
  });

  assert.equal(status, 403);
  assert.equal(json.code, 'FORBIDDEN');
});

test('UUID kelas tidak valid ditolak', async () => {
  const { status, json } = await request(
    '/api/classes/bukan-uuid/progress',
    { user: guru },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});