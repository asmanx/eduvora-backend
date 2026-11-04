import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  findClassAccess,
  findMaterialAccess,
  isUuid,
  requireTeacherAccess,
} from '../src/access.js';
import { toAttachment, toMaterial } from '../src/material.js';

const ID = '11111111-1111-4111-8111-111111111111';
const GURU = { id: '22222222-2222-4222-8222-222222222222' };
const SISWA = { id: '33333333-3333-4333-8333-333333333333' };
const ASING = { id: '44444444-4444-4444-8444-444444444444' };

// db tiruan: hanya untuk menguji logika keputusan akses, bukan SQL.
function fakeDb({ kelas, materi, anggota = [] }) {
  return {
    async query(text, params) {
      if (text.includes('FROM class_members')) {
        const ada = anggota.includes(params[1]);
        return { rows: ada ? [{ '?column?': 1 }] : [], rowCount: ada ? 1 : 0 };
      }
      if (text.includes('FROM materials')) {
        return { rows: materi ? [materi] : [], rowCount: materi ? 1 : 0 };
      }
      return { rows: kelas ? [kelas] : [], rowCount: kelas ? 1 : 0 };
    },
  };
}

const kelas = { id: ID, teacher_id: GURU.id, name: 'IPA' };
const materi = {
  id: ID,
  class_id: ID,
  author_id: GURU.id,
  title: 'Bab 1',
  body: null,
  created_at: 'x',
  teacher_id: GURU.id,
};

const ditolak = (kode, status) => (err) =>
  err.status === status && err.code === kode;

test('isUuid menerima UUID dan menolak yang lain', () => {
  assert.equal(isUuid(ID), true);
  assert.equal(isUuid('abc'), false);
  assert.equal(isUuid(undefined), false);
  assert.equal(isUuid("../../etc/passwd"), false);
});

test('kelas: pengampu dan anggota diterima, orang asing 404', async () => {
  const db = fakeDb({ kelas, anggota: [SISWA.id] });
  assert.equal((await findClassAccess(db, ID, GURU)).role, 'pengampu');
  assert.equal((await findClassAccess(db, ID, SISWA)).role, 'anggota');
  await assert.rejects(
    findClassAccess(db, ID, ASING),
    ditolak('CLASS_NOT_FOUND', 404),
  );
});

test('kelas: UUID tidak valid dan kelas tidak ada 404', async () => {
  await assert.rejects(
    findClassAccess(fakeDb({ kelas }), 'bukan-uuid', GURU),
    ditolak('CLASS_NOT_FOUND', 404),
  );
  await assert.rejects(
    findClassAccess(fakeDb({ kelas: null }), ID, GURU),
    ditolak('CLASS_NOT_FOUND', 404),
  );
});

test('materi: pengampu dan anggota diterima, orang asing 404', async () => {
  const db = fakeDb({ materi, anggota: [SISWA.id] });
  assert.equal((await findMaterialAccess(db, ID, GURU)).role, 'pengampu');
  assert.equal((await findMaterialAccess(db, ID, SISWA)).role, 'anggota');
  await assert.rejects(
    findMaterialAccess(db, ID, ASING),
    ditolak('MATERIAL_NOT_FOUND', 404),
  );
});

test('materi: UUID tidak valid dan materi tidak ada 404', async () => {
  await assert.rejects(
    findMaterialAccess(fakeDb({ materi }), 'x', GURU),
    ditolak('MATERIAL_NOT_FOUND', 404),
  );
  await assert.rejects(
    findMaterialAccess(fakeDb({ materi: null }), ID, GURU),
    ditolak('MATERIAL_NOT_FOUND', 404),
  );
});

test('requireTeacherAccess: anggota ditolak 403, pengampu lolos', () => {
  assert.throws(
    () => requireTeacherAccess({ role: 'anggota' }),
    ditolak('FORBIDDEN', 403),
  );
  assert.deepEqual(requireTeacherAccess({ role: 'pengampu' }), {
    role: 'pengampu',
  });
});

test('toAttachment tidak membocorkan storage_key', () => {
  const file = toAttachment({
    id: ID,
    kind: 'file',
    name: 'a.pdf',
    mime_type: 'application/pdf',
    size_bytes: '1024',
    storage_key: 'rahasia',
    url: null,
    created_at: 'x',
  });
  assert.equal(file.sizeBytes, 1024);
  assert.equal(file.mimeType, 'application/pdf');
  assert.equal('storage_key' in file, false);
  assert.equal('storageKey' in file, false);
  assert.equal(JSON.stringify(file).includes('rahasia'), false);

  const link = toAttachment({
    id: ID,
    kind: 'link',
    name: 'yt',
    url: 'https://youtube.com/x',
    created_at: 'x',
  });
  assert.equal(link.url, 'https://youtube.com/x');
  assert.equal('mimeType' in link, false);
});

test('toMaterial menyertakan lampiran dalam camelCase', () => {
  const m = toMaterial(materi, [
    { id: ID, kind: 'link', name: 'yt', url: 'https://a.com/', created_at: 'x' },
  ]);
  assert.equal(m.classId, ID);
  assert.equal(m.authorId, GURU.id);
  assert.equal(m.attachments.length, 1);
  assert.equal('teacher_id' in m, false);
});