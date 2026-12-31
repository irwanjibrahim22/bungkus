import { tambah } from './modul.js';

// Dibungkus fungsi kerana WebView lama (sebelum Chrome 89) tiada await peringkat atas.
(async () => {
  const r = {};
  r.modul = tambah(2, 3) === 5;
  r.fetch = (await (await fetch('/data/menu%20utama.json')).json()).menu.length === 2;
  localStorage.setItem('x', '1'); r.storage = localStorage.getItem('x') === '1';
  r.css = getComputedStyle(document.querySelector('h1')).color === 'rgb(200, 0, 0)';
  const p = await fetch('/data/menu%20utama.json', { headers: { Range: 'bytes=2-5' } });
  r.range = p.status === 206 && (await p.text()) === 'menu';
  r.tiada = (await fetch('/tiada.json')).status === 404;
  r.selamat = isSecureContext;
  document.getElementById('hasil').textContent = JSON.stringify(r, null, 1);
  console.log('BUNGKUS_UJIAN ' + JSON.stringify(r));
})();
