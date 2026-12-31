// Menghasilkan APK dan mengesahkannya dengan alat rasmi Android (perlu ANDROID_HOME dan JDK).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { buildApk, checkMeta } from '../js/build.js';
import { createKeystore, openKeystore } from '../js/keystore.js';
import { loadProject } from '../js/project.js';
import { concat, utf8 } from '../js/util.js';
import { readZip, writeZip } from '../js/zip.js';

const here = import.meta.dirname;
// Dimuatkan tanpa "process" supaya forge menggunakan laluan kod browser, bukan Node.
globalThis.window = globalThis;
new Function('process', 'exports', 'module', readFileSync(join(here, '../vendor/forge.min.js'), 'utf8'))();
const dir = mkdtempSync(join(tmpdir(), 'bungkus-'));
const BT = join(process.env.ANDROID_HOME ?? '', 'build-tools/36.0.0');
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const zipOf = async (files) => {
  const z = await writeZip(new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? utf8(v) : v])));
  return concat([z.body, z.directory, z.eocd]);
};
const PAGE = '<meta name="viewport" content="width=device-width"><title>Ujian</title>';
const template = new Uint8Array(readFileSync(join(here, '../assets/template.apk')));
const icon = (n) => new Uint8Array(readFileSync(join(here, `../template/res/mipmap-xxxhdpi/${n}.png`)));
const base = {
  template,
  config: { orientation: 'auto', fullscreen: false, barColor: '#FFFFFF' },
  icons: { legacy: icon('ic_launcher'), foreground: icon('ic_foreground') },
};
const meta = { label: 'Kedai "Kopi" ☕ & Teh', packageId: 'com.kedaikopi.app', versionName: '2.3.1', versionCode: 231 };
let own;
before(async () => { own = await createKeystore('rahsia123', 'Kedai Kopi'); });

async function make(name, files, signer) {
  const path = join(dir, name);
  writeFileSync(path, concat(await buildApk({ ...base, files, meta, signer })));
  return path;
}

test('APK sah menurut apksigner, zipalign dan aapt2', async () => {
  // Lebih 1 MB supaya cernaan v2 merentas beberapa blok.
  const big = new Uint8Array(3_500_000).map((_, i) => (i * 7919) >> 3);
  const apk = await make('a.apk', new Map([['index.html', utf8(PAGE)], ['video.mp4', big], ['_next/a b.js', utf8('x')]]), own.signer);
  const v = run(join(BT, 'apksigner'), 'verify', '--verbose', '--print-certs', apk);
  assert.match(v, /v2 scheme.*: true/);
  run(join(BT, 'zipalign'), '-c', '-v', '4', apk);
  const b = run(join(BT, 'aapt2'), 'dump', 'badging', apk);
  assert.match(b, /package: name='com\.kedaikopi\.app' versionCode='231' versionName='2\.3\.1'/);
  assert.ok(b.replaceAll('\\"', '"').includes(`application-label:'${meta.label}'`));
  assert.match(run('unzip', '-t', apk), /No errors/);
});

test('mengubah satu bait menggagalkan pengesahan', async () => {
  const apk = await make('b.apk', new Map([['index.html', utf8(PAGE)]]), own.signer);
  const bytes = readFileSync(apk);
  bytes[bytes.indexOf('viewport') > 0 ? bytes.indexOf('viewport') : 60] ^= 1;
  writeFileSync(apk, bytes);
  assert.throws(() => run(join(BT, 'apksigner'), 'verify', apk));
});

test('keystore sendiri: keytool boleh baca, buka semula memberi sijil yang sama', async () => {
  const path = join(dir, 'own.p12');
  writeFileSync(path, own.file);
  assert.match(run('keytool', '-list', '-storetype', 'PKCS12', '-keystore', path, '-storepass', 'rahsia123'), /PrivateKeyEntry/);
  const again = await openKeystore(own.file, 'rahsia123');
  assert.deepEqual(again.signer.certificate, own.signer.certificate);
  await assert.rejects(openKeystore(own.file, 'salah'), /Kata laluan/);
});

test('keystore daripada keytool: sijil APK sama dengan sijil asal', async () => {
  const path = join(dir, 'kt.p12');
  run('keytool', '-genkeypair', '-keystore', path, '-storetype', 'PKCS12', '-storepass', 'rahsia123', '-alias', 'k',
    '-keyalg', 'RSA', '-keysize', '2048', '-dname', 'CN=Uji, O=Syarikat É', '-validity', '9999');
  const { signer } = await openKeystore(new Uint8Array(readFileSync(path)), 'rahsia123');
  const apk = await make('c.apk', new Map([['index.html', utf8(PAGE)]]), signer);
  const want = run('keytool', '-list', '-v', '-keystore', path, '-storepass', 'rahsia123').match(/SHA256: ([0-9A-F:]+)/)[1];
  const got = run(join(BT, 'apksigner'), 'verify', '--print-certs', apk).match(/SHA-256 digest: ([0-9a-f]+)/)[1];
  assert.equal(got, want.replaceAll(':', '').toLowerCase());
});

test('projek: folder pembalut, sampah macOS dan folder dist', async () => {
  const p = await loadProject('x.zip', await zipOf({ 'laman/index.html': PAGE, 'laman/a.css': 'a', '__MACOSX/laman/._a': 'x' }));
  assert.deepEqual([...p.files.keys()].sort(), ['a.css', 'index.html']);
  assert.equal(p.title, 'Ujian');
  assert.deepEqual(p.warnings, []);
  const src = '<script type="module" src="/src/main.tsx"></script>';
  const d = await loadProject('x.zip', await zipOf({ 'index.html': src, 'package.json': '{}', 'dist/index.html': PAGE, 'dist/b.js': 'b' }));
  assert.deepEqual([...d.files.keys()].sort(), ['b.js', 'index.html']);
  await assert.rejects(loadProject('x.zip', await zipOf({ 'index.html': src, 'package.json': '{}' })), /npm run build/);
  await assert.rejects(loadProject('x.zip', await zipOf({ 'a.txt': 'x' })), /Tiada fail HTML/);
  await assert.rejects(loadProject('x.zip', utf8('bukan zip sama sekali, sungguh')), /bukan ZIP/);
});

test('ZIP daripada alat luar dibaca; data rosak ditolak', async () => {
  const path = join(dir, 'luar.zip');
  execFileSync('zip', ['-qr', path, '.'], { cwd: join(here, 'fixture') });
  const p = await loadProject('luar.zip', new Uint8Array(readFileSync(path)));
  assert.ok(p.files.has('data/menu utama.json'));
  const bad = await zipOf({ 'index.html': PAGE });
  bad[bad.length - 22 - 46 - 10 - 5] ^= 0xff;
  await assert.rejects(async () => { for (const e of readZip(bad)) await e.read(); }, /rosak/);
});

test('pengesahan borang', () => {
  assert.equal(checkMeta(meta), null);
  for (const packageId of ['kedai', 'com.1a.app', 'com.new.app', 'com.a-b', 'com..a']) {
    assert.equal(checkMeta({ ...meta, packageId })?.[0], 'packageId', packageId);
  }
  assert.equal(checkMeta({ ...meta, versionCode: 0 })[0], 'versionCode');
});
