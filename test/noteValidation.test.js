import assert from 'node:assert/strict';
import test from 'node:test';

import {
  validateCreateNote,
  validateUpdateNote,
} from '../src/noteValidation.js';

const valid = {
  title: 'Catatan Basis Data',
  subject: 'Basis Data',
  content: 'Database menyimpan data secara terorganisasi.',
};

function gagal(fn, field) {
  assert.throws(
    fn,
    (err) =>
      err.status === 422 &&
      err.code === 'VALIDATION_ERROR' &&
      typeof err.fields?.[field] === 'string',
  );
}

test('create menerima catatan valid dan merapikan spasi luar', () => {
  assert.deepEqual(
    validateCreateNote({
      title: '  Catatan Basis Data  ',
      subject: '  Basis Data  ',
      content: '  Ringkasan materi  ',
    }),
    {
      title: 'Catatan Basis Data',
      subject: 'Basis Data',
      content: 'Ringkasan materi',
    },
  );
});

test('create menolak body kosong, null, dan array', () => {
  gagal(() => validateCreateNote(), 'title');
  gagal(() => validateCreateNote(null), 'title');
  gagal(() => validateCreateNote([]), 'title');
});

test('semua field create wajib berupa string', () => {
  for (const field of ['title', 'subject', 'content']) {
    gagal(
      () => validateCreateNote({ ...valid, [field]: 123 }),
      field,
    );
  }
});

test('judul minimal 2 dan maksimal 100 karakter', () => {
  gagal(() => validateCreateNote({ ...valid, title: 'A' }), 'title');
  gagal(
    () => validateCreateNote({ ...valid, title: 'A'.repeat(101) }),
    'title',
  );

  assert.equal(
    validateCreateNote({ ...valid, title: 'A'.repeat(100) }).title.length,
    100,
  );
});

test('subject maksimal 60 karakter dan tidak boleh kosong', () => {
  gagal(() => validateCreateNote({ ...valid, subject: ' ' }), 'subject');
  gagal(
    () => validateCreateNote({ ...valid, subject: 'A'.repeat(61) }),
    'subject',
  );

  assert.equal(
    validateCreateNote({ ...valid, subject: 'A'.repeat(60) }).subject.length,
    60,
  );
});

test('content wajib diisi dan maksimal 10000 karakter', () => {
  gagal(() => validateCreateNote({ ...valid, content: '   ' }), 'content');
  gagal(
    () => validateCreateNote({ ...valid, content: 'A'.repeat(10001) }),
    'content',
  );

  assert.equal(
    validateCreateNote({ ...valid, content: 'A'.repeat(10000) })
      .content.length,
    10000,
  );
});

test('validasi menghitung karakter Unicode sesuai PostgreSQL', () => {
  const emoji = '\u{1F600}';

  assert.equal(
    validateCreateNote({ ...valid, title: emoji.repeat(2) }).title,
    emoji.repeat(2),
  );

  gagal(
    () => validateCreateNote({ ...valid, title: emoji.repeat(101) }),
    'title',
  );
});

test('karakter NUL ditolak pada seluruh field teks', () => {
  for (const field of ['title', 'subject', 'content']) {
    gagal(
      () => validateCreateNote({ ...valid, [field]: 'te\u0000ks' }),
      field,
    );
  }
});

test('update menerima perubahan satu field', () => {
  assert.deepEqual(
    validateUpdateNote({ title: 'Judul Baru' }),
    { title: 'Judul Baru' },
  );

  assert.deepEqual(
    validateUpdateNote({ isPinned: true }),
    { isPinned: true },
  );
});

test('update menerima beberapa field sekaligus', () => {
  assert.deepEqual(
    validateUpdateNote({
      title: 'Judul Baru',
      content: 'Isi baru',
      isPinned: false,
    }),
    {
      title: 'Judul Baru',
      content: 'Isi baru',
      isPinned: false,
    },
  );
});

test('update menolak tipe data field yang salah', () => {
  gagal(() => validateUpdateNote({ title: 123 }), 'title');
  gagal(() => validateUpdateNote({ subject: null }), 'subject');
  gagal(() => validateUpdateNote({ content: false }), 'content');
  gagal(() => validateUpdateNote({ isPinned: 'true' }), 'isPinned');
});

test('update menolak body kosong atau tanpa field yang didukung', () => {
  gagal(() => validateUpdateNote({}), 'note');
  gagal(() => validateUpdateNote(null), 'note');
  gagal(() => validateUpdateNote({ studentId: 'bebas' }), 'note');
});

test('update menolak field teks kosong', () => {
  gagal(() => validateUpdateNote({ title: ' ' }), 'title');
  gagal(() => validateUpdateNote({ subject: ' ' }), 'subject');
  gagal(() => validateUpdateNote({ content: ' ' }), 'content');
});