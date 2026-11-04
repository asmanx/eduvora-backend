import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, test } from 'node:test';

import { createLocalStorage, newStorageKey } from '../src/storage/local.js';

let dir;
let storage;

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'eduvora-storage-'));
  storage = createLocalStorage(dir);
});
after(() => rm(dir, { recursive: true, force: true }));

async function baca(stream) {
  const bagian = [];
  for await (const b of stream) bagian.push(b);
  return Buffer.concat(bagian);
}

test('simpan lalu buka mengembalikan isi dan ukuran yang sama', async () => {
  const key = newStorageKey();
  const isi = Buffer.from('halo eduvora');
  const { size } = await storage.save(key, Readable.from([isi]));
  assert.equal(size, isi.length);
  const hasil = await storage.open(key);
  assert.equal(hasil.size, isi.length);
  assert.deepEqual(await baca(hasil.stream), isi);
});

test('open pada key yang tidak ada mengembalikan null', async () => {
  assert.equal(await storage.open(newStorageKey()), null);
});

test('remove menghapus file, dan aman dipanggil dua kali', async () => {
  const key = newStorageKey();
  await storage.save(key, Readable.from([Buffer.from('x')]));
  await storage.remove(key);
  assert.equal(await storage.open(key), null);
  await storage.remove(key);
});

test('save tidak menimpa file yang sudah ada', async () => {
  const key = newStorageKey();
  await storage.save(key, Readable.from([Buffer.from('asli')]));
  await assert.rejects(
    storage.save(key, Readable.from([Buffer.from('timpa')])),
    { code: 'EEXIST' },
  );
  const hasil = await storage.open(key);
  assert.equal((await baca(hasil.stream)).toString(), 'asli');
});

test('stream yang gagal tidak meninggalkan file setengah jadi', async () => {
  const key = newStorageKey();
  async function* rusak() {
    yield Buffer.from('separuh');
    throw new Error('koneksi putus');
  }
  await assert.rejects(storage.save(key, Readable.from(rusak())), {
    message: 'koneksi putus',
  });
  assert.equal(await storage.open(key), null);
});

test('key berbahaya ditolak oleh semua operasi', async () => {
  const buruk = [
    '../x',
    '..\\x',
    'abc',
    '',
    'C:\\Windows\\win.ini',
    '/etc/passwd',
    newStorageKey().toUpperCase(),
    newStorageKey() + '.pdf',
    '../' + newStorageKey(),
    null,
    undefined,
    123,
  ];
  for (const key of buruk) {
    await assert.rejects(storage.open(key), /tidak valid/, `open ${key}`);
    await assert.rejects(storage.remove(key), /tidak valid/, `remove ${key}`);
    await assert.rejects(
      storage.save(key, Readable.from([Buffer.from('x')])),
      /tidak valid/,
      `save ${key}`,
    );
  }
});

test('folder penyimpanan tidak berisi apa pun selain file yang diuji', async () => {
  const isi = await readdir(dir);
  for (const nama of isi) assert.match(nama, /^[0-9a-f-]{36}$/);
});