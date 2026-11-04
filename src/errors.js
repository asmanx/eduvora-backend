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