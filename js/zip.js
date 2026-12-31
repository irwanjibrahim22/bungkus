// Pembaca dan penulis ZIP minimum. Penulis menjajarkan fail tak dimampat pada 4 bait,
// syarat Android 11+ untuk resources.arsc.
import { AppError, concat, utf8, view } from './util.js';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const ALIGN_EXTRA_ID = 0xd935; // sama seperti yang digunakan oleh apksigner
const DOS_DATE = 0x21; // 1980-01-01, supaya binaan boleh diulang

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return concat(parts);
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new AppError('Fail ZIP rosak: saiz sebenar melebihi saiz yang direkodkan.');
    }
    parts.push(value);
  }
}

function decodeName(raw) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    return new TextDecoder('windows-1252').decode(raw);
  }
}

/** @returns {{name: string, size: number, read: () => Promise<Uint8Array>}[]} */
export function readZip(bytes) {
  const dv = view(bytes);
  let end = bytes.length - 22;
  const lowest = Math.max(0, end - 0xffff);
  while (end >= lowest && dv.getUint32(end, true) !== EOCD) end--;
  if (end < lowest) throw new AppError('Fail ini bukan ZIP yang sah.');

  const count = dv.getUint16(end + 10, true);
  let at = dv.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) {
    throw new AppError('Format ZIP64 tidak disokong. Kurangkan saiz atau bilangan fail.');
  }

  const entries = [];
  try {
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(at, true) !== CENTRAL) throw new RangeError();
      const flags = dv.getUint16(at + 8, true);
      const method = dv.getUint16(at + 10, true);
      const crc = dv.getUint32(at + 16, true);
      const packed = dv.getUint32(at + 20, true);
      const size = dv.getUint32(at + 24, true);
      const nameLen = dv.getUint16(at + 28, true);
      const local = dv.getUint32(at + 42, true);
      const name = decodeName(bytes.subarray(at + 46, at + 46 + nameLen)).replace(/\\/g, '/');
      at += 46 + nameLen + dv.getUint16(at + 30, true) + dv.getUint16(at + 32, true);
      if (name.endsWith('/')) continue;

      entries.push({
        name,
        size,
        async read() {
          if (flags & 1) throw new AppError('ZIP ini dilindungi kata laluan. Buang kata laluan dahulu.');
          if (method !== 0 && method !== 8) {
            throw new AppError(`Kaedah mampatan "${name}" tidak disokong. Zip semula secara biasa.`);
          }
          let data;
          try {
            const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
            const raw = bytes.subarray(start, start + packed);
            data = method === 0 ? raw : await pipe(raw, new DecompressionStream('deflate-raw'), size);
          } catch (e) {
            if (e instanceof AppError) throw e;
            data = null;
          }
          if (!data || data.length !== size || crc32(data) !== crc) {
            throw new AppError(`Fail "${name}" dalam ZIP rosak.`);
          }
          return data;
        },
      });
    }
  } catch (e) {
    if (e instanceof RangeError) throw new AppError('Fail ZIP rosak atau tidak lengkap.');
    throw e;
  }
  return entries;
}

// Sudah termampat, atau perlu dibaca terus oleh Android.
const STORED = /(^resources\.arsc|\.(png|jpe?g|gif|webp|avif|mp3|m4a|aac|ogg|mp4|webm|woff2?|zip))$/i;

/**
 * Memulangkan tiga bahagian berasingan kerana tandatangan APK v2 disisipkan di antaranya.
 * @param {Map<string, Uint8Array>} files
 */
export async function writeZip(files) {
  const body = [];
  const central = [];
  let offset = 0;

  for (const [name, data] of files) {
    const nameBytes = utf8(name);
    let payload = data;
    let method = 0;
    if (!STORED.test(name)) {
      const packed = await pipe(data, new CompressionStream('deflate-raw'));
      if (packed.length < data.length) {
        payload = packed;
        method = 8;
      }
    }

    let extra = new Uint8Array(0);
    if (method === 0) {
      const base = offset + 30 + nameBytes.length + 6;
      extra = new Uint8Array(6 + ((4 - (base % 4)) % 4));
      const ev = view(extra);
      ev.setUint16(0, ALIGN_EXTRA_ID, true);
      ev.setUint16(2, extra.length - 4, true);
      ev.setUint16(4, 4, true);
    }

    const crc = crc32(data);
    // Medan yang dikongsi oleh pengepala setempat dan direktori pusat.
    const common = new Uint8Array(26);
    const cv = view(common);
    cv.setUint16(0, 20, true);
    cv.setUint16(2, 0x0800, true); // nama UTF-8
    cv.setUint16(4, method, true);
    cv.setUint16(8, DOS_DATE, true);
    cv.setUint32(10, crc, true);
    cv.setUint32(14, payload.length, true);
    cv.setUint32(18, data.length, true);
    cv.setUint16(22, nameBytes.length, true);
    cv.setUint16(24, extra.length, true);

    const local = new Uint8Array(4);
    view(local).setUint32(0, LOCAL, true);
    body.push(local, common, nameBytes, extra, payload);

    const head = new Uint8Array(6);
    view(head).setUint32(0, CENTRAL, true);
    view(head).setUint16(4, 20, true);
    const tail = new Uint8Array(14);
    view(tail).setUint32(10, offset, true);
    const centralCommon = common.slice();
    view(centralCommon).setUint16(24, 0, true); // tiada "extra" di direktori pusat
    central.push(head, centralCommon, tail, nameBytes);

    offset += 30 + nameBytes.length + extra.length + payload.length;
  }

  if (files.size >= 0xffff) throw new AppError('Terlalu banyak fail dalam projek (had 65,000).');
  const directory = concat(central);
  const eocd = new Uint8Array(22);
  const dv = view(eocd);
  dv.setUint32(0, EOCD, true);
  dv.setUint16(8, files.size, true);
  dv.setUint16(10, files.size, true);
  dv.setUint32(12, directory.length, true);
  dv.setUint32(16, offset, true);
  return { body: concat(body), directory, eocd };
}
