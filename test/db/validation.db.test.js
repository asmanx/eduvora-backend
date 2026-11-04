import assert from 'node:assert/strict';
import { after, test } from 'node:test';

import { validateCreateMaterial } from '../../src/materialValidation.js';
import {
  assertTestDatabase,
  createClass,
  createUser,
  inTx,
  pool,
} from './helper.js';

const EMOJI = '\u{1F600}';

after(() => pool.end());

// Validasi aplikasi dan PostgreSQL harus sepakat: apa yang lolos validasi diterima database.
async function simpan(input) {
  const data = validateCreateMaterial(input);
  await inTx(async (client) => {
    const guru = await createUser(client, 'guru');
    const classId = await createClass(client, guru.id);
    const { rows } = await client.query(
      `INSERT INTO materials (class_id, author_id, title, body)
       VALUES ($1, $2, $3, $4) RETURNING title, body`,
      [classId, guru.id, data.title, data.body],
    );
    assert.equal(rows[0].title, data.title);
    assert.equal(rows[0].body, data.body);
  });
}

test('setup: database tes', async () => {
  await assertTestDatabase();
});

test('2 emoji pada judul diterima database', async () => {
  await simpan({ title: EMOJI.repeat(2) });
});

test('100 emoji pada judul diterima database', async () => {
  await simpan({ title: EMOJI.repeat(100) });
});

test('body 5000 emoji diterima database', async () => {
  await simpan({ title: 'Bab 1', body: EMOJI.repeat(5000) });
});