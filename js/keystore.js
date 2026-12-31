// Kunci dijana dan dibaca dalam browser sahaja. Fail .p12 serasi dengan keytool dan Android Studio.
import { AppError } from './util.js';

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const ALIAS = 'bungkus';
const forge = () => globalThis.forge;

const toBinary = (bytes) => forge().util.binary.raw.encode(bytes);
const toBytes = (binary) => forge().util.binary.raw.decode(binary);
const derBytes = (asn1) => toBytes(forge().asn1.toDer(asn1).getBytes());

async function makeSigner(key, cert) {
  const { pki } = forge();
  const pkcs8 = derBytes(pki.wrapRsaPrivateKey(pki.privateKeyToAsn1(key)));
  return {
    privateKey: await crypto.subtle.importKey('pkcs8', pkcs8, RSA, false, ['sign']),
    certificate: derBytes(pki.certificateToAsn1(cert)),
    publicKey: derBytes(pki.publicKeyToAsn1(cert.publicKey)),
  };
}

/** Mencipta kunci RSA 2048-bit serta sijil yang sah 30 tahun. */
export async function createKeystore(password, ownerName) {
  const { asn1, pki, pkcs12, random, md } = forge();
  const pair = await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1) }, true, ['sign', 'verify']);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const key = pki.privateKeyFromAsn1(asn1.fromDer(toBinary(pkcs8)));

  const cert = pki.createCertificate();
  cert.publicKey = pki.setRsaPublicKey(key.n, key.e);
  cert.serialNumber = '01' + forge().util.bytesToHex(random.getBytesSync(8));
  cert.validity.notBefore = new Date(Date.now() - 864e5);
  cert.validity.notAfter = new Date(Date.now() + 30 * 365.25 * 864e5);
  const subject = [{ name: 'commonName', value: ownerName, valueTagClass: asn1.Type.UTF8 }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(key, md.sha256.create());

  const p12 = pkcs12.toPkcs12Asn1(key, [cert], password, {
    algorithm: 'aes256', count: 10000, friendlyName: ALIAS,
  });
  return { signer: await makeSigner(key, cert), file: derBytes(p12) };
}

/** Membuka .p12/.pfx, atau .jks/.keystore yang sebenarnya berformat PKCS12 (lalai sejak Java 9). */
export async function openKeystore(bytes, password) {
  const { asn1, pki, pkcs12 } = forge();
  if (bytes[0] === 0xfe && bytes[1] === 0xed) {
    throw new AppError('Keystore ini berformat JKS lama. Tukar dahulu dengan: ' +
      'keytool -importkeystore -srckeystore lama.jks -destkeystore baharu.p12 -deststoretype pkcs12');
  }
  let parsed;
  try {
    parsed = asn1.fromDer(toBinary(bytes));
  } catch {
    throw new AppError('Fail keystore ini tidak dapat dibaca. Gunakan fail .p12 atau .pfx.');
  }
  let p12;
  try {
    p12 = pkcs12.pkcs12FromAsn1(parsed, password);
  } catch (e) {
    if (/password|MAC/i.test(e.message)) throw new AppError('Kata laluan keystore salah.');
    throw new AppError('Format keystore ini tidak disokong. Gunakan PKCS12 dengan kunci RSA.');
  }

  const { pkcs8ShroudedKeyBag, keyBag, certBag } = pki.oids;
  const bags = (type) => p12.getBags({ bagType: type })[type] ?? [];
  const id = (bag) => bag.attributes.localKeyId?.[0];
  const certs = bags(certBag).filter((b) => b.cert);
  for (const bag of [...bags(pkcs8ShroudedKeyBag), ...bags(keyBag)]) {
    if (!bag.key) continue;
    const match = certs.find((c) => c.cert.publicKey.n?.equals(bag.key.n)) ??
      certs.find((c) => id(c) && id(c) === id(bag));
    if (match) return { signer: await makeSigner(bag.key, match.cert), file: null };
  }
  throw new AppError('Tiada kunci RSA dalam keystore ini. Kunci jenis lain (contohnya EC) belum disokong.');
}
