// APK Signature Scheme v2: https://source.android.com/docs/security/features/apksigning/v2
import { concat, u32, utf8, view } from './util.js';

const CHUNK = 1024 * 1024;
const RSA_PKCS1_SHA256 = 0x0103;
const V2_BLOCK_ID = 0x7109871a;

const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const prefixed = (...parts) => {
  const body = concat(parts);
  return concat([u32(body.length), body]);
};
const u64 = (n) => concat([u32(n >>> 0), u32(Math.floor(n / 2 ** 32))]);

async function contentDigest(sections) {
  const digests = [];
  for (const section of sections) {
    for (let at = 0; at < section.length; at += CHUNK) {
      const piece = section.subarray(at, at + CHUNK);
      digests.push(await sha256(concat([Uint8Array.of(0xa5), u32(piece.length), piece])));
    }
  }
  return sha256(concat([Uint8Array.of(0x5a), u32(digests.length), ...digests]));
}

/**
 * @param {{body: Uint8Array, directory: Uint8Array, eocd: Uint8Array}} zip
 * @param {{privateKey: CryptoKey, certificate: Uint8Array, publicKey: Uint8Array}} signer
 * @returns {Promise<Uint8Array[]>} bahagian APK mengikut susunan
 */
export async function signApk({ body, directory, eocd }, signer) {
  // Offset direktori pusat dalam eocd menunjuk ke permulaan blok tandatangan semasa dicerna.
  const digest = await contentDigest([body, directory, eocd]);
  const signedData = concat([
    prefixed(prefixed(u32(RSA_PKCS1_SHA256), prefixed(digest))),
    prefixed(prefixed(signer.certificate)),
    prefixed(),
  ]);
  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer.privateKey, signedData));
  const v2 = prefixed(prefixed(
    prefixed(signedData),
    prefixed(prefixed(u32(RSA_PKCS1_SHA256), prefixed(signature))),
    prefixed(signer.publicKey),
  ));

  const pair = concat([u64(v2.length + 4), u32(V2_BLOCK_ID), v2]);
  const size = u64(pair.length + 8 + 16);
  const block = concat([size, pair, size, utf8('APK Sig Block 42')]);

  const finalEocd = eocd.slice();
  view(finalEocd).setUint32(16, body.length + block.length, true);
  return [body, block, directory, finalEocd];
}
