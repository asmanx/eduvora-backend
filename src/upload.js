import { Readable } from 'node:stream';

import multer from 'multer';

import { ApiError } from './errors.js';
import {
  checkFileType,
  checkSize,
  MAX_ATTACHMENTS_PER_MATERIAL,
  MAX_UPLOAD_BYTES,
  SNIFF_BYTES,
} from './uploadPolicy.js';

async function simpan(
  { storage, newKey, maxFileBytes, allowedMimes },
  file,
) {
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
  if (head.length === 0) checkSize('dokumen', 0);

  const type = checkFileType({
    originalName: file.originalname,
    clientMime: file.mimetype,
    head,
  });

  if (allowedMimes && !allowedMimes.includes(type.mime)) {
    throw new ApiError(
      422,
      'INVALID_FILE_TYPE',
      'Format foto harus JPG, JPEG, atau PNG.',
      { avatar: 'Format foto harus JPG, JPEG, atau PNG.' },
    );
  }

  let total = 0;

  const hitung = (chunk) => {
    total += chunk.length;

    if (maxFileBytes && total > maxFileBytes) {
      throw new ApiError(
        413,
        'FILE_TOO_LARGE',
        'Ukuran foto maksimal 5 MB.',
        { avatar: 'Ukuran foto maksimal 5 MB.' },
      );
    }

    checkSize(type.category, total);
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
  const { size } = await storage.save(
    storageKey,
    Readable.from(isi()),
  );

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
      deps.storage.remove(file.storageKey).then(
        () => cb(null),
        cb,
      );
    },
  };
}

/**
 * Default: upload materi melalui field "files", maksimal 10 file.
 * Opsi single dan batas khusus dipakai untuk upload avatar.
 */
export function createUpload({
  storage,
  newKey,
  fieldName = 'files',
  maxFiles = MAX_ATTACHMENTS_PER_MATERIAL,
  maxFileBytes = MAX_UPLOAD_BYTES,
  allowedMimes = null,
  single = false,
}) {
  const instance = multer({
    storage: createEngine({
      storage,
      newKey,
      maxFileBytes,
      allowedMimes,
    }),
    limits: {
      fileSize: maxFileBytes,
      files: maxFiles,
      fields: 10,
      fieldSize: 10 * 1024,
    },
  });

  return single
    ? instance.single(fieldName)
    : instance.array(fieldName, maxFiles);
}
