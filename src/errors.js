import multer from 'multer';

/** Error yang aman ditampilkan ke klien. `code` dipakai Flutter, bukan teks. */
export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

// Express mengenali error handler dari jumlah parameternya (harus 4).
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({
      code: err.code,
      message: err.message,
      ...(err.fields ? { fields: err.fields } : {}),
    });
  }

  if (err instanceof multer.MulterError) {
    const isAvatar =
      err.field === 'avatar' ||
      req.originalUrl?.split('?')[0] === '/api/auth/avatar';

    const field = isAvatar ? 'avatar' : 'files';

    if (err.code === 'LIMIT_FILE_SIZE') {
      const message = isAvatar
        ? 'Ukuran foto maksimal 5 MB.'
        : 'Ukuran file melebihi batas.';

      return res.status(413).json({
        code: 'FILE_TOO_LARGE',
        message,
        fields: { [field]: message },
      });
    }

    if (
      err.code === 'LIMIT_FILE_COUNT' ||
      err.code === 'LIMIT_UNEXPECTED_FILE'
    ) {
      const message = isAvatar
        ? 'Pilih satu foto profil dengan format JPG atau PNG.'
        : 'Jumlah file melebihi batas, atau nama field salah (gunakan "files").';

      return res.status(422).json({
        code: 'VALIDATION_ERROR',
        message,
        fields: { [field]: message },
      });
    }

    return res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Permintaan unggahan tidak valid.',
      fields: { [field]: 'Permintaan unggahan tidak valid.' },
    });
  }

  if (err.type === 'entity.parse.failed') {
    return res
      .status(400)
      .json({ code: 'VALIDATION_ERROR', message: 'Format JSON tidak valid.' });
  }

  console.error(err);

  return res
    .status(500)
    .json({ code: 'SERVER_ERROR', message: 'Terjadi kesalahan pada server.' });
}
