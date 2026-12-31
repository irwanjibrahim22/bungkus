// Menukar muat naik pengguna kepada senarai fail laman dengan index.html di akar.
import { AppError, utf8 } from './util.js';
import { readZip } from './zip.js';

const MAX_TOTAL = 300 * 1024 * 1024;
const JUNK = /(^|\/)(__MACOSX|node_modules|\.git|\.svn|\.idea|\.vscode)\/|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\.env[^/]*)$/;
// Kod sumber yang belum melalui "npm run build", contohnya projek Vite.
const UNBUILT = /<script[^>]+src=["'][^"']+\.(tsx?|jsx|vue|svelte)["']/i;

const dirOf = (path) => path.slice(0, path.lastIndexOf('/') + 1);
const depth = (path) => path.split('/').length;
const decode = (bytes) => new TextDecoder().decode(bytes);

/**
 * @param {string} fileName
 * @param {Uint8Array} bytes
 * @returns {Promise<{files: Map<string, Uint8Array>, size: number, title: string, warnings: string[]}>}
 */
export async function loadProject(fileName, bytes) {
  if (/\.html?$/i.test(fileName)) return finish(new Map([['index.html', bytes]]), []);
  if (!/\.zip$/i.test(fileName)) throw new AppError('Pilih fail .zip atau .html.');

  const entries = readZip(bytes).filter((e) =>
    !JUNK.test(e.name) && !e.name.startsWith('/') && !e.name.split('/').includes('..'));
  if (entries.reduce((n, e) => n + e.size, 0) > MAX_TOTAL) {
    throw new AppError('Projek terlalu besar. Hadnya 300 MB selepas dinyahzip.');
  }

  const warnings = [];
  const entry = await pickEntry(entries, warnings);
  const root = dirOf(entry.name);
  const files = new Map();
  let skipped = 0;
  for (const e of entries) {
    if (e.name.startsWith(root)) files.set(e.name.slice(root.length), await e.read());
    else skipped++;
  }
  if (entry.name !== root + 'index.html') {
    files.set('index.html', files.get(entry.name.slice(root.length)));
  }
  if (root && skipped) {
    warnings.push(`Folder "${root}" digunakan sebagai laman. ${skipped} fail di luar folder itu tidak dimasukkan.`);
  }
  return finish(files, warnings);
}

async function pickEntry(entries, warnings) {
  const byDepth = (a, b) => depth(a.name) - depth(b.name) || a.name.length - b.name.length;
  const indexes = entries.filter((e) => /(^|\/)index\.html?$/i.test(e.name)).sort(byDepth);
  for (const e of indexes) {
    if (!UNBUILT.test(decode(await e.read()))) return e;
  }
  if (indexes.length || entries.some((e) => /(^|\/)package\.json$/.test(e.name))) {
    throw new AppError('Projek ini masih kod sumber. Jalankan "npm run build", kemudian zip folder dist, build atau out.');
  }
  const pages = entries.filter((e) => /\.html?$/i.test(e.name)).sort(byDepth);
  if (!pages.length) throw new AppError('Tiada fail HTML dalam ZIP ini. Laman perlu ada index.html.');
  if (pages[1] && depth(pages[1].name) === depth(pages[0].name)) {
    throw new AppError('Tiada index.html. Namakan halaman utama anda "index.html" dan zip semula.');
  }
  warnings.push(`Tiada index.html, jadi "${pages[0].name}" dijadikan halaman utama.`);
  return pages[0];
}

function finish(files, warnings) {
  const html = decode(files.get('index.html'));
  if (/(?:src|href)=["']http:\/\/[^"']+\.(js|css|png|jpe?g|mp3|mp4|woff2?)/i.test(html)) {
    warnings.push('Laman ini memuatkan fail melalui http://. Android akan menyekatnya, jadi tukar kepada https://.');
  }
  if (!/<meta[^>]+name=["']?viewport/i.test(html)) {
    warnings.push('Tiada tag <meta name="viewport">. Laman mungkin kelihatan terlalu kecil di telefon.');
  }
  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1].replace(/\s+/g, ' ').trim() ?? '';
  return { files, warnings, title, size: [...files.values()].reduce((n, f) => n + f.length, 0) };
}

export const configFile = (config) => utf8(JSON.stringify(config));
