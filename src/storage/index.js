import { config } from '../config.js';
import { createLocalStorage, newStorageKey } from './local.js';

// Satu-satunya tempat yang tahu jenis penyimpanan. Untuk pindah ke S3 atau
// Cloudflare R2, ganti baris ini dengan implementasi yang punya method sama:
// save(key, stream), open(key), dan remove(key).
export const storage = createLocalStorage(config.uploadDir);
export { newStorageKey };