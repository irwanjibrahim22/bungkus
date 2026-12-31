// Melukis ikon aplikasi: 432px untuk ikon adaptif Android 8+, 192px untuk versi lama.
import { AppError } from './util.js';

const VISIBLE = 288; // bahagian tengah kanvas 432px yang nampak selepas pelancar memotongnya
const FULL = 432;

export async function loadIcon(file) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
  } catch {
    throw new AppError('Imej ini tidak dapat dibuka. Gunakan PNG, JPG, WebP atau SVG.');
  } finally {
    URL.revokeObjectURL(img.src);
  }
  const width = img.naturalWidth || 512;
  const height = img.naturalHeight || 512;
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = makeCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  // Logo berlatar lutsinar diberi ruang di tepi; imej penuh mengisi keseluruhan ikon.
  const x = canvas.width - 1;
  const y = canvas.height - 1;
  const logo = [[0, 0], [x, 0], [0, y], [x, y]].some(([a, b]) => ctx.getImageData(a, b, 1, 1).data[3] < 250);
  return { canvas, logo };
}

function makeCanvas(width, height) {
  return Object.assign(document.createElement('canvas'), { width, height });
}

function drawForeground({ icon, color, label }) {
  const canvas = makeCanvas(FULL, FULL);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, FULL, FULL);
  if (icon) {
    const { width, height } = icon.canvas;
    const scale = icon.logo ? 184 / Math.max(width, height) : VISIBLE / Math.min(width, height);
    const w = width * scale;
    const h = height * scale;
    ctx.beginPath();
    ctx.rect((FULL - VISIBLE) / 2, (FULL - VISIBLE) / 2, VISIBLE, VISIBLE);
    ctx.clip();
    ctx.drawImage(icon.canvas, (FULL - w) / 2, (FULL - h) / 2, w, h);
  } else {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    ctx.fillStyle = r * 299 + g * 587 + b * 114 > 150000 ? '#0b1f4b' : '#ffffff';
    ctx.font = '700 170px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const letter = [...label.trim()][0]?.toUpperCase() ?? 'A';
    const m = ctx.measureText(letter);
    ctx.fillText(letter, FULL / 2, FULL / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
  return canvas;
}

function crop(ctx, source, size) {
  const edge = (FULL - VISIBLE) / 2;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(source, edge, edge, VISIBLE, VISIBLE, 0, 0, size, size);
}

export function drawPreview(canvas, options) {
  crop(canvas.getContext('2d'), drawForeground(options), canvas.width);
}

const png = (canvas) => new Promise((resolve, reject) => canvas.toBlob(async (blob) => (
  blob ? resolve(new Uint8Array(await blob.arrayBuffer())) : reject(new Error('toBlob'))), 'image/png'));

export async function renderIcons(options) {
  const full = drawForeground(options);
  const small = makeCanvas(192, 192);
  const ctx = small.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(8, 8, 176, 176, 36);
  ctx.clip();
  crop(ctx, full, 192);
  return { foreground: await png(full), legacy: await png(small) };
}
