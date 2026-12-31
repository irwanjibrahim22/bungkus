/** Ralat yang mesejnya selamat dan berguna untuk ditunjukkan terus kepada pengguna. */
export class AppError extends Error {}

export function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function u32(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

export const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const utf8 = (text) => new TextEncoder().encode(text);

export function slugify(text) {
  return text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
}
