import { buildApk, checkMeta } from './build.js';
import { drawPreview, loadIcon, renderIcons } from './icon.js';
import { createKeystore, openKeystore } from './keystore.js';
import { PREVIEW_LIMIT, closePreview, openPreview } from './preview.js';
import { loadProject } from './project.js';
import { AppError, slugify } from './util.js';

const $ = (id) => document.getElementById(id);
const FIELDS = ['project', 'label', 'packageId', 'versionName', 'versionCode', 'icon', 'keystore', 'password'];
const state = { project: null, icon: null, packageEdited: false, labelEdited: false, urls: [], loading: 0 };

const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());
const isNewKey = () => document.querySelector('[name=keymode]:checked').value === 'new';
const paint = () => new Promise((resolve) => setTimeout(resolve, 30));

function setError(id, message) {
  $('e-' + id).textContent = message ?? '';
  $('e-' + id).hidden = !message;
  if (FIELDS.includes(id)) {
    $(id).setAttribute('aria-invalid', String(Boolean(message)));
    $(id).setAttribute('aria-describedby', 'e-' + id);
  }
}

function messageOf(error) {
  if (error instanceof AppError) return error.message;
  console.error(error);
  if (error instanceof RangeError) return 'Memori tidak mencukupi. Cuba kecilkan projek atau gunakan komputer.';
  return 'Ada masalah yang tidak dijangka. Muat semula laman ini dan cuba lagi.';
}

function formatSize(bytes) {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

/** Paparan digital: 1 fail sedia, 2 kunci, 3 pembungkusan, 4 siap. */
function showStatus(text, step) {
  $('status').textContent = text;
  $('lcd').dataset.step = step;
}

function showIdle() {
  if (state.project) showStatus(`Sedia dibungkus: ${state.project.files.size} fail, ${formatSize(state.project.size)}`, 1);
  else showStatus('Menunggu fail laman', 0);
}

function refresh() {
  const label = $('label').value.trim();
  if (!state.packageEdited) {
    const slug = slugify(label);
    $('packageId').value = slug ? `com.${/^[a-z]/.test(slug) ? '' : 'app'}${slug.slice(0, 40)}.app` : '';
  }
  $('preview-label').textContent = label || 'Aplikasi anda';
  const bar = $('barColor').value;
  $('phone-bar').style.background = bar;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bar.slice(i, i + 2), 16));
  $('phone-bar').style.color = r * 299 + g * 587 + b * 114 > 150000 ? '#111' : '#fff';
  $('phone-bar').hidden = $('fullscreen').checked;
  $('phone').classList.toggle('landscape', $('orientation').value === 'landscape');
  drawPreview($('preview'), { icon: state.icon, color: $('iconColor').value, label });
}

function showSite(on) {
  $('show-icon').setAttribute('aria-pressed', String(!on));
  $('show-site').setAttribute('aria-pressed', String(on));
  $('home').hidden = on;
  $('site').hidden = !on;
  $('site-note').hidden = !on;
  if (on) openPreview(state.project.files);
  else closePreview(); // menghentikan bunyi dan skrip laman
}

$('show-icon').addEventListener('click', () => showSite(false));
$('show-site').addEventListener('click', () => showSite(true));

/** Hasil lama tidak lagi sepadan dengan borang, jadi sembunyikan. */
function dropResult() {
  $('result').hidden = true;
  showIdle();
  state.urls.forEach((u) => URL.revokeObjectURL(u));
  state.urls = [];
}

async function chooseProject(file) {
  if (!file) return;
  const turn = ++state.loading;
  state.project = null;
  showSite(false);
  $('show-site').disabled = true;
  setError('project');
  $('warnings').hidden = true;
  $('drop').classList.remove('filled');
  $('drop-title').textContent = file.name;
  $('drop-detail').textContent = 'Membaca fail…';
  showStatus('Membaca fail…', 0);
  try {
    const project = await loadProject(file.name, await bytesOf(file));
    if (turn !== state.loading) return;
    state.project = project;
    $('show-site').disabled = project.size > PREVIEW_LIMIT;
    $('drop').classList.add('filled');
    $('drop-detail').textContent = `${project.files.size} fail, ${formatSize(project.size)}. Klik untuk tukar.`;
    $('warnings').replaceChildren(...project.warnings.map((w) =>
      Object.assign(document.createElement('li'), { textContent: w })));
    $('warnings').hidden = !project.warnings.length;
    if (!state.labelEdited && project.title) {
      $('label').value = project.title.slice(0, 50);
      setError('label');
    }
    refresh();
    showIdle();
  } catch (e) {
    if (turn !== state.loading) return;
    showStatus('Fail tidak boleh digunakan', 0);
    $('drop-detail').textContent = 'Pilih fail lain';
    setError('project', messageOf(e));
  }
}

$('project').addEventListener('change', (e) => chooseProject(e.target.files[0]));
for (const type of ['dragenter', 'dragover']) $('drop').addEventListener(type, () => $('drop').classList.add('over'));
for (const type of ['dragleave', 'drop']) $('drop').addEventListener(type, () => $('drop').classList.remove('over'));

$('icon').addEventListener('change', async (e) => {
  setError('icon');
  state.icon = null;
  try {
    if (e.target.files[0]) state.icon = await loadIcon(e.target.files[0]);
  } catch (error) {
    setError('icon', messageOf(error));
  }
  refresh();
});

