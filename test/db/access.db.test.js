import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';

import { findClassAccess, findMaterialAccess } from '../../src/access.js';
import {
  addMember,
  assertTestDatabase,
  createClass,
  createMaterial,
  createUser,
  deleteUsers,
  pool,
} from './helper.js';

const ditolak = (kode, status) => (err) =>
  err.status === status && err.code === kode;

describe('akses pada PostgreSQL sungguhan', () => {
  const f = {};
  const userIds = [];

  before(async () => {
    await assertTestDatabase();
    f.guru = await createUser(pool, 'guru');
    f.siswa = await createUser(pool, 'siswa');
    f.asing = await createUser(pool, 'siswa');
    userIds.push(f.guru.id, f.siswa.id, f.asing.id);
    f.classId = await createClass(pool, f.guru.id);
    await addMember(pool, f.classId, f.siswa.id);
    f.materialId = await createMaterial(pool, f.classId, f.guru.id);
  });

  after(async () => {
    try {
      await deleteUsers(pool, userIds);
      const sisa = await pool.query(
        "SELECT count(*)::int AS n FROM users WHERE username LIKE 'tes\\_%'",
      );
      assert.equal(sisa.rows[0].n, 0, 'masih ada data tes yang tersisa');
    } finally {
      await pool.end();
    }
  });

  test('findClassAccess: guru pengampu', async () => {
    const r = await findClassAccess(pool, f.classId, f.guru);
    assert.equal(r.role, 'pengampu');
    assert.equal(r.class.id, f.classId);
  });

  test('findClassAccess: siswa anggota', async () => {
    const r = await findClassAccess(pool, f.classId, f.siswa);
    assert.equal(r.role, 'anggota');
  });

  test('findClassAccess: pengguna asing 404', async () => {
    await assert.rejects(
      findClassAccess(pool, f.classId, f.asing),
      ditolak('CLASS_NOT_FOUND', 404),
    );
  });

  test('findClassAccess: kelas tidak ada 404', async () => {
    await assert.rejects(
      findClassAccess(pool, randomUUID(), f.guru),
      ditolak('CLASS_NOT_FOUND', 404),
    );
  });

  test('findMaterialAccess: guru pengampu', async () => {
    const r = await findMaterialAccess(pool, f.materialId, f.guru);
    assert.equal(r.role, 'pengampu');
    assert.equal(r.material.id, f.materialId);
    assert.equal(r.material.class_id, f.classId);
  });

  test('findMaterialAccess: siswa anggota', async () => {
    const r = await findMaterialAccess(pool, f.materialId, f.siswa);
    assert.equal(r.role, 'anggota');
  });

  test('findMaterialAccess: pengguna asing 404', async () => {
    await assert.rejects(
      findMaterialAccess(pool, f.materialId, f.asing),
      ditolak('MATERIAL_NOT_FOUND', 404),
    );
  });

  test('findMaterialAccess: materi tidak ada 404', async () => {
    await assert.rejects(
      findMaterialAccess(pool, randomUUID(), f.guru),
      ditolak('MATERIAL_NOT_FOUND', 404),
    );
  });
});