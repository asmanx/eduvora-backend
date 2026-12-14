import assert from 'node:assert/strict';
import test from 'node:test';

import {
  validateCreateFlashcard,
  validateUpdateFlashcard,
} from '../src/flashcardValidation.js';

const valid = {
  question: 'Apa fungsi primary key?',
  answer: 'Mengidentifikasi setiap baris secara unik.',
  subject: 'Basis Data',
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

test('create menerima flashcard valid dan merapikan spasi luar', () => {
  assert.deepEqual(
    validateCreateFlashcard({
      question: '  Apa itu database?  ',
      answer: '  Kumpulan data terorganisasi.  ',
      subject: '  Basis Data  ',
    }),
    {
      question: 'Apa itu database?',
      answer: 'Kumpulan data terorganisasi.',
      subject: 'Basis Data',
    },
  );
});

test('create menolak body kosong, null, dan array', () => {
  gagal(() => validateCreateFlashcard(), 'question');
  gagal(() => validateCreateFlashcard(null), 'question');
  gagal(() => validateCreateFlashcard([]), 'question');
});

test('semua field create wajib berupa string', () => {
  for (const field of ['question', 'answer', 'subject']) {
    gagal(
      () => validateCreateFlashcard({ ...valid, [field]: 123 }),
      field,
    );
  }
});

test('question minimal 2 dan maksimal 500 karakter', () => {
  gagal(
    () => validateCreateFlashcard({ ...valid, question: 'A' }),
    'question',
  );
  gagal(
    () => validateCreateFlashcard({
      ...valid,
      question: 'A'.repeat(501),
    }),
    'question',
  );

  assert.equal(
    validateCreateFlashcard({
      ...valid,
      question: 'A'.repeat(500),
    }).question.length,
    500,
  );
});

test('answer wajib diisi dan maksimal 10000 karakter', () => {
  gagal(
    () => validateCreateFlashcard({ ...valid, answer: '   ' }),
    'answer',
  );
  gagal(
    () => validateCreateFlashcard({
      ...valid,
      answer: 'A'.repeat(10001),
    }),
    'answer',
  );

  assert.equal(
    validateCreateFlashcard({
      ...valid,
      answer: 'A'.repeat(10000),
    }).answer.length,
    10000,
  );
});

test('subject wajib diisi dan maksimal 60 karakter', () => {
  gagal(
    () => validateCreateFlashcard({ ...valid, subject: ' ' }),
    'subject',
  );
  gagal(
    () => validateCreateFlashcard({
      ...valid,
      subject: 'A'.repeat(61),
    }),
    'subject',
  );

  assert.equal(
    validateCreateFlashcard({
      ...valid,
      subject: 'A'.repeat(60),
    }).subject.length,
    60,
  );
});

test('validasi menghitung karakter Unicode sesuai PostgreSQL', () => {
  const emoji = '\u{1F600}';

  assert.equal(
    validateCreateFlashcard({
      ...valid,
      question: emoji.repeat(2),
    }).question,
    emoji.repeat(2),
  );

  gagal(
    () => validateCreateFlashcard({
      ...valid,
      question: emoji.repeat(501),
    }),
    'question',
  );
});

test('karakter NUL ditolak pada seluruh field teks', () => {
  for (const field of ['question', 'answer', 'subject']) {
    gagal(
      () => validateCreateFlashcard({
        ...valid,
        [field]: 'te\u0000ks',
      }),
      field,
    );
  }
});

test('update menerima perubahan satu field', () => {
  assert.deepEqual(
    validateUpdateFlashcard({ question: 'Pertanyaan baru?' }),
    { question: 'Pertanyaan baru?' },
  );
});

test('update menerima beberapa field sekaligus', () => {
  assert.deepEqual(
    validateUpdateFlashcard({
      question: 'Pertanyaan baru?',
      answer: 'Jawaban baru.',
      subject: 'Pemrograman Web',
    }),
    {
      question: 'Pertanyaan baru?',
      answer: 'Jawaban baru.',
      subject: 'Pemrograman Web',
    },
  );
});

test('update menolak tipe data field yang salah', () => {
  gagal(() => validateUpdateFlashcard({ question: 123 }), 'question');
  gagal(() => validateUpdateFlashcard({ answer: null }), 'answer');
  gagal(() => validateUpdateFlashcard({ subject: false }), 'subject');
});

test('update menolak body kosong atau tanpa field yang didukung', () => {
  gagal(() => validateUpdateFlashcard({}), 'flashcard');
  gagal(() => validateUpdateFlashcard(null), 'flashcard');
  gagal(() => validateUpdateFlashcard([]), 'flashcard');
  gagal(
    () => validateUpdateFlashcard({ studentId: 'bebas' }),
    'flashcard',
  );
});

test('update menolak field teks kosong', () => {
  gagal(() => validateUpdateFlashcard({ question: ' ' }), 'question');
  gagal(() => validateUpdateFlashcard({ answer: ' ' }), 'answer');
  gagal(() => validateUpdateFlashcard({ subject: ' ' }), 'subject');
});