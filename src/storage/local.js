import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

// Key hanya boleh berupa UUID huruf kecil. Nama file dari pengguna tidak
// pernah dipakai sebagai nama di disk, dan path traversal otomatis tertolak.
const KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function newStorageKey() {
  return randomUUID();
}

export function createLocalStorage(rootDir) {
  const root = path.resolve(rootDir);

  function pathFor(key) {
    if (typeof key !== 'string' || !KEY_RE.test(key)) {
      throw new Error('Storage key tidak valid.');
    }
    const full = path.join(root, key);
    // Lapis kedua: hasil path harus langsung berada di dalam folder root.
    if (path.dirname(full) !== root) {
      throw new Error('Storage key tidak valid.');
    }
    return full;
  }

  return {
    /** Menulis stream ke disk. Tidak menimpa file yang sudah ada. */
    async save(key, stream) {
      const target = pathFor(key);
      await mkdir(root, { recursive: true });
      try {
        await pipeline(stream, createWriteStream(target, { flags: 'wx' }));
      } catch (err) {
        // Jangan hapus file milik key yang sudah ada (EEXIST).
        if (err.code !== 'EEXIST') await unlink(target).catch(() => {});
        throw err;
      }
      const { size } = await stat(target);
      return { size };
    },

    /** Mengembalikan { stream, size }, atau null jika file tidak ada. */
    async open(key) {
      const target = pathFor(key);
      try {
        const { size } = await stat(target);
        return { stream: createReadStream(target), size };
      } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
      }
    },

    /** Menghapus file. Tidak error jika file memang sudah tidak ada. */
    async remove(key) {
      try {
        await unlink(pathFor(key));
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    },
  };
}