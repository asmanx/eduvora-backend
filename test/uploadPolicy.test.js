import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  checkFileType,
  checkSize,
  MAX_ATTACHMENTS_PER_MATERIAL,
  MAX_UPLOAD_BYTES,
  sanitizeDisplayName,
} from '../src/uploadPolicy.js';

const MB = 1024 * 1024;
const pad = (...bytes) => Buffer.concat([Buffer.from(bytes), Buffer.alloc(16)]);

const H = {
  pdf: pad(0x25, 0x50, 0x44, 0x46, 0x2d),
  png: pad(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  jpeg: pad(0xff, 0xd8, 0xff, 0xe0),
  webm: pad(0x1a, 0x45, 0xdf, 0xa3),
  zip: pad(0x50, 0x4b, 0x03, 0x04),
  ole: pad(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1),
  mp4: Buffer.concat([
    Buffer.from([0, 0, 0, 0x18]),
    Buffer.from('ftypmp42'),
    Buffer.alloc(8),
  ]),
};

const ditolak = (args) =>
  assert.throws(() => checkFileType(args), {
    status: 415,
    code: 'UNSUPPORTED_FILE_TYPE',
  });

test('jenis yang diizinkan diterima dengan magic bytes yang benar', () => {
  const kasus = [
    ['a.pdf', H.pdf, 'application/pdf', 'dokumen'],
    ['a.doc', H.ole, 'application/msword', 'dokumen'],
    ['a.docx', H.zip, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'dokumen'],
    ['a.ppt', H.ole, 'application/vnd.ms-powerpoint', 'dokumen'],
    ['a.pptx', H.zip, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'dokumen'],
    ['a.xls', H.ole, 'application/vnd.ms-excel', 'dokumen'],
    ['a.xlsx', H.zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'dokumen'],
    ['a.jpg', H.jpeg, 'image/jpeg', 'gambar'],
    ['a.jpeg', H.jpeg, 'image/jpeg', 'gambar'],
    ['a.png', H.png, 'image/png', 'gambar'],
    ['a.mp4', H.mp4, 'video/mp4', 'video'],
    ['a.webm', H.webm, 'video/webm', 'video'],
  ];
  for (const [nama, head, mime, kategori] of kasus) {
    const hasil = checkFileType({ originalName: nama, clientMime: undefined, head });
    assert.equal(hasil.mime, mime, nama);
    assert.equal(hasil.category, kategori, nama);
    assert.equal(hasil.maxBytes, kategori === 'video' ? 50 * MB : 20 * MB, nama);
  }
});

test('ekstensi tidak peka huruf besar-kecil', () => {
  const hasil = checkFileType({ originalName: 'LAPORAN.PDF', head: H.pdf });
  assert.equal(hasil.ext, 'pdf');
});

test('ekstensi di luar allowlist ditolak (termasuk svg dan html)', () => {
  const buruk = [
    'a.svg', 'a.html', 'a.htm', 'a.js', 'a.exe', 'a.php', 'a.txt',
    'a', '.pdf', 'a.pdf.exe', 'a.pdf ', 'a.constructor', 'a.__proto__',
    '', null, undefined,
  ];
  for (const nama of buruk) {
    ditolak({ originalName: nama, head: H.pdf });
  }
});

test('isi HTML atau SVG yang menyamar sebagai gambar ditolak', () => {
  const html = Buffer.from('<!DOCTYPE html><html><body>');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">');
  const xml = Buffer.from('<?xml version="1.0"?><svg');
  for (const nama of ['a.png', 'a.jpg', 'a.pdf', 'a.mp4', 'a.docx']) {
    for (const head of [html, svg, xml]) {
      ditolak({ originalName: nama, head });
    }
  }
});

test('isi tidak cocok dengan ekstensinya ditolak', () => {
  ditolak({ originalName: 'a.pdf', head: H.png });
  ditolak({ originalName: 'a.png', head: H.jpeg });
  ditolak({ originalName: 'a.doc', head: H.zip });
  ditolak({ originalName: 'a.docx', head: H.ole });
  ditolak({ originalName: 'a.mp4', head: H.webm });
  ditolak({ originalName: 'a.pdf', head: Buffer.alloc(0) });
  ditolak({ originalName: 'a.pdf', head: Buffer.from('%PD') });
});

test('MIME dari klien yang bertentangan ditolak, octet-stream diterima', () => {
  ditolak({ originalName: 'a.png', clientMime: 'text/html', head: H.png });
  ditolak({ originalName: 'a.png', clientMime: 'image/svg+xml', head: H.png });
  ditolak({ originalName: 'a.png', clientMime: 'application/pdf', head: H.png });
  for (const mime of ['image/png', 'IMAGE/PNG', 'image/png; x=1', 'application/octet-stream', '', undefined, null]) {
    const hasil = checkFileType({ originalName: 'a.png', clientMime: mime, head: H.png });
    assert.equal(hasil.mime, 'image/png');
  }
});

test('batas ukuran per kategori', () => {
  checkSize('dokumen', 20 * MB);
  checkSize('gambar', 20 * MB);
  checkSize('video', 50 * MB);
  for (const [kategori, batas] of [['dokumen', 20], ['gambar', 20], ['video', 50]]) {
    assert.throws(() => checkSize(kategori, batas * MB + 1), {
      status: 413,
      code: 'FILE_TOO_LARGE',
    });
  }
  assert.throws(() => checkSize('video', 20 * MB + 1 + 30 * MB), { status: 413 });
  checkSize('video', 21 * MB);
});

test('file kosong ditolak', () => {
  for (const ukuran of [0, -1, NaN, undefined]) {
    assert.throws(() => checkSize('dokumen', ukuran), {
      status: 422,
      code: 'VALIDATION_ERROR',
    });
  }
});

test('konstanta batas sesuai kesepakatan', () => {
  assert.equal(MAX_UPLOAD_BYTES, 50 * MB);
  assert.equal(MAX_ATTACHMENTS_PER_MATERIAL, 10);
});

test('sanitizeDisplayName membuang path, karakter kontrol, dan membatasi panjang', () => {
  assert.equal(sanitizeDisplayName('C:\\Users\\x\\laporan.pdf'), 'laporan.pdf');
  assert.equal(sanitizeDisplayName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDisplayName('a\u0000b\nc.pdf'), 'abc.pdf');
  assert.equal(sanitizeDisplayName('  banyak   spasi.pdf  '), 'banyak spasi.pdf');
  assert.equal(sanitizeDisplayName('fdp.\u202egpj'), 'fdp.gpj');
  assert.equal(sanitizeDisplayName(''), 'file');
  assert.equal(sanitizeDisplayName('///'), 'file');
  assert.equal(sanitizeDisplayName(null), 'file');
  assert.equal(sanitizeDisplayName('x'.repeat(400)).length, 255);
});