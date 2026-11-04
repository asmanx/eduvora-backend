import path from 'node:path';

import { ApiError } from './errors.js';

const MB = 1024 * 1024;

export const MAX_ATTACHMENTS_PER_MATERIAL = 10;

// Jumlah byte awal file yang cukup untuk memeriksa semua signature di bawah.
export const SNIFF_BYTES = 16;

const LIMITS = { dokumen: 20 * MB, gambar: 20 * MB, video: 50 * MB };

// Batas terbesar: dipakai multer sebagai batas global, lalu batas per
// kategori diperiksa setelah jenis file diketahui.
export const MAX_UPLOAD_BYTES = Math.max(...Object.values(LIMITS));

const startsWith =
  (...bytes) =>
  (head) =>
    head.length >= bytes.length && bytes.every((b, i) => head[i] === b);

const PDF = startsWith(0x25, 0x50, 0x44, 0x46, 0x2d); // %PDF-
const PNG = startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = startsWith(0xff, 0xd8, 0xff);
const WEBM = startsWith(0x1a, 0x45, 0xdf, 0xa3);
const ZIP = startsWith(0x50, 0x4b, 0x03, 0x04); // docx, pptx, xlsx
const OLE = startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1); // doc, ppt, xls
const MP4 = (head) =>
  head.length >= 12 && head.toString('latin1', 4, 8) === 'ftyp';

const OOXML = 'application/vnd.openxmlformats-officedocument';

// Allowlist. Ekstensi di luar tabel ini (termasuk svg, html, htm) ditolak.
const FILE_TYPES = {
  pdf: { category: 'dokumen', mime: 'application/pdf', magic: PDF },
  doc: { category: 'dokumen', mime: 'application/msword', magic: OLE },
  docx: {
    category: 'dokumen',
    mime: `${OOXML}.wordprocessingml.document`,
    magic: ZIP,
  },
  ppt: { category: 'dokumen', mime: 'application/vnd.ms-powerpoint', magic: OLE },
  pptx: {
    category: 'dokumen',
    mime: `${OOXML}.presentationml.presentation`,
    magic: ZIP,
  },
  xls: { category: 'dokumen', mime: 'application/vnd.ms-excel', magic: OLE },
  xlsx: {
    category: 'dokumen',
    mime: `${OOXML}.spreadsheetml.sheet`,
    magic: ZIP,
  },
  jpg: { category: 'gambar', mime: 'image/jpeg', magic: JPEG },
  jpeg: { category: 'gambar', mime: 'image/jpeg', magic: JPEG },
  png: { category: 'gambar', mime: 'image/png', magic: PNG },
  mp4: { category: 'video', mime: 'video/mp4', magic: MP4 },
  webm: { category: 'video', mime: 'video/webm', magic: WEBM },
};

const unsupported = (message) =>
  new ApiError(415, 'UNSUPPORTED_FILE_TYPE', message);

function extensionOf(name) {
  return path.extname(String(name ?? '')).slice(1).toLowerCase();
}

/**
 * Memeriksa ekstensi, MIME dari klien, dan magic bytes.
 * `head` adalah Buffer berisi byte awal file (minimal SNIFF_BYTES).
 * Mengembalikan { ext, category, mime, maxBytes }; mime berasal dari server.
 */
export function checkFileType({ originalName, clientMime, head }) {
  const ext = extensionOf(originalName);
  if (!ext || !Object.hasOwn(FILE_TYPES, ext)) {
    throw unsupported(
      'Jenis file tidak didukung. Gunakan PDF, Word, PowerPoint, Excel, JPG, PNG, MP4, atau WebM.',
    );
  }
  const type = FILE_TYPES[ext];

  const mime = String(clientMime ?? '').split(';')[0].trim().toLowerCase();
  if (mime && mime !== type.mime && mime !== 'application/octet-stream') {
    throw unsupported('Tipe file tidak sesuai dengan ekstensinya.');
  }
  if (!type.magic(head)) {
    throw unsupported('Isi file tidak sesuai dengan ekstensinya.');
  }
  return {
    ext,
    category: type.category,
    mime: type.mime,
    maxBytes: LIMITS[type.category],
  };
}

/** Memeriksa ukuran akhir file terhadap batas kategorinya. */
export function checkSize(category, size) {
  if (!(size > 0)) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'File tidak boleh kosong.');
  }
  const limit = LIMITS[category];
  if (size > limit) {
    throw new ApiError(
      413,
      'FILE_TOO_LARGE',
      `Ukuran ${category} maksimal ${limit / MB} MB.`,
    );
  }
}

/** Nama untuk ditampilkan: tanpa path, tanpa karakter kontrol, maks 255. */
export function sanitizeDisplayName(name) {
  const base = String(name ?? '').replace(/\\/g, '/').split('/').pop();
  const clean = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.slice(0, 255).trim() || 'file';
}