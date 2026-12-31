// Menjalankan laman pengguna dalam iframe terasing. Tanpa "allow-same-origin", kod laman itu
// tidak boleh membaca borang, kata laluan atau keystore di halaman ini.
export const PREVIEW_LIMIT = 100 * 1024 * 1024;

let frame = null;
let files = null;
let page = null;

function load(name) {
  frame?.remove();
  page = name;
  frame = document.createElement('iframe');
  frame.title = 'Pratonton laman';
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
  frame.src = 'preview.html';
  document.getElementById('site').append(frame);
}

export function openPreview(projectFiles) {
  files = projectFiles;
  load('index.html');
}

export function closePreview() {
  frame?.remove();
  frame = files = null;
}

window.addEventListener('message', (e) => {
  if (!frame || e.source !== frame.contentWindow) return;
  if (e.data?.type === 'ready') {
    // Asal bingkai sandbox ialah "null", jadi '*' ialah satu-satunya sasaran yang mungkin.
    frame.contentWindow.postMessage({ type: 'files', page, files: [...files] }, '*');
  } else if (e.data?.type === 'open' && files.has(e.data.page)) {
    load(e.data.page);
  }
});