$('show').addEventListener('click', () => {
  const show = $('password').type === 'password';
  $('password').type = show ? 'text' : 'password';
  $('show').textContent = show ? 'Sorok' : 'Tunjuk';
  $('show').setAttribute('aria-pressed', String(show));
});

for (const radio of document.querySelectorAll('[name=keymode]')) {
  radio.addEventListener('change', () => {
    $('old-key').hidden = isNewKey();
    $('password-hint').textContent = isNewKey()
      ? 'Sekurang-kurangnya 6 aksara. Kami tidak menyimpannya, jadi catat di tempat selamat.'
      : 'Kata laluan yang anda tetapkan semasa mencipta kunci ini.';
    setError('password');
    setError('keystore');
  });
}

$('form').addEventListener('input', (e) => {
  if (e.target.id === 'label') state.labelEdited = true;
  if (e.target.id === 'packageId') state.packageEdited = e.target.value !== '';
  if (FIELDS.includes(e.target.id)) setError(e.target.id);
  setError('build');
  dropResult();
  refresh();
});

function readForm() {
  const meta = {
    label: $('label').value.trim(),
    packageId: $('packageId').value.trim(),
    versionName: $('versionName').value.trim(),
    versionCode: Number($('versionCode').value),
  };
  FIELDS.concat('build').forEach((id) => (id === 'project' || id === 'icon') || setError(id));
  const problems = [];
  if (!state.project) {
    problems.push(['project', $('e-project').textContent || 'Pilih fail laman anda dahulu.']);
  }
  const bad = checkMeta(meta);
  if (bad) problems.push(bad);
  if (!isNewKey() && !$('keystore').files[0]) problems.push(['keystore', 'Pilih fail keystore anda.']);
  if (isNewKey() && $('password').value.length < 6) {
    problems.push(['password', 'Kata laluan perlu sekurang-kurangnya 6 aksara.']);
  } else if (isNewKey() && !/^[\x20-\x7e]+$/.test($('password').value)) {
    problems.push(['password', 'Gunakan huruf, nombor dan simbol biasa sahaja supaya alat Android boleh membaca kunci ini.']);
  }
  problems.forEach(([id, message]) => setError(id, message));
  if (problems.length) $(problems[0][0]).focus();
  return problems.length ? null : meta;
}

function offer(link, parts, type, name) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  state.urls.push(url);
  link.href = url;
  link.download = name;
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('build').disabled) return;
  const meta = readForm();
  if (!meta) return;

  dropResult();
  const status = async (text, step) => {
    showStatus(text, step);
    await paint();
  };
  // Borang dikunci supaya hasil sentiasa sepadan dengan apa yang dipaparkan.
  $('build').disabled = true;
  $('form').inert = true;
  try {
    const isNew = isNewKey();
    const password = $('password').value;
    await status(isNew ? 'Mencipta kunci…' : 'Membuka kunci…', 2);
    let key;
    try {
      key = isNew ? await createKeystore(password, meta.label)
        : await openKeystore(await bytesOf($('keystore').files[0]), password);
    } catch (error) {
      if (isNew || !(error instanceof AppError)) throw error;
      setError(/^Kata laluan/.test(error.message) ? 'password' : 'keystore', error.message);
      return;
    }

    const response = await fetch('assets/template.apk');
    if (!response.ok) throw new AppError('Templat aplikasi gagal dimuatkan. Semak sambungan internet dan cuba lagi.');
    const parts = await buildApk({
      template: new Uint8Array(await response.arrayBuffer()),
      files: state.project.files,
      meta,
      config: {
        orientation: $('orientation').value,
        fullscreen: $('fullscreen').checked,
        barColor: $('barColor').value,
      },
      icons: await renderIcons({ icon: state.icon, color: $('iconColor').value, label: meta.label }),
      signer: key.signer,
      onStep: (step) => status(step === 'pack' ? 'Membungkus fail…' : 'Menandatangani APK…', 3),
    });

    const base = `${slugify(meta.label) || 'aplikasi'}`;
    const size = parts.reduce((n, p) => n + p.length, 0);
    offer($('get-apk'), parts, 'application/vnd.android.package-archive', `${base}-${meta.versionName}.apk`);
    $('get-apk').textContent = `Muat turun APK (${formatSize(size)})`;
    $('key-result').hidden = !key.file;
    if (key.file) offer($('get-key'), [key.file], 'application/x-pkcs12', `${base}-keystore.p12`);
    $('result').hidden = false;
    showStatus(`APK siap, ${formatSize(size)}`, 4);
    $('result').focus();
  } catch (error) {
    setError('build', error instanceof TypeError && /fetch/i.test(error.message)
      ? 'Templat aplikasi gagal dimuatkan. Semak sambungan internet dan cuba lagi.' : messageOf(error));
  } finally {
    if ($('result').hidden) showIdle();
    $('build').disabled = false;
    $('form').inert = false;
  }
});

if (!globalThis.CompressionStream || !globalThis.crypto?.subtle || !globalThis.forge) {
  $('build').disabled = true;
  setError('build', isSecureContext
    ? 'Browser ini terlalu lama. Gunakan versi terkini Chrome, Edge, Firefox atau Safari.'
    : 'Laman ini perlu dibuka melalui https:// atau localhost.');
}
refresh();
