import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validateCreateAnnouncement } from '../src/announcementValidation.js';

function gagal(body, field) {
  assert.throws(
    () => validateCreateAnnouncement(body),
    (err) =>
      err.status === 422 &&
      err.code === 'VALIDATION_ERROR' &&
      typeof err.fields?.[field] === 'string',
  );
}

test('pengumuman valid: judul dirapikan dan isi dipertahankan', () => {
  assert.deepEqual(
    validateCreateAnnouncement({
      title: '  Informasi   Ujian  ',
      body: 'Ujian dilaksanakan minggu depan.',
    }),
    {
      title: 'Informasi Ujian',
      body: 'Ujian dilaksanakan minggu depan.',
    },
  );
});

test('judul wajib 2-100 karakter', () => {
  gagal({ title: 'A', body: 'Isi' }, 'title');
  gagal({ title: 'A'.repeat(101), body: 'Isi' }, 'title');

  assert.equal(
    validateCreateAnnouncement({
      title: 'A'.repeat(100),
      body: 'Isi',
    }).title.length,
    100,
  );
});

test('isi wajib 1-5000 karakter', () => {
  gagal({ title: 'Info', body: '' }, 'body');
  gagal({ title: 'Info', body: 'A'.repeat(5001) }, 'body');

  assert.equal(
    validateCreateAnnouncement({
      title: 'Info',
      body: 'A'.repeat(5000),
    }).body.length,
    5000,
  );
});

test('karakter NUL ditolak', () => {
  gagal({ title: 'Info\u0000', body: 'Isi' }, 'title');
  gagal({ title: 'Info', body: 'Isi\u0000' }, 'body');
});

test('request tanpa data ditolak', () => {
  gagal(undefined, 'title');
});
