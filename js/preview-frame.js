// Berjalan di dalam iframe sandbox. Meniru AssetServer.java: fail laman ditukar kepada URL blob,
// dan permintaan ke laluan laman (fetch, <img>, import, url() dalam CSS) dihalakan kepadanya.
(() => {
  const DIR = new URL('.', location.href).href;
  const ORIGIN = new URL(DIR).origin;
  const TYPES = {
    html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
    json: 'application/json', webmanifest: 'application/manifest+json', txt: 'text/plain', xml: 'text/xml',
    csv: 'text/csv', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
    bmp: 'image/bmp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
    mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
    mp4: 'video/mp4', webm: 'video/webm', vtt: 'text/vtt',
  };
  const post = window.parent.postMessage.bind(window.parent);
  let files;
  let base;
  const blobs = new Map();

  const typeOf = (name) => TYPES[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream';
  const textOf = (name) => new TextDecoder().decode(files.get(name));
  const isScript = (name) => /\.m?js$/i.test(name);

  /** undefined = bukan milik laman; null = milik laman tetapi tiada; selain itu nama fail. */
  function lookup(raw, from = base) {
    let url;
    try {
      url = new URL(raw, from);
    } catch {
      return undefined;
    }
    if (url.origin !== ORIGIN) return undefined;
    const href = url.origin + url.pathname;
    let path = href.startsWith(DIR) ? href.slice(DIR.length) : url.pathname.slice(1);
    try {
      path = decodeURIComponent(path);
    } catch { /* guna laluan asal */ }
    const options = path === '' || path.endsWith('/') ? [path + 'index.html'] : [path, path + '.html', path + '/index.html'];
    return options.find((p) => files.has(p)) ?? null;
  }

  const urlOf = (name) => DIR + name.split('/').map(encodeURIComponent).join('/');

  function blobOf(name) {
    if (!blobs.has(name)) {
      blobs.set(name, ''); // menghentikan @import yang berpusing
      let body = files.get(name);
      if (/\.css$/i.test(name)) body = fixCss(textOf(name), urlOf(name));
      if (isScript(name)) body = fixDynamicImport(textOf(name), urlOf(name));
      blobs.set(name, URL.createObjectURL(new Blob([body], { type: typeOf(name) })));
    }
    return blobs.get(name);
  }

  function fix(raw, from = base) {
    if (!raw || /^(data|blob|about|javascript|mailto|tel):|^#/i.test(raw)) return raw;
    const name = lookup(raw, from);
    return name ? blobOf(name) : raw;
  }

  function fixCss(css, from) {
    return css
      .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*?))\s*\)/gi, (all, a, b, c) => {
        const raw = a ?? b ?? c;
        const hash = raw.includes('#') && !raw.startsWith('#') ? raw.slice(raw.indexOf('#')) : '';
        const fixed = fix(raw, from);
        return fixed === raw ? all : `url("${fixed}${hash}")`;
      })
      .replace(/@import\s+(["'])([^"']+)\1/gi, (all, q, raw) => `@import "${fix(raw, from)}"`);
  }

  const fixSrcset = (value) => (/data:/.test(value) ? value : value.split(',').map((part) => {
    const [url, ...size] = part.trim().split(/\s+/);
    return [fix(url), ...size].join(' ');
  }).join(', '));

  // Modul merujuk satu sama lain melalui URL penuh, yang kemudian dipetakan oleh import map.
  const swapper = (from) => (all, head, q, raw) => {
    if (!/^\.{0,2}\//.test(raw)) return all;
    const name = lookup(raw, from);
    return name ? `${head}${q}${urlOf(name)}${q}` : all;
  };

  const fixDynamicImport = (code, from) =>
    code.replace(/(\bimport\s*\(\s*)(["'])([^"'\n]+)\2/g, swapper(from));

  function fixModule(code, from) {
    const swap = swapper(from);
    return fixDynamicImport(code, from)
      .replace(/(\bfrom\s*)(["'])([^"'\n]+)\2/g, swap)
      .replace(/(\bimport\s*)(["'])([^"'\n]+)\2/g, swap)
      .replace(/\bimport\.meta\.url\b/g, JSON.stringify(from));
  }

  function fixElement(el) {
    const set = (name, value) => {
      if (value !== el.getAttribute(name)) el.setAttribute(name, value);
    };
    const tag = el.localName;
    if (el.hasAttribute('src') && tag !== 'iframe') set('src', fix(el.getAttribute('src')));
    if (el.hasAttribute('poster')) set('poster', fix(el.getAttribute('poster')));
    if (el.hasAttribute('srcset')) set('srcset', fixSrcset(el.getAttribute('srcset')));
    if (['link', 'image', 'use'].includes(tag) && el.hasAttribute('href')) set('href', fix(el.getAttribute('href')));
    if (el.getAttribute('style')?.includes('url(')) set('style', fixCss(el.getAttribute('style'), base));
  }

  function prepare(page) {
    const doc = new DOMParser().parseFromString(textOf(page), 'text/html');
    doc.querySelectorAll('base, meta[http-equiv="Content-Security-Policy" i], link[rel=modulepreload], link[rel=manifest]')
      .forEach((el) => el.remove());

    const map = { imports: {} };
    for (const name of files.keys()) {
      if (!isScript(name)) continue;
      const code = fixModule(textOf(name), urlOf(name));
      map.imports[urlOf(name)] = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    }
    for (const el of doc.querySelectorAll('script[type=importmap]')) {
      try {
        for (const [key, raw] of Object.entries(JSON.parse(el.textContent).imports ?? {})) {
          const name = lookup(raw);
          map.imports[key] = (name && map.imports[urlOf(name)]) || raw;
        }
      } catch { /* import map tidak sah */ }
      el.remove();
    }

    for (const el of doc.querySelectorAll('script')) {
      const name = el.hasAttribute('src') ? lookup(el.getAttribute('src')) : null;
      if (name) el.removeAttribute('integrity');
      if (el.type === 'module') {
        if (name) el.setAttribute('src', map.imports[urlOf(name)] ?? blobOf(name));
        else if (!el.hasAttribute('src')) el.textContent = fixModule(el.textContent, base);
      }
    }
    doc.querySelectorAll('link[integrity]').forEach((el) => el.removeAttribute('integrity'));
    doc.querySelectorAll('style').forEach((el) => { el.textContent = fixCss(el.textContent, base); });
    doc.querySelectorAll('*').forEach(fixElement);

    const importMap = doc.createElement('script');
    importMap.type = 'importmap';
    importMap.textContent = JSON.stringify(map).replace(/</g, '\\u003c');
    doc.head.prepend(importMap);
    return (doc.doctype ? '<!doctype html>' : '') + doc.documentElement.outerHTML;
  }

  function memoryStorage() {
    const data = new Map();
    const api = {
      getItem: (k) => data.get(String(k)) ?? null,
      setItem: (k, v) => void data.set(String(k), String(v)),
      removeItem: (k) => void data.delete(String(k)),
      clear: () => data.clear(),
      key: (i) => [...data.keys()][i] ?? null,
    };
    return new Proxy(api, {
      get: (t, k) => (k === 'length' ? data.size : k in t ? t[k] : data.get(k)),
      set: (t, k, v) => (data.set(String(k), String(v)), true),
      deleteProperty: (t, k) => (data.delete(k), true),
      ownKeys: () => [...data.keys()],
      getOwnPropertyDescriptor: (t, k) => (data.has(k)
        ? { value: data.get(k), enumerable: true, configurable: true, writable: true } : undefined),
    });
  }

  // Perkara yang disekat dalam sandbox, atau yang perlu tahu tentang fail laman.
  function installShims() {
    const define = (target, name, descriptor) =>
      Object.defineProperty(target, name, { configurable: true, ...descriptor });
    define(window, 'localStorage', { value: memoryStorage() });
    define(window, 'sessionStorage', { value: memoryStorage() });
    let cookie = '';
    define(document, 'cookie', { get: () => cookie, set: (v) => { cookie = String(v).split(';')[0]; } });
    define(navigator, 'serviceWorker', {
      value: { register: () => Promise.reject(new Error('Tiada dalam pratonton')), ready: new Promise(() => {}), addEventListener() {} },
    });

    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const raw = input instanceof Request ? input.url : String(input);
      if (/^(data|blob):/i.test(raw)) return realFetch(input, init);
      const name = lookup(raw);
      if (name === undefined) return realFetch(input, init);
      if (name === null) return new Response('Not Found', { status: 404, statusText: 'Not Found' });
      return new Response(files.get(name), { headers: { 'Content-Type': typeOf(name) } });
    };
    const realOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function open(method, url, ...rest) {
      return realOpen.call(this, method, fix(String(url)), ...rest);
    };

    const patch = (type, prop, change = fix) => {
      const original = Object.getOwnPropertyDescriptor(type.prototype, prop);
      define(type.prototype, prop, { ...original, set(value) { original.set.call(this, change(String(value))); } });
    };
    patch(HTMLImageElement, 'src');
    patch(HTMLImageElement, 'srcset', fixSrcset);
    patch(HTMLMediaElement, 'src');
    patch(HTMLSourceElement, 'src');
    patch(HTMLScriptElement, 'src');
    patch(HTMLLinkElement, 'href');
    const RealAudio = window.Audio;
    window.Audio = function Audio(src) {
      return src === undefined ? new RealAudio() : new RealAudio(fix(String(src)));
    };
    window.Audio.prototype = RealAudio.prototype;
  }

  function onClick(e) {
    const link = e.target.closest?.('a[href]');
    if (!link || e.defaultPrevented) return;
    const raw = link.getAttribute('href');
    if (raw.startsWith('#') || /^javascript:/i.test(raw)) return;
    e.preventDefault(); // pautan luar dibuka dalam browser telefon, jadi tiada apa untuk ditunjukkan di sini
    const name = lookup(raw);
    if (name && /\.html?$/i.test(name)) post({ type: 'open', page: name }, '*');
  }

  window.addEventListener('message', function start(e) {
    if (e.source !== window.parent || e.data?.type !== 'files') return;
    window.removeEventListener('message', start);
    files = new Map(e.data.files);
    base = urlOf(e.data.page);
    const html = prepare(e.data.page);
    installShims();
    document.open();
    window.addEventListener('click', onClick); // fasa gelembung, selepas pengendali laman sendiri
    new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === 'attributes') fixElement(c.target);
        for (const node of c.addedNodes) {
          if (node.nodeType !== 1) continue;
          fixElement(node);
          node.querySelectorAll('[src],[srcset],[poster],[style],link[href]').forEach(fixElement);
        }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'poster', 'style'] });
    document.write(html);
    document.close();
  });
  post({ type: 'ready' }, '*');
})();
