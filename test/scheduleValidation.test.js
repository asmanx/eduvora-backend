import assert from 'node:assert/strict';
import { test } from 'node:test';

import { validateSchedule } from '../src/scheduleValidation.js';

function gagal(input, field) {
  assert.throws(
    () => validateSchedule(input),
    (err) =>
      err.status === 422 &&
      err.code === 'VALIDATION_ERROR' &&
      typeof err.fields?.[field] === 'string',
  );
}

test('jadwal valid dengan ruang kelas', () => {
  assert.deepEqual(
    validateSchedule({
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '09:30',
      room: '  Ruang A  ',
    }),
    {
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '09:30',
      room: 'Ruang A',
    },
  );
});

test('ruang kelas boleh tidak diisi', () => {
  assert.equal(
    validateSchedule({
      dayOfWeek: 2,
      startTime: '10:00',
      endTime: '11:00',
    }).room,
    null,
  );

  assert.equal(
    validateSchedule({
      dayOfWeek: 2,
      startTime: '10:00',
      endTime: '11:00',
      room: '   ',
    }).room,
    null,
  );

  assert.equal(
    validateSchedule({
      dayOfWeek: 2,
      startTime: '10:00',
      endTime: '11:00',
      room: null,
    }).room,
    null,
  );
});

test('hari harus berupa bilangan bulat 1 sampai 7', () => {
  gagal({ dayOfWeek: 0, startTime: '08:00', endTime: '09:00' }, 'dayOfWeek');
  gagal({ dayOfWeek: 8, startTime: '08:00', endTime: '09:00' }, 'dayOfWeek');
  gagal({ dayOfWeek: 1.5, startTime: '08:00', endTime: '09:00' }, 'dayOfWeek');
});

test('format waktu harus HH:mm yang valid', () => {
  gagal({ dayOfWeek: 1, startTime: '8:00', endTime: '09:00' }, 'startTime');
  gagal({ dayOfWeek: 1, startTime: '08:60', endTime: '09:00' }, 'startTime');
  gagal({ dayOfWeek: 1, startTime: '08:00', endTime: '24:00' }, 'endTime');
});

test('waktu selesai harus setelah waktu mulai', () => {
  gagal({ dayOfWeek: 1, startTime: '09:00', endTime: '09:00' }, 'endTime');
  gagal({ dayOfWeek: 1, startTime: '10:00', endTime: '09:00' }, 'endTime');
});

test('ruang kelas maksimal 100 karakter', () => {
  gagal({
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '09:00',
    room: 'A'.repeat(101),
  }, 'room');

  assert.equal(
    validateSchedule({
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '09:00',
      room: 'A'.repeat(100),
    }).room.length,
    100,
  );
});

test('ruang kelas menolak karakter NUL dan tipe non-teks', () => {
  gagal({
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '09:00',
    room: 'Ruang\u0000A',
  }, 'room');

  gagal({
    dayOfWeek: 1,
    startTime: '08:00',
    endTime: '09:00',
    room: 123,
  }, 'room');
});

test('request tanpa data ditolak', () => {
  gagal(undefined, 'dayOfWeek');
});