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
let publishedAssessmentId;

const token = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

async function request(path, { method = 'GET', user, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(user ? { Authorization: `Bearer ${token(user)}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  return { status: res.status, json: await res.json() };
}

const classUrl = () => `/api/classes/${classId}/assessments`;

const quizBody = (status = 'published') => ({
  type: 'quiz',
  title: `Evaluasi Tes ${status}`,
  description: 'Quiz untuk pengujian database.',
  instruction: 'Pilih jawaban yang benar.',
  status,
  durationMinutes: 30,
  attemptLimit: 2,
  questions: [
    {
      prompt: 'Apa kepanjangan SQL?',
      type: 'multipleChoice',
      points: 10,
      options: [
        { text: 'Structured Query Language' },
        { text: 'Simple Query Language' },
      ],
      correctOptionIndex: 0,
    },
    {
      prompt: 'Jelaskan fungsi database.',
      type: 'essay',
      points: 10,
    },
  ],
});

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

  // Assessment memiliki author_id ON DELETE RESTRICT.
  // Hapus Assessment pada kelas tes sebelum menghapus akun.
  if (classId) {
    await pool.query(
      'DELETE FROM assessments WHERE class_id = $1',
      [classId],
    );
  }

  await deleteUsers(pool, userIds);
  await pool.end();
});

test('guru membuat quiz published beserta soal dan pilihan: 201', async () => {
  const { status, json } = await request(classUrl(), {
    method: 'POST',
    user: guru,
    body: quizBody(),
  });

  assert.equal(status, 201);

  const assessment = json.assessment;
  publishedAssessmentId = assessment.id;

  assert.equal(assessment.classId, classId);
  assert.equal(assessment.authorId, guru.id);
  assert.equal(assessment.type, 'quiz');
  assert.equal(assessment.status, 'published');
  assert.equal(assessment.durationMinutes, 30);
  assert.equal(assessment.attemptLimit, 2);
  assert.equal(assessment.questions.length, 2);

  assert.equal(
    assessment.questions[0].correctOptionIndex,
    0,
  );
  assert.equal(
    assessment.questions[0].options[0].isCorrect,
    true,
  );
  assert.equal(
    assessment.questions[0].options[1].isCorrect,
    false,
  );

  assert.deepEqual(
    assessment.questions[1].options,
    [],
  );

  const { rows } = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM assessments
        WHERE id = $1) AS assessments,
       (SELECT count(*)::int FROM assessment_questions
        WHERE assessment_id = $1) AS questions,
       (SELECT count(*)::int
        FROM assessment_options o
        JOIN assessment_questions q ON q.id = o.question_id
        WHERE q.assessment_id = $1) AS options`,
    [assessment.id],
  );

  assert.deepEqual(rows[0], {
    assessments: 1,
    questions: 2,
    options: 2,
  });
});

test('siswa melihat quiz tanpa kunci jawaban', async () => {
  const path = `${classUrl()}/${publishedAssessmentId}`;

  const { status, json } = await request(path, { user: siswa });

  assert.equal(status, 200);

  const assessment = json.assessment;
  assert.equal(assessment.questions.length, 2);

  assert.equal(
    Object.hasOwn(assessment.questions[0], 'correctOptionIndex'),
    false,
  );

  assert.equal(
    Object.hasOwn(assessment.questions[0].options[0], 'isCorrect'),
    false,
  );
});

test('guru pengampu melihat detail beserta kunci jawaban', async () => {
  const path = `${classUrl()}/${publishedAssessmentId}`;

  const { status, json } = await request(path, { user: guru });

  assert.equal(status, 200);
  assert.equal(
    json.assessment.questions[0].correctOptionIndex,
    0,
  );
  assert.equal(
    json.assessment.questions[0].options[0].isCorrect,
    true,
  );
});

test('daftar siswa hanya menampilkan published dan closed', async () => {
  const { status, json } = await request(classUrl(), {
    user: siswa,
  });

  assert.equal(status, 200);
  assert.ok(json.assessments.length >= 1);

  for (const assessment of json.assessments) {
    assert.ok(['published', 'closed'].includes(assessment.status));

    for (const question of assessment.questions) {
      assert.equal(
        Object.hasOwn(question, 'correctOptionIndex'),
        false,
      );
    }
  }
});

test('guru dapat melihat Assessment draft', async () => {
  const created = await request(classUrl(), {
    method: 'POST',
    user: guru,
    body: quizBody('draft'),
  });

  assert.equal(created.status, 201);

  const { status, json } = await request(classUrl(), {
    user: guru,
  });

  assert.equal(status, 200);
  assert.ok(json.assessments.some(
    (assessment) => assessment.id === created.json.assessment.id &&
      assessment.status === 'draft',
  ));
});

test('siswa anggota tidak boleh membuat Assessment: 403', async () => {
  const { status, json } = await request(classUrl(), {
    method: 'POST',
    user: siswa,
    body: quizBody(),
  });

  assert.equal(status, 403);
  assert.equal(json.code, 'FORBIDDEN');
});

test('guru lain bukan pengampu tidak dapat mengakses kelas: 404', async () => {
  const { status, json } = await request(classUrl(), {
    user: guruLain,
  });

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('siswa nonanggota tidak dapat mengakses kelas: 404', async () => {
  const { status, json } = await request(classUrl(), {
    user: asing,
  });

  assert.equal(status, 404);
  assert.equal(json.code, 'CLASS_NOT_FOUND');
});

test('siswa tidak dapat melihat Assessment draft: 404', async () => {
  const { status, json } = await request(classUrl(), {
    method: 'POST',
    user: guru,
    body: quizBody('draft'),
  });

  assert.equal(status, 201);

  const draftId = json.assessment.id;

  const detail = await request(
    `${classUrl()}/${draftId}`,
    { user: siswa },
  );

  assert.equal(detail.status, 404);
  assert.equal(detail.json.code, 'ASSESSMENT_NOT_FOUND');
});

test('tanpa token tidak dapat melihat daftar Assessment: 401', async () => {
  const { status, json } = await request(classUrl());

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');
});

test('UUID Assessment tidak valid: 404', async () => {
  const { status, json } = await request(
    `${classUrl()}/bukan-uuid`,
    { user: guru },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'ASSESSMENT_NOT_FOUND');
});
