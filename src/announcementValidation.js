import { ApiError } from './errors.js';

const MAX_TITLE = 100;
const MAX_BODY = 5000;

const str = (value) => (typeof value === 'string' ? value : '');
const charLength = (value) => [...value].length;

export function validateCreateAnnouncement(body = {}) {
  const input =
    body !== null && typeof body === 'object' && !Array.isArray(body)
      ? body
      : {};

  const title = str(input.title).trim().replace(/\s+/g, ' ');
  const text = str(input.body).trim();
  const fields = {};

  if (title.includes('\u0000')) {
    fields.title = 'Judul pengumuman memuat karakter yang tidak diizinkan.';
  } else if (charLength(title) < 2 || charLength(title) > MAX_TITLE) {
    fields.title = `Judul pengumuman harus 2-${MAX_TITLE} karakter.`;
  }

  if (text.includes('\u0000')) {
    fields.body = 'Isi pengumuman memuat karakter yang tidak diizinkan.';
  } else if (charLength(text) < 1 || charLength(text) > MAX_BODY) {
    fields.body = `Isi pengumuman harus 1-${MAX_BODY} karakter.`;
  }

  if (Object.keys(fields).length > 0) {
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      Object.values(fields)[0],
      fields,
    );
  }

  return { title, body: text };
}
