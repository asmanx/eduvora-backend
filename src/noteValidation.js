import { ApiError } from './errors.js';

export const MAX_NOTE_TITLE = 100;
export const MAX_NOTE_SUBJECT = 60;
export const MAX_NOTE_CONTENT = 10000;

const charLength = (value) => [...value].length;
const hasNul = (value) => value.includes('\u0000');

function fail(fields) {
  throw new ApiError(
    422,
    'VALIDATION_ERROR',
    Object.values(fields)[0],
    fields,
  );
}

function validateField(value, field, fields) {
  if (typeof value !== 'string') {
    fields[field] = `${field} harus berupa teks.`;
    return '';
  }

  const normalized = value.trim();

  if (hasNul(normalized)) {
    fields[field] = `${field} memuat karakter yang tidak diizinkan.`;
    return normalized;
  }

  const length = charLength(normalized);

  if (field === 'title' && (length < 2 || length > MAX_NOTE_TITLE)) {
    fields.title = `Judul catatan harus 2-${MAX_NOTE_TITLE} karakter.`;
  }

  if (
    field === 'subject' &&
    (length < 1 || length > MAX_NOTE_SUBJECT)
  ) {
    fields.subject =
      `Mata pelajaran harus 1-${MAX_NOTE_SUBJECT} karakter.`;
  }

  if (
    field === 'content' &&
    (length < 1 || length > MAX_NOTE_CONTENT)
  ) {
    fields.content =
      `Isi catatan harus 1-${MAX_NOTE_CONTENT} karakter.`;
  }

  return normalized;
}

const NOTE_FIELDS = ['title', 'subject', 'content'];

function normalizeBody(body) {
  return body !== null &&
    typeof body === 'object' &&
    !Array.isArray(body)
    ? body
    : {};
}

export function validateCreateNote(body = {}) {
  const input = normalizeBody(body);
  const fields = {};
  const data = {};

  for (const field of NOTE_FIELDS) {
    data[field] = validateField(input[field], field, fields);
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return data;
}

export function validateUpdateNote(body = {}) {
  const input = normalizeBody(body);
  const fields = {};
  const data = {};

  for (const field of NOTE_FIELDS) {
    if (Object.hasOwn(input, field)) {
      data[field] = validateField(input[field], field, fields);
    }
  }

  if (Object.hasOwn(input, 'isPinned')) {
    if (typeof input.isPinned !== 'boolean') {
      fields.isPinned = 'Status pin harus berupa boolean.';
    } else {
      data.isPinned = input.isPinned;
    }
  }

  if (Object.keys(data).length === 0 && Object.keys(fields).length === 0) {
    fields.note = 'Minimal satu bagian catatan harus diperbarui.';
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return data;
}