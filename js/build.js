// Menggabungkan templat, laman dan tetapan menjadi APK yang ditandatangani. Tiada DOM di sini.
import { editManifest } from './axml.js';
import { configFile } from './project.js';
import { signApk } from './sign.js';
import { AppError } from './util.js';
import { readZip, writeZip } from './zip.js';

const RESERVED = new Set(('abstract assert boolean break byte case catch char class const continue default do ' +
  'double else enum extends final finally float for goto if implements import instanceof int interface long ' +
  'native new package private protected public return short static strictfp super switch synchronized this ' +
  'throw throws transient try void volatile while true false null').split(' '));

/** Memulangkan mesej ralat, atau null jika sah. */
export function checkMeta({ label, packageId, versionName, versionCode }) {
  if (!label.trim()) return ['label', 'Masukkan nama aplikasi.'];
  if (label.length > 50) return ['label', 'Nama aplikasi terlalu panjang (had 50 aksara).'];
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageId) || packageId.length > 150) {
    return ['packageId', 'ID perlu sekurang-kurangnya dua bahagian, contohnya com.kedai.app. Setiap bahagian bermula dengan huruf, tanpa ruang atau sengkang.'];
  }
  const word = packageId.split('.').find((p) => RESERVED.has(p));
  if (word) return ['packageId', `"${word}" ialah kata kunci Java dan tidak boleh digunakan dalam ID.`];
  if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,29}$/.test(versionName)) {
    return ['versionName', 'Versi perlu seperti 1.0 atau 1.2.3.'];
  }
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) {
    return ['versionCode', 'Nombor binaan mesti nombor bulat, 1 atau lebih.'];
  }
  return null;
}

/**
 * @param {object} o
 * @param {Uint8Array} o.template
 * @param {Map<string, Uint8Array>} o.files
 * @param {{label: string, packageId: string, versionName: string, versionCode: number}} o.meta
 * @param {{orientation: string, fullscreen: boolean, barColor: string}} o.config
 * @param {{legacy: Uint8Array, foreground: Uint8Array}} o.icons
 * @param {object} o.signer
 */
export async function buildApk({ template, files, meta, config, icons, signer, onStep = () => {} }) {
  const problem = checkMeta(meta);
  if (problem) throw new AppError(problem[1]);

  await onStep('pack');
  const out = new Map();
  for (const e of readZip(template)) {
    if (!e.name.startsWith('assets/')) out.set(e.name, await e.read());
  }
  out.set('AndroidManifest.xml', editManifest(out.get('AndroidManifest.xml'), {
    strings: {
      'app.bungkus.placeholder': meta.packageId,
      '@@APP_LABEL@@': meta.label.trim(),
      '@@VERSION_NAME@@': meta.versionName,
    },
    versionCode: meta.versionCode,
  }));
  out.set('res/mipmap-xxxhdpi-v4/ic_launcher.png', icons.legacy);
  out.set('res/mipmap-xxxhdpi-v4/ic_foreground.png', icons.foreground);
  out.set('assets/config.json', configFile(config));
  for (const [name, data] of files) out.set('assets/www/' + name, data);
  const zip = await writeZip(out);

  await onStep('sign');
  return signApk(zip, signer);
}
