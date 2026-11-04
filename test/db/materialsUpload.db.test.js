import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import jwt from 'jsonwebtoken';

import {
  addMember,
  assertTestDatabase,
  createClass,
  createMaterial,
  createUser,
  deleteUsers,
  pool,
} from './helper.js';

const { app } = await import('../../src/app.js');
const { config } = await import('../../src/config.js');
const { storage } = await import('../../src/storage/index.js');

const userIds = [];
const materialIds = [];

let server;
let base;
let guru;
let guruLain;
let siswa;
let asing;
let uploadedAttachmentId;
let downloadAttachmentId;
let downloadMaterialId;
let classId;
let classLainId;
let materialId;

const token = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });

const buatPdf = (nama = 'Laporan.pdf') => {
  const form = new FormData();
  const isi = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');

  form.append(
    'files',
    new Blob([isi], { type: 'application/pdf' }),
    nama,
  );

  return form;
};

async function upload(pathname, { user, form } = {}) {
  const res = await fetch(base + pathname, {
    method: 'POST',
    headers: user
      ? { Authorization: `Bearer ${token(user)}` }
      : {},
    body: form ?? buatPdf(),
  });

  return {
    status: res.status,
    json: await res.json(),
  };
}

async function download(pathname, { user } = {}) {
  const res = await fetch(base + pathname, {
    headers: user
      ? { Authorization: `Bearer ${token(user)}` }
      : {},
  });

  return {
    status: res.status,
    headers: res.headers,
    body: Buffer.from(await res.arrayBuffer()),
  };
}
const endpoint = () =>
  `/api/classes/${classId}/materials/${materialId}/attachments`;

const downloadEndpoint = () =>
  `/api/classes/${classId}/materials/${downloadMaterialId}/attachments`;

async function daftarStorage() {
  try {
    return new Set(await readdir(config.uploadDir));
  } catch (err) {
    if (err.code === 'ENOENT') return new Set();
    throw err;
  }
}

before(async () => {
  await assertTestDatabase();

  guru = await createUser(pool, 'guru');
  guruLain = await createUser(pool, 'guru');
  siswa = await createUser(pool, 'siswa');
  asing = await createUser(pool, 'siswa');

  userIds.push(guru.id, guruLain.id, siswa.id, asing.id);

  classId = await createClass(pool, guru.id);
  classLainId = await createClass(pool, guru.id);
  await addMember(pool, classId, siswa.id);

  materialId = await createMaterial(pool, classId, guru.id);
  materialIds.push(materialId);

  server = app.listen(0);
  await once(server, 'listening');

  base = `http://127.0.0.1:${server.address().port}`;

  downloadMaterialId = await createMaterial(pool, classId, guru.id);
  materialIds.push(downloadMaterialId);

  const fixture = await upload(downloadEndpoint(), {
    user: guru,
    form: buatPdf("Laporan (guru's).pdf"),
  });

  assert.equal(fixture.status, 201, 'fixture download harus berhasil dibuat');
  assert.equal(fixture.json.attachments.length, 1);
  downloadAttachmentId = fixture.json.attachments[0].id;
});

after(async () => {
  server?.closeAllConnections();
  server?.close();

  if (materialIds.length > 0) {
    const { rows } = await pool.query(
      `SELECT storage_key
       FROM material_attachments
       WHERE material_id = ANY($1::uuid[])
         AND storage_key IS NOT NULL`,
      [materialIds],
    );

    await Promise.allSettled(
      rows.map((row) => storage.remove(row.storage_key)),
    );
  }

  await deleteUsers(pool, userIds);
  await pool.end();
});

test('guru pengampu mengunggah PDF: 201 dan metadata tersimpan', async () => {
  const { status, json } = await upload(endpoint(), {
    user: guru,
    form: buatPdf("Laporan (guru's).pdf"),
  });

  assert.equal(status, 201);
  assert.equal(json.attachments.length, 1);

  const attachment = json.attachments[0];
  uploadedAttachmentId = attachment.id;

  assert.equal(attachment.kind, 'file');
  assert.equal(attachment.name, "Laporan (guru's).pdf");
  assert.equal(attachment.mimeType, 'application/pdf');
  assert.ok(attachment.sizeBytes > 0);
  assert.ok(attachment.id);
  assert.ok(attachment.createdAt);

  assert.ok(
    !JSON.stringify(json).includes('storage_key'),
    'storage_key tidak boleh muncul dalam respons',
  );

  const { rows } = await pool.query(
    `SELECT storage_key, mime_type, size_bytes, kind
     FROM material_attachments
     WHERE id = $1`,
    [attachment.id],
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'file');
  assert.equal(rows[0].mime_type, 'application/pdf');
  assert.ok(Number(rows[0].size_bytes) > 0);

  const opened = await storage.open(rows[0].storage_key);
  assert.ok(opened, 'file fisik harus ditemukan');
  assert.equal(opened.size, Number(rows[0].size_bytes));
  const chunks = [];

  for await (const chunk of opened.stream) {
    chunks.push(chunk);
  }

  const isi = Buffer.concat(chunks).toString();

  assert.ok(isi.startsWith('%PDF-1.4'));
});

