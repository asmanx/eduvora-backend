import { ApiError } from './errors.js';

export const MAX_FLASHCARD_QUESTION = 500;
export const MAX_FLASHCARD_ANSWER = 10000;
export const MAX_FLASHCARD_SUBJECT = 60;

const charLength = (value) => [...value].length;

function fail(fields) {
  throw new ApiError(
    422,
    'VALIDATION_ERROR',
    Object.values(fields)[0],
    fields,
  );
}

function normalizeBody(body) {
  return body !== null &&
    typeof body === 'object' &&
    !Array.isArray(body)
    ? body
    : {};
}

function validateField(value, field, fields) {
  if (typeof value !== 'string') {
    fields[field] = `${field} harus berupa teks.`;
    return '';
  }

  const normalized = value.trim();

  if (normalized.includes('\u0000')) {
    fields[field] = `${field} memuat karakter yang tidak diizinkan.`;
    return normalized;
  }

  const length = charLength(normalized);

  if (
    field === 'question' &&
    (length < 2 || length > MAX_FLASHCARD_QUESTION)
  ) {
    fields.question =
      `Pertanyaan harus 2-${MAX_FLASHCARD_QUESTION} karakter.`;
  }

  if (
    field === 'answer' &&
    (length < 1 || length > MAX_FLASHCARD_ANSWER)
  ) {
    fields.answer =
      `Jawaban harus 1-${MAX_FLASHCARD_ANSWER} karakter.`;
  }

  if (
    field === 'subject' &&
    (length < 1 || length > MAX_FLASHCARD_SUBJECT)
  ) {
    fields.subject =
      `Mata pelajaran harus 1-${MAX_FLASHCARD_SUBJECT} karakter.`;
  }

  return normalized;
}

const FLASHCARD_FIELDS = ['question', 'answer', 'subject'];

export function validateCreateFlashcard(body = {}) {
  const input = normalizeBody(body);
  const fields = {};
  const data = {};

  for (const field of FLASHCARD_FIELDS) {
    data[field] = validateField(input[field], field, fields);
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return data;
}

export function validateUpdateFlashcard(body = {}) {
  const input = normalizeBody(body);
  const fields = {};
  const data = {};

  for (const field of FLASHCARD_FIELDS) {
    if (Object.hasOwn(input, field)) {
      data[field] = validateField(input[field], field, fields);
    }
  }

  if (Object.keys(data).length === 0 && Object.keys(fields).length === 0) {
    fields.flashcard = 'Minimal satu bagian flashcard harus diperbarui.';
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return data;
}