import { ApiError } from './errors.js';

const str = (value) => (typeof value === 'string' ? value : '');

function parseTime(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return null;
  }

  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

export function validateSchedule(input = {}) {
  const body =
    input !== null && typeof input === 'object' && !Array.isArray(input)
      ? input
      : {};

  const dayOfWeek = body.dayOfWeek;
  const startTime = str(body.startTime).trim();
  const endTime = str(body.endTime).trim();
  const rawRoom = body.room;
  const room = str(rawRoom).trim();
  const fields = {};

  if (
    rawRoom !== undefined &&
    rawRoom !== null &&
    typeof rawRoom !== 'string'
  ) {
    fields.room = 'Ruang kelas harus berupa teks.';
  }

  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) {
    fields.dayOfWeek = 'Pilih hari antara Senin dan Minggu.';
  }

  const startMinutes = parseTime(startTime);
  const endMinutes = parseTime(endTime);

  if (startMinutes === null) {
    fields.startTime = 'Waktu mulai harus menggunakan format HH:mm.';
  }

  if (endMinutes === null) {
    fields.endTime = 'Waktu selesai harus menggunakan format HH:mm.';
  } else if (startMinutes !== null && endMinutes <= startMinutes) {
    fields.endTime = 'Waktu selesai harus setelah waktu mulai.';
  }

  if (room.includes('\u0000')) {
    fields.room = 'Ruang kelas memuat karakter yang tidak diizinkan.';
  } else if ([...room].length > 100) {
    fields.room = 'Ruang kelas maksimal 100 karakter.';
  }

  if (Object.keys(fields).length > 0) {
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      Object.values(fields)[0],
      fields,
    );
  }

  return {
    dayOfWeek,
    startTime,
    endTime,
    room: room || null,
  };
}