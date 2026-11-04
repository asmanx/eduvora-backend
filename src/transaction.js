import { pool } from './db.js';

/**
 * Menjalankan fn(client) dalam satu transaksi: COMMIT jika sukses,
 * ROLLBACK jika fn melempar error. Koneksi selalu dikembalikan ke pool.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // Koneksi dalam keadaan tidak jelas: buang, jangan dipakai ulang.
      broken = rollbackErr;
    }
    throw err;
  } finally {
    client.release(broken);
  }
}