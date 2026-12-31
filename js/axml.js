// Menyunting AndroidManifest.xml binari: menukar rentetan dan versionCode tanpa aapt.
import { concat, u32, view } from './util.js';

const STRING_POOL = 0x0001;
const RESOURCE_MAP = 0x0180;
const START_ELEMENT = 0x0102;
const UTF8_FLAG = 0x100;
const ATTR_VERSION_CODE = 0x0101021b;

function readPool(chunk) {
  const dv = view(chunk);
  const count = dv.getUint32(8, true);
  if (dv.getUint32(12, true) !== 0 || dv.getUint32(16, true) & UTF8_FLAG) {
    throw new Error('Format string pool templat tidak dijangka');
  }
  const start = dv.getUint32(20, true);
  const strings = [];
  for (let i = 0; i < count; i++) {
    let at = start + dv.getUint32(28 + i * 4, true);
    let len = dv.getUint16(at, true);
    at += 2;
    if (len & 0x8000) {
      len = ((len & 0x7fff) << 16) | dv.getUint16(at, true);
      at += 2;
    }
    strings.push(new TextDecoder('utf-16le').decode(chunk.subarray(at, at + len * 2)));
  }
  return strings;
}

function writePool(strings) {
  const offsets = [];
  const data = [];
  let at = 0;
  for (const s of strings) {
    if (s.length > 0x7fff) throw new Error('Rentetan terlalu panjang');
    const bytes = new Uint8Array(4 + s.length * 2);
    const dv = view(bytes);
    dv.setUint16(0, s.length, true);
    for (let i = 0; i < s.length; i++) dv.setUint16(2 + i * 2, s.charCodeAt(i), true);
    offsets.push(u32(at));
    data.push(bytes);
    at += bytes.length;
  }
  if (at % 4) data.push(new Uint8Array(4 - (at % 4)));
  const body = concat([...offsets, ...data]);
  const head = new Uint8Array(28);
  const dv = view(head);
  dv.setUint16(0, STRING_POOL, true);
  dv.setUint16(2, 28, true);
  dv.setUint32(4, 28 + body.length, true);
  dv.setUint32(8, strings.length, true);
  dv.setUint32(20, 28 + strings.length * 4, true);
  return concat([head, body]);
}

/**
 * @param {Uint8Array} xml
 * @param {{strings: Record<string, string>, versionCode: number}} edits
 */
export function editManifest(xml, { strings, versionCode }) {
  const src = view(xml);
  const chunks = [];
  let resourceIds = [];
  let patchedVersion = false;
  const pending = new Set(Object.keys(strings));

  for (let at = 8; at < xml.length; ) {
    const type = src.getUint16(at, true);
    const size = src.getUint32(at + 4, true);
    let chunk = xml.slice(at, at + size);
    const dv = view(chunk);

    if (type === STRING_POOL) {
      chunk = writePool(readPool(chunk).map((s) => {
        if (!Object.hasOwn(strings, s)) return s;
        pending.delete(s);
        return strings[s];
      }));
    } else if (type === RESOURCE_MAP) {
      for (let i = 8; i < size; i += 4) resourceIds.push(dv.getUint32(i, true));
    } else if (type === START_ELEMENT) {
      const first = 16 + dv.getUint16(24, true);
      const step = dv.getUint16(26, true);
      const count = dv.getUint16(28, true);
      for (let i = 0; i < count; i++) {
        const attr = first + i * step;
        if (resourceIds[dv.getUint32(attr + 4, true)] === ATTR_VERSION_CODE) {
          dv.setUint32(attr + 16, versionCode, true);
          patchedVersion = true;
        }
      }
    }
    chunks.push(chunk);
    at += size;
  }

  if (pending.size || !patchedVersion) throw new Error('Templat tidak sepadan dengan penyunting manifest');
  const body = concat(chunks);
  return concat([xml.slice(0, 4), u32(8 + body.length), body]);
}
