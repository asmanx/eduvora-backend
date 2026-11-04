import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';

import express from 'express';

import { errorHandler } from '../src/errors.js';
import { createLocalStorage, newStorageKey } from '../src/storage/local.js';
import { createUpload } from '../src/upload.js';

const MB = 1024 * 1024;
let dir;
let server;
let url;

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'eduvora-upload-'));
  const storage = createLocalStorage(dir);
  const app = express();
  app.post(
    '/up',
    createUpload({ storage, newKey: newStorageKey }),
    (req, res) =>
      res.status(201).json({
        files: (req.files ?? []).map((f) => ({
          storageKey: f.storageKey,
          size: f.size,
          mime: f.detectedMime,
          category: f.category,
        })),
      }),
  );
  app.use(errorHandler);
  server = app.listen(0);
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}/up`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  for (const nama of await readdir(dir)) {
    await rm(path.join(dir, nama), { force: true });
  }
});

const pdf = (n = 200) =>
  Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(n)]); // total 9 + n
const png = () =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64),
  ]);
const mp4 = (n) => {
  const b = Buffer.alloc(n);
  b.write('ftypmp42', 4, 'latin1');
  return b;
};

async function kirim(daftar, field = 'files') {
  const fd = new FormData();
  for (const { nama, isi, tipe } of daftar) {
    fd.append(field, new Blob([isi], { type: tipe ?? '' }), nama);
  }
  const r = await fetch(url, { method: 'POST', body: fd });
  return { status: r.status, body: await r.json() };
}

const kosong = async () => assert.deepEqual(await readdir(dir), []);

test('PDF valid tersimpan dengan nama acak, bukan nama dari pengguna', async () => {
  const isi = pdf();
  const { status, body } = await kirim([
    { nama: 'C:\\x\\Laporan Bab 1.pdf', isi, tipe: 'application/pdf' },
  ]);
  assert.equal(status, 201);
  assert.equal(body.files.length, 1);
  assert.equal(body.files[0].mime, 'application/pdf');
  assert.equal(body.files[0].category, 'dokumen');
  assert.equal(body.files[0].size, isi.length);
  assert.deepEqual(await readdir(dir), [body.files[0].storageKey]);
  assert.deepEqual(await readFile(path.join(dir, body.files[0].storageKey)), isi);
});

test('HTML yang menyamar sebagai PNG ditolak dan tidak tersimpan', async () => {
  const { status, body } = await kirim([
    { nama: 'a.png', isi: Buffer.from('<html><script>alert(1)</script></html>'), tipe: 'image/png' },
  ]);
  assert.equal(status, 415);
  assert.equal(body.code, 'UNSUPPORTED_FILE_TYPE');
  await kosong();
});

test('ekstensi svg ditolak', async () => {
  const { status, body } = await kirim([
    { nama: 'a.svg', isi: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), tipe: 'image/svg+xml' },
  ]);
  assert.equal(status, 415);
  assert.equal(body.code, 'UNSUPPORTED_FILE_TYPE');
  await kosong();
});

test('MIME dari klien yang bertentangan ditolak', async () => {
  const { status, body } = await kirim([
    { nama: 'a.png', isi: png(), tipe: 'text/html' },
  ]);
  assert.equal(status, 415);
  assert.equal(body.code, 'UNSUPPORTED_FILE_TYPE');
  await kosong();
});

test('file kosong ditolak dengan 422', async () => {
  const { status, body } = await kirim([
    { nama: 'a.pdf', isi: Buffer.alloc(0), tipe: 'application/pdf' },
  ]);
  assert.equal(status, 422);
  assert.equal(body.code, 'VALIDATION_ERROR');
  await kosong();
});

test('dokumen tepat 20 MB diterima', async () => {
  const { status, body } = await kirim([
    { nama: 'besar.pdf', isi: pdf(20 * MB - 9), tipe: 'application/pdf' },
  ]);
  assert.equal(status, 201);
  assert.equal(body.files[0].size, 20 * MB);
});

test('dokumen 20 MB + 1 byte ditolak dan file parsial dihapus', async () => {
  const { status, body } = await kirim([
    { nama: 'besar.pdf', isi: pdf(20 * MB - 8), tipe: 'application/pdf' },
  ]);
  assert.equal(status, 413);
  assert.equal(body.code, 'FILE_TOO_LARGE');
  await kosong();
});

test('video 21 MB diterima (batas video 50 MB)', async () => {
  const { status, body } = await kirim([
    { nama: 'v.mp4', isi: mp4(21 * MB), tipe: 'video/mp4' },
  ]);
  assert.equal(status, 201);
  assert.equal(body.files[0].category, 'video');
});

test('10 file diterima sekaligus', async () => {
  const daftar = Array.from({ length: 10 }, (_, i) => ({
    nama: `f${i}.pdf`,
    isi: pdf(),
    tipe: 'application/pdf',
  }));
  const { status, body } = await kirim(daftar);
  assert.equal(status, 201);
  assert.equal(body.files.length, 10);
  assert.equal((await readdir(dir)).length, 10);
});

test('11 file ditolak dan semua file yang sempat tersimpan dibersihkan', async () => {
  const daftar = Array.from({ length: 11 }, (_, i) => ({
    nama: `f${i}.pdf`,
    isi: pdf(),
    tipe: 'application/pdf',
  }));
  const { status, body } = await kirim(daftar);
  assert.equal(status, 422);
  assert.equal(body.code, 'VALIDATION_ERROR');
  await kosong();
});

test('satu file valid + satu file buruk: seluruh unggahan dibatalkan', async () => {
  const { status } = await kirim([
    { nama: 'bagus.pdf', isi: pdf(), tipe: 'application/pdf' },
    { nama: 'jahat.svg', isi: Buffer.from('<svg/>'), tipe: 'image/svg+xml' },
  ]);
  assert.equal(status, 415);
  await kosong();
});

test('nama field yang salah ditolak', async () => {
  const { status, body } = await kirim(
    [{ nama: 'a.pdf', isi: pdf(), tipe: 'application/pdf' }],
    'dokumen',
  );
  assert.equal(status, 422);
  assert.equal(body.code, 'VALIDATION_ERROR');
  await kosong();
});
const pngBesar = (total) =>
  Buffer.concat([png().subarray(0, 8), Buffer.alloc(total - 8)]);

test('video tepat 50 MB diterima', async () => {
  const { status, body } = await kirim([
    { nama: 'v.mp4', isi: mp4(50 * MB), tipe: 'video/mp4' },
  ]);
  assert.equal(status, 201);
  assert.equal(body.files[0].size, 50 * MB);
  assert.equal(body.files[0].category, 'video');
});

test('video 50 MB + 1 byte ditolak (413) dan tidak ada file tersisa', async () => {
  const { status, body } = await kirim([
    { nama: 'v.mp4', isi: mp4(50 * MB + 1), tipe: 'video/mp4' },
  ]);
  assert.equal(status, 413);
  assert.equal(body.code, 'FILE_TOO_LARGE');
  await kosong();
});

test('gambar 20 MB + 1 byte ditolak (413) dan tidak ada file tersisa', async () => {
  const { status, body } = await kirim([
    { nama: 'g.png', isi: pngBesar(20 * MB + 1), tipe: 'image/png' },
  ]);
  assert.equal(status, 413);
  assert.equal(body.code, 'FILE_TOO_LARGE');
  await kosong();
});
