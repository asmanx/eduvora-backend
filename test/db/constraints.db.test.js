import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import {
  assertTestDatabase,
  createClass,
  createMaterial,
  createUser,
  inTx,
  pool,
} from './helper.js';

// Membuat guru, kelas, dan materi di dalam transaksi (akan di-rollback).
async function siapkanMateri(client) {
  const guru = await createUser(client, 'guru');
  const classId = await createClass(client, guru.id);
  return createMaterial(client, classId, guru.id);
}

const tambahLink = (client, materialId, url) =>
  client.query(
    `INSERT INTO material_attachments (material_id, kind, name, url)
     VALUES ($1, 'link', 'tes', $2)`,
    [materialId, url],
  );

const urlPanjang = (n) => {
  const awal = 'https://example.com/';
  return awal + 'a'.repeat(n - awal.length);
};

describe('constraint database pada PostgreSQL sungguhan', () => {
  before(assertTestDatabase);
  after(() => pool.end());

  test('kind yang tidak valid ditolak (CHECK, bukan kolom kepanjangan)', async () => {
    await inTx(async (client) => {
      const materialId = await siapkanMateri(client);
      // 'item' tepat 4 karakter, jadi lolos VARCHAR(4) dan hanya CHECK yang bisa menolak.
      await assert.rejects(
        client.query(
          `INSERT INTO material_attachments (material_id, kind, name, url)
           VALUES ($1, 'item', 'tes', 'https://example.com/')`,
          [materialId],
        ),
        (err) => err.code === '23514',
      );
    });
  });

  test('URL tepat 2048 karakter diterima', async () => {
    await inTx(async (client) => {
      const materialId = await siapkanMateri(client);
      const url = urlPanjang(2048);
      assert.equal(url.length, 2048);
      await tambahLink(client, materialId, url);
      const { rows } = await client.query(
        'SELECT char_length(url) AS n FROM material_attachments WHERE material_id = $1',
        [materialId],
      );
      assert.equal(rows[0].n, 2048);
    });
  });

  test('URL 2049 karakter ditolak oleh constraint kind_fields', async () => {
    await inTx(async (client) => {
      const materialId = await siapkanMateri(client);
      const url = urlPanjang(2049);
      assert.equal(url.length, 2049);
      await assert.rejects(
        tambahLink(client, materialId, url),
        (err) =>
          err.code === '23514' &&
          err.constraint === 'material_attachments_kind_fields_check',
      );
    });
  });

  test('menghapus materi menghapus semua lampirannya (cascade)', async () => {
    await inTx(async (client) => {
      const materialId = await siapkanMateri(client);
      await tambahLink(client, materialId, 'https://example.com/a');
      await tambahLink(client, materialId, 'https://example.com/b');
      await client.query(
        `INSERT INTO material_attachments
           (material_id, kind, name, storage_key, mime_type, size_bytes)
         VALUES ($1, 'file', 'a.pdf', $2, 'application/pdf', 1024)`,
        [materialId, `kunci-tes-${materialId}`],
      );

      const hitung = async () =>
        (
          await client.query(
            'SELECT count(*)::int AS n FROM material_attachments WHERE material_id = $1',
            [materialId],
          )
        ).rows[0].n;

      assert.equal(await hitung(), 3);
      await client.query('DELETE FROM materials WHERE id = $1', [materialId]);
      assert.equal(await hitung(), 0);
      const m = await client.query('SELECT 1 FROM materials WHERE id = $1', [
        materialId,
      ]);
      assert.equal(m.rowCount, 0);
    });
  });
});