test('tanpa token: 401 dan file tidak disimpan', async () => {
  const sebelum = await daftarStorage();

  const { status, json } = await upload(endpoint());

  assert.equal(status, 401);
  assert.equal(json.code, 'INVALID_TOKEN');

  assert.deepEqual(await daftarStorage(), sebelum);
});

test('siswa tidak boleh mengunggah file: 403', async () => {
  const sebelum = await daftarStorage();

  const { status, json } = await upload(endpoint(), {
    user: siswa,
  });

  assert.equal(status, 403);
  assert.equal(json.code, 'FORBIDDEN');

  assert.deepEqual(await daftarStorage(), sebelum);
});

test('guru lain yang bukan pengampu tidak boleh mengunggah: 404', async () => {
  const sebelum = await daftarStorage();

  const { status, json } = await upload(endpoint(), {
    user: guruLain,
  });

  assert.equal(status, 404);
  assert.deepEqual(await daftarStorage(), sebelum);
});

test('materi dari kelas berbeda tidak dapat diakses melalui URL kelas ini: 404', async () => {
  const materiKelasLain = await createMaterial(
    pool,
    classLainId,
    guru.id,
  );

  materialIds.push(materiKelasLain);

  const sebelum = await daftarStorage();

  const { status, json } = await upload(
    `/api/classes/${classId}/materials/${materiKelasLain}/attachments`,
    { user: guru },
  );

  assert.equal(status, 404);
  assert.equal(json.code, 'MATERIAL_NOT_FOUND');

  assert.deepEqual(await daftarStorage(), sebelum);
});

test('field selain files tidak diterima', async () => {
  const form = new FormData();

  form.append(
    'attachment',
    new Blob(['%PDF-1.4\n%%EOF'], {
      type: 'application/pdf',
    }),
    'Laporan.pdf',
  );

  const sebelum = await daftarStorage();

  const { status, json } = await upload(endpoint(), {
    user: guru,
    form,
  });

  assert.equal(status, 422);
  assert.equal(json.code, 'VALIDATION_ERROR');

  assert.deepEqual(await daftarStorage(), sebelum);
});

test('maksimal 10 lampiran dihitung bersama lampiran link yang sudah ada', async () => {
  const inserted = await pool.query(
    `INSERT INTO material_attachments
       (material_id, kind, name, url)
     VALUES ($1, 'link', 'Referensi', 'https://example.com')
     RETURNING id`,
    [materialId],
  );

  const sebelum = await daftarStorage();

  const form = new FormData();

  for (let i = 0; i < 10; i++) {
    const isi = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');

    form.append(
      'files',
      new Blob([isi], { type: 'application/pdf' }),
      `Dokumen-${i + 1}.pdf`,
    );
  }

  const { status, json } = await upload(endpoint(), {
    user: guru,
    form,
  });

  assert.equal(status, 422);
  assert.equal(json.code, 'VALIDATION_ERROR');

  const count = await pool.query(
    `SELECT count(*)::int AS total
     FROM material_attachments
     WHERE material_id = $1`,
    [materialId],
  );

  assert.equal(count.rows[0].total, 2);
  assert.deepEqual(await daftarStorage(), sebelum);

  await pool.query(
    'DELETE FROM material_attachments WHERE id = $1',
    [inserted.rows[0].id],
  );
});

