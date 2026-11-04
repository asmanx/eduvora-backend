import { Readable } from 'node:stream';

import multer from 'multer';

import {
  checkFileType,
  checkSize,
  MAX_ATTACHMENTS_PER_MATERIAL,
  MAX_UPLOAD_BYTES,
  SNIFF_BYTES,
} from './uploadPolicy.js';

// Membaca byte awal, memeriksa jenis file, lalu menyimpan ke storage sambil
// menghitung ukuran. Jika gagal di tengah jalan, storage.save menghapus file
// parsial, dan error diteruskan ke multer.
async function simpan({ storage, newKey }, file) {
  const iterator = file.stream[Symbol.asyncIterator]();
  const chunks = [];
  let length = 0;
  let ended = false;
  while (length < SNIFF_BYTES) {
    const { value, done } = await iterator.next();
    if (done) {
      ended = true;
      break;
    }
    chunks.push(value);
    length += value.length;
  }
  const head = Buffer.concat(chunks);
  if (head.length === 0) checkSize('dokumen', 0); // melempar 422: file kosong

  const type = checkFileType({
    originalName: file.originalname,
    clientMime: file.mimetype,
    head,
  });

  let total = 0;
  const hitung = (chunk) => {
    total += chunk.length;
    checkSize(type.category, total); // melempar 413 begitu melewati batas
    return chunk;
  };
  async function* isi() {
    for (const chunk of chunks) yield hitung(chunk);
    if (ended) return;
    while (true) {
      const { value, done } = await iterator.next();
      if (done) return;
      yield hitung(value);
    }
  }

  const storageKey = newKey();
  const { size } = await storage.save(storageKey, Readable.from(isi()));
  return {
    storageKey,
    size,
    detectedMime: type.mime,
    category: type.category,
    ext: type.ext,
  };
}

function createEngine(deps) {
  return {
    _handleFile(req, file, cb) {
      simpan(deps, file).then(
        (info) => cb(null, info),
        (err) => {
          file.stream.resume();
          cb(err);
        },
      );
    },
    _removeFile(req, file, cb) {
      deps.storage.remove(file.storageKey).then(() => cb(null), cb);
    },
  };
}

/**
 * Middleware unggahan: field "files", maksimal 10 file. Hasilnya di req.files,
 * tiap item berisi storageKey, size, detectedMime, category, dan originalname.
 */
export function createUpload({ storage, newKey }) {
  const instance = multer({
    storage: createEngine({ storage, newKey }),
    limits: {
      fileSize: MAX_UPLOAD_BYTES,
      files: MAX_ATTACHMENTS_PER_MATERIAL,
      fields: 10,
      fieldSize: 10 * 1024,
    },
  });
  return instance.array('files', MAX_ATTACHMENTS_PER_MATERIAL);
}