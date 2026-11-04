import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validateCreateMaterial } from '../src/materialValidation.js';

// Memastikan validasi gagal dengan 422 dan menyebut field yang diharapkan.
function gagal(body, field) {
  assert.throws(
    () => validateCreateMaterial(body),
    (err) =>
      err.status === 422 &&
      err.code === 'VALIDATION_ERROR' &&
      typeof err.fields?.[field] === 'string',
  );
}

test('materi valid: judul dirapikan, body kosong menjadi null', () => {
  const r = validateCreateMaterial({ title: '  Bab   1  ', body: '   ' });
  assert.deepEqual(r, { title: 'Bab 1', body: null, links: [] });
});

test('request tanpa body ditolak pada field title', () => {
  gagal(undefined, 'title');
});

test('judul 1 karakter dan 101 karakter ditolak, 2 dan 100 diterima', () => {
  gagal({ title: 'a' }, 'title');
  gagal({ title: 'a'.repeat(101) }, 'title');
  assert.equal(validateCreateMaterial({ title: 'ab' }).title, 'ab');
  assert.equal(
    validateCreateMaterial({ title: 'a'.repeat(100) }).title.length,
    100,
  );
});

test('body 5000 karakter diterima, 5001 ditolak', () => {
  assert.equal(
    validateCreateMaterial({ title: 'Bab 1', body: 'x'.repeat(5000) }).body
      .length,
    5000,
  );
  gagal({ title: 'Bab 1', body: 'x'.repeat(5001) }, 'body');
});

test('link https valid: nama default adalah hostname', () => {
  const r = validateCreateMaterial({
    title: 'Bab 1',
    links: [{ url: 'https://www.youtube.com/watch?v=abc123' }],
  });
  assert.deepEqual(r.links, [
    { url: 'https://www.youtube.com/watch?v=abc123', name: 'www.youtube.com' },
  ]);
});

test('nama link dari pengguna dipakai dan dibersihkan', () => {
  const r = validateCreateMaterial({
    title: 'Bab 1',
    links: [{ url: 'http://example.com/a', name: '  Video\u0000 materi  ' }],
  });
  assert.equal(r.links[0].name, 'Video materi');
});

test('skema selain http dan https ditolak', () => {
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'ftp://example.com/a',
    'file:///etc/passwd',
  ]) {
    gagal({ title: 'Bab 1', links: [{ url }] }, 'links');
  }
});

test('URL tidak valid, kosong, atau berisi kredensial ditolak', () => {
  gagal({ title: 'Bab 1', links: [{ url: 'bukan url' }] }, 'links');
  gagal({ title: 'Bab 1', links: [{ url: '' }] }, 'links');
  gagal({ title: 'Bab 1', links: [{}] }, 'links');
  gagal({ title: 'Bab 1', links: [{ url: 'https://a:b@example.com/' }] }, 'links');
});

test('URL tepat 2048 karakter diterima, 2049 ditolak', () => {
  const dasar = 'https://example.com/';
  const ok = dasar + 'a'.repeat(2048 - dasar.length);
  assert.equal(ok.length, 2048);
  assert.equal(
    validateCreateMaterial({ title: 'Bab 1', links: [{ url: ok }] }).links[0].url,
    ok,
  );
  gagal({ title: 'Bab 1', links: [{ url: ok + 'a' }] }, 'links');
});

test('10 link diterima, 11 ditolak, bukan array ditolak', () => {
  const buat = (n) =>
    Array.from({ length: n }, (_, i) => ({ url: `https://example.com/${i}` }));
  assert.equal(
    validateCreateMaterial({ title: 'Bab 1', links: buat(10) }).links.length,
    10,
  );
  gagal({ title: 'Bab 1', links: buat(11) }, 'links');
  gagal({ title: 'Bab 1', links: 'https://example.com' }, 'links');
});
// --- Regresi: keselarasan validasi aplikasi dengan PostgreSQL ---
const EMOJI = '\u{1F600}';

test('judul satu emoji ditolak (1 karakter), dua emoji diterima', () => {
  gagal({ title: EMOJI }, 'title');
  assert.equal(
    validateCreateMaterial({ title: EMOJI.repeat(2) }).title,
    EMOJI.repeat(2),
  );
});

test('judul 100 emoji diterima, 101 ditolak (hitung per karakter Unicode)', () => {
  assert.equal(
    [...validateCreateMaterial({ title: EMOJI.repeat(100) }).title].length,
    100,
  );
  gagal({ title: EMOJI.repeat(101) }, 'title');
});

test('body 5000 emoji diterima, 5001 ditolak', () => {
  assert.equal(
    [...validateCreateMaterial({ title: 'Bab 1', body: EMOJI.repeat(5000) }).body]
      .length,
    5000,
  );
  gagal({ title: 'Bab 1', body: EMOJI.repeat(5001) }, 'body');
});

test('karakter NUL pada judul ditolak', () => {
  gagal({ title: 'ab\u0000cd' }, 'title');
});

test('karakter NUL pada body ditolak', () => {
  gagal({ title: 'Bab 1', body: 'isi\u0000rusak' }, 'body');
});