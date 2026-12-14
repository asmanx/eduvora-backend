import { ApiError } from './errors.js';

const str = (value) => (typeof value === 'string' ? value : '');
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

function normalizeText(value) {
  return str(value).trim().replace(/\s+/g, ' ');
}

function validateQuestions(input, fields) {
  if (!Array.isArray(input)) {
    fields.questions = 'Daftar soal harus berupa array.';
    return [];
  }

  if (input.length < 1 || input.length > 100) {
    fields.questions = 'Quiz harus memiliki 1-100 soal.';
    return [];
  }

  const questions = [];

  for (const [index, item] of input.entries()) {
    const number = index + 1;
    const prompt = str(item?.prompt).trim();
    const rawType = str(item?.type);
    const type =
      rawType === 'multipleChoice' || rawType === 'multiple_choice'
        ? 'multiple_choice'
        : rawType === 'essay'
          ? 'essay'
          : null;

    const points = item?.points ?? 1;

    if (!type) {
      fields.questions = `Tipe soal ke-${number} tidak valid.`;
      break;
    }

    if (hasNul(prompt) || charLength(prompt) < 1 || charLength(prompt) > 5000) {
      fields.questions = `Pertanyaan ke-${number} harus 1-5000 karakter.`;
      break;
    }

    if (!Number.isInteger(points) || points < 1 || points > 100000) {
      fields.questions = `Poin soal ke-${number} harus 1-100000.`;
      break;
    }

    if (type === 'essay') {
      questions.push({
        prompt,
        type,
        points,
        options: [],
        correctOptionIndex: null,
      });
      continue;
    }

    if (!Array.isArray(item?.options) ||
        item.options.length < 2 ||
        item.options.length > 6) {
      fields.questions = `Soal pilihan ganda ke-${number} harus memiliki 2-6 pilihan.`;
      break;
    }

    const options = [];

    for (const [optionIndex, option] of item.options.entries()) {
      const text = str(option?.text).trim();

      if (hasNul(text) || charLength(text) < 1 || charLength(text) > 500) {
        fields.questions = `Pilihan ${optionIndex + 1} pada soal ke-${number} harus 1-500 karakter.`;
        break;
      }

      options.push({ text });
    }

    if (fields.questions) break;

    const correctOptionIndex = item.correctOptionIndex;

    if (
      !Number.isInteger(correctOptionIndex) ||
      correctOptionIndex < 0 ||
      correctOptionIndex >= options.length
    ) {
      fields.questions = `Jawaban benar soal ke-${number} tidak valid.`;
      break;
    }

    questions.push({
      prompt,
      type,
      points,
      options,
      correctOptionIndex,
    });
  }

  return questions;
}

export function validateCreateAssessment(body = {}) {
  const input =
    body !== null && typeof body === 'object' && !Array.isArray(body)
      ? body
      : {};

  const fields = {};

  const type = str(input.type).trim();
  const title = normalizeText(input.title);
  const description = str(input.description).trim();
  const instruction = str(input.instruction).trim();
  const status = input.status === undefined
    ? 'draft'
    : str(input.status).trim();

  const durationMinutes = input.durationMinutes ?? 0;
  const attemptLimit = input.attemptLimit ?? 1;
  const assignmentPoints = input.assignmentPoints ?? 100;

  if (!['quiz', 'assignment'].includes(type)) {
    fields.type = 'Jenis Assessment tidak valid.';
  }

  if (
    hasNul(title) ||
    charLength(title) < 2 ||
    charLength(title) > 150
  ) {
    fields.title = 'Judul harus 2-150 karakter.';
  }

  if (hasNul(description) || charLength(description) > 10000) {
    fields.description = 'Deskripsi maksimal 10000 karakter.';
  }

  if (hasNul(instruction) || charLength(instruction) > 10000) {
    fields.instruction = 'Instruksi maksimal 10000 karakter.';
  }

  if (!['draft', 'published'].includes(status)) {
    fields.status = 'Status awal harus draft atau published.';
  }

  if (
    !Number.isInteger(attemptLimit) ||
    attemptLimit < 1 ||
    attemptLimit > 100
  ) {
    fields.attemptLimit = 'Batas percobaan harus 1-100.';
  }

  if (type === 'quiz') {
    if (
      !Number.isInteger(durationMinutes) ||
      durationMinutes < 1 ||
      durationMinutes > 1440
    ) {
      fields.durationMinutes = 'Durasi quiz harus 1-1440 menit.';
    }
  } else if (type === 'assignment' && durationMinutes !== 0) {
    fields.durationMinutes = 'Durasi tugas harus 0.';
  }

  if (
    !Number.isInteger(assignmentPoints) ||
    assignmentPoints < 1 ||
    assignmentPoints > 100000
  ) {
    fields.assignmentPoints = 'Nilai maksimal tugas harus 1-100000.';
  }

  let dueDate = null;

  if (input.dueDate !== undefined && input.dueDate !== null &&
      input.dueDate !== '') {
    if (
      typeof input.dueDate !== 'string' ||
      !Number.isFinite(Date.parse(input.dueDate))
    ) {
      fields.dueDate = 'Tanggal tenggat tidak valid.';
    } else {
      dueDate = new Date(input.dueDate);
    }
  }

  let questions = [];

  if (type === 'quiz') {
    questions = validateQuestions(input.questions, fields);
  } else if (
    input.questions !== undefined &&
    (!Array.isArray(input.questions) || input.questions.length > 0)
  ) {
    fields.questions = 'Tugas tidak menggunakan daftar soal quiz.';
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return {
    type,
    title,
    description,
    instruction,
    status,
    durationMinutes: type === 'quiz' ? durationMinutes : 0,
    attemptLimit,
    assignmentPoints,
    dueDate,
    questions,
  };
}
