import { ApiError } from './errors.js';
import {
  MAX_ATTACHMENTS_PER_MATERIAL,
  sanitizeDisplayName,
} from './uploadPolicy.js';

export const MAX_MATERIAL_BODY = 5000;
const MAX_URL_LENGTH = 2048;

const str = (v) => (typeof v === 'string' ? v : '');

// PostgreSQL menghitung karakter per code point (char_length), bukan unit UTF-16.
const charLength = (s) => [...s].length;
const hasNul = (s) => s.includes('\u0000');

function fail(fields) {
  throw new ApiError(
    422,
    'VALIDATION_ERROR',
    Object.values(fields)[0],
    fields,
  );
}

// Mengembalikan { link } jika valid, atau { error } berisi pesan untuk pengguna.
function checkLink(item) {
  const raw = str(item?.url).trim();
  if (!raw) return { error: 'URL wajib diisi.' };
  if (raw.length > MAX_URL_LENGTH) {
    return { error: `URL maksimal ${MAX_URL_LENGTH} karakter.` };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { error: 'URL tidak valid.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'URL harus diawali http:// atau https://.' };
  }
  if (parsed.username || parsed.password) {
    return { error: 'URL tidak boleh memuat username atau password.' };
  }
  if (parsed.href.length > MAX_URL_LENGTH) {
    return { error: `URL maksimal ${MAX_URL_LENGTH} karakter.` };
  }

  const name = sanitizeDisplayName(
    str(item?.name).trim() || parsed.hostname,
  );

  return { link: { url: parsed.href, name } };
}

export function validateCreateMaterial(body = {}) {
  const input =
    body !== null &&
    typeof body === 'object' &&
    !Array.isArray(body)
      ? body
      : {};

  const title = str(input.title).trim().replace(/\s+/g, ' ');
  const text = str(input.body).trim();

  const fields = {};

  if (hasNul(title)) {
    fields.title = 'Judul materi memuat karakter yang tidak diizinkan.';
  } else if (charLength(title) < 2 || charLength(title) > 100) {
    fields.title = 'Judul materi harus 2-100 karakter.';
  }

  if (hasNul(text)) {
    fields.body = 'Isi materi memuat karakter yang tidak diizinkan.';
  } else if (charLength(text) > MAX_MATERIAL_BODY) {
    fields.body = `Isi materi maksimal ${MAX_MATERIAL_BODY} karakter.`;
  }

  const links = [];

  if (input.links !== undefined) {
    if (!Array.isArray(input.links)) {
      fields.links = 'Daftar link harus berupa array.';
    } else if (input.links.length > MAX_ATTACHMENTS_PER_MATERIAL) {
      fields.links = `Maksimal ${MAX_ATTACHMENTS_PER_MATERIAL} lampiran per materi.`;
    } else {
      for (const [i, item] of input.links.entries()) {
        const result = checkLink(item);

        if (result.error) {
          fields.links = `Link ke-${i + 1}: ${result.error}`;
          break;
        }

        links.push(result.link);
      }
    }
  }

  if (Object.keys(fields).length > 0) fail(fields);

  return { title, body: text || null, links };
}
