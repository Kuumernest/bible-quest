// Small DOM and text helpers. Nothing here writes untrusted text as HTML.

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  append(node, children);
  return node;
}

export function append(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Fold case and accents for matching ("Cæsar" ~ "caesar", "ἀγαπάω" ~ "αγαπαω").
export function fold(s) {
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase()
    .replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/[’‘]/g, "'").replace(/[–—-]/g, '-');
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

let toastTimer;
export function toast(message) {
  let t = $('#toast');
  if (!t) {
    t = el('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(t);
  }
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// Render "rich text" runs from the data build: [type, text, ref?]
export function richText(runs, onRef) {
  const frag = document.createDocumentFragment();
  for (const r of runs || []) {
    const [type, text, ref] = r;
    if (type === 'n') frag.append(el('br'));
    else if (type === 'b') frag.append(el('strong', { text }));
    else if (type === 'i') frag.append(el('em', { text }));
    else if (type === 'r' && onRef) frag.append(el('a', { href: refHash(ref), class: 'ref', text, onclick: (e) => onRef(e, ref) }));
    else frag.append(text);
  }
  return frag;
}

export const refHash = (key) => `#/${key.split('.').join('/')}`;

// Saves a file for the user. In the Android app, where web downloads do not
// work, it is written to the app's cache and handed to the share sheet so the
// user can save it to Files, Drive or another app.
export async function downloadFile(name, content, type = 'application/json') {
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.() && cap.Plugins?.Filesystem && cap.Plugins?.Share) {
    let data = content;
    let encoding = 'utf8';
    if (typeof content !== 'string') {
      const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      data = btoa(bin);
      encoding = undefined; // base64
    }
    try {
      const { uri } = await cap.Plugins.Filesystem.writeFile({ path: name, data, directory: 'CACHE', ...(encoding ? { encoding } : {}) });
      await cap.Plugins.Share.share({ title: name, files: [uri] });
    } catch (e) {
      if (!/cancel/i.test(String(e?.message || e))) toast('Could not save the file.');
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// Download links for the offline apps. They point at the newest GitHub release,
// whose files keep these names (see .github/workflows/build-apps.yml).
const RELEASES = 'https://github.com/Kuumernest/bible-quest/releases';
export const APP_DOWNLOADS = {
  android: `${RELEASES}/latest/download/Bible-Quest-Android.apk`,
  windows: `${RELEASES}/latest/download/Bible-Quest-Windows-Setup.exe`,
  page: `${RELEASES}/latest`,
};

// "Get the app" links, or null inside the apps themselves and on the
// reader-only study site.
export function appDownloads({ compact = false } = {}) {
  const d = document.documentElement.dataset;
  if (d.offline === '1' || d.mode === 'reader') return null;
  const links = el('div', { class: 'quick' },
    el('a', { class: 'btn', href: APP_DOWNLOADS.android, rel: 'noopener', text: '🤖 Android app' }),
    el('a', { class: 'btn', href: APP_DOWNLOADS.windows, rel: 'noopener', text: '🪟 Windows app' }));
  const note = el('p', { class: 'small muted' }, 'Free. The whole Bible, word study, commentaries and the game, all working without the internet. ',
    el('a', { href: APP_DOWNLOADS.page, target: '_blank', rel: 'noopener', text: 'Install help' }));
  return compact ? el('div', { class: 'app-downloads' }, links, note)
    : el('section', { class: 'card app-downloads' }, el('h2', { text: '📲 Get the app' }), links, note);
}