test('rollback database membersihkan file fisik yang sudah diunggah', async () => {
  const triggerName = 'test_force_upload_attachment_failure';
  const functionName = 'test_force_upload_attachment_failure_fn';

  const sebelum = await daftarStorage();

  try {
    await pool.query(
      `CREATE OR REPLACE FUNCTION ${functionName}()
       RETURNS trigger
       LANGUAGE plpgsql
       AS $$
       BEGIN
         IF NEW.name = 'ROLLBACK_SENTINEL.pdf' THEN
           RAISE EXCEPTION 'Forced upload rollback test';
         END IF;
         RETURN NEW;
       END;
       $$`,
    );

    await pool.query(
      `CREATE TRIGGER ${triggerName}
       BEFORE INSERT ON material_attachments
       FOR EACH ROW
       EXECUTE FUNCTION ${functionName}()`,
    );

    const { status, json } = await upload(endpoint(), {
      user: guru,
      form: buatPdf('ROLLBACK_SENTINEL.pdf'),
    });

    assert.equal(status, 500);
    assert.equal(json.code, 'SERVER_ERROR');

    const sesudah = await daftarStorage();

    assert.deepEqual(
      sesudah,
      sebelum,
      'file fisik tertinggal setelah transaksi database gagal',
    );

    const count = await pool.query(
      `SELECT count(*)::int AS total
       FROM material_attachments
       WHERE material_id = $1`,
      [materialId],
    );

    assert.equal(count.rows[0].total, 1);
  } finally {
    await pool.query(
      `DROP TRIGGER IF EXISTS ${triggerName} ON material_attachments`,
    );

    await pool.query(
      `DROP FUNCTION IF EXISTS ${functionName}()`,
    );
  }
});





test('guru pengampu dapat mengunduh PDF dengan header dan isi yang benar', async () => {

  const result = await download(
    `${downloadEndpoint()}/${downloadAttachmentId}/download`,
    { user: guru },
  );

  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'application/pdf');
  assert.equal(
    Number(result.headers.get('content-length')),
    result.body.length,
  );
  assert.match(
    result.headers.get('content-disposition'),
    /filename\*=UTF-8''Laporan%20%28guru%27s%29\.pdf/,
  );
  assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.ok(result.body.toString().startsWith('%PDF-1.4'));
});

test('siswa anggota kelas dapat mengunduh PDF', async () => {
  const result = await download(
    `${downloadEndpoint()}/${downloadAttachmentId}/download`,
    { user: siswa },
  );

  assert.equal(result.status, 200);
  assert.ok(result.body.toString().startsWith('%PDF-1.4'));
});

test('download tanpa token ditolak: 401', async () => {
  const result = await download(
    `${downloadEndpoint()}/${downloadAttachmentId}/download`,
  );

  assert.equal(result.status, 401);
});

test('siswa bukan anggota tidak dapat mengunduh: 404', async () => {
  const result = await download(
    `${downloadEndpoint()}/${downloadAttachmentId}/download`,
    { user: asing },
  );

  assert.equal(result.status, 404);
});

test('guru kelas lain tidak dapat mengunduh: 404', async () => {
  const result = await download(
    `${downloadEndpoint()}/${downloadAttachmentId}/download`,
    { user: guruLain },
  );

  assert.equal(result.status, 404);
});

test('materi kelas berbeda tidak dapat diakses melalui URL download: 404', async () => {
  const result = await download(
    `/api/classes/${classLainId}/materials/${downloadMaterialId}/attachments/${downloadAttachmentId}/download`,
    { user: guru },
  );

  assert.equal(result.status, 404);
});

test('lampiran yang tidak ditemukan menghasilkan 404', async () => {
  const result = await download(
    `${downloadEndpoint()}/00000000-0000-0000-0000-000000000000/download`,
    { user: guru },
  );

  assert.equal(result.status, 404);
});

test('lampiran link tidak dapat diunduh sebagai file', async () => {
  const inserted = await pool.query(
    `INSERT INTO material_attachments
       (material_id, kind, name, url)
     VALUES ($1, 'link', 'Referensi', 'https://example.com')
     RETURNING id`,
    [downloadMaterialId],
  );

  try {
    const result = await download(
      `${downloadEndpoint()}/${inserted.rows[0].id}/download`,
      { user: guru },
    );

    assert.equal(result.status, 404);
  } finally {
    await pool.query(
      'DELETE FROM material_attachments WHERE id = $1',
      [inserted.rows[0].id],
    );
  }
});

test('file fisik yang hilang menghasilkan 404', async () => {
  const found = await pool.query(
    `SELECT storage_key
     FROM material_attachments
     WHERE id = $1`,
    [downloadAttachmentId],
  );

  assert.equal(found.rowCount, 1);

  await storage.remove(found.rows[0].storage_key);

  const result = await download(
    `${downloadEndpoint()}/${downloadAttachmentId}/download`,
    { user: guru },
  );

  assert.equal(result.status, 404);
});
