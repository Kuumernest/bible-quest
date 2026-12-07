// Download page (#/download): the offline apps, read live from the project's
// GitHub releases, with the newest version first.
import { el, APP_DOWNLOADS } from './util.js';

const REPO = 'Kuumernest/bible-quest';
const API = `https://api.github.com/repos/${REPO}/releases?per_page=10`;

const PLATFORMS = [
  {
    id: 'android', icon: '🤖', name: 'Android', match: /\.apk$/i, fallback: APP_DOWNLOADS.android,
    steps: ['Tap Download on your Android phone or tablet.', 'If Chrome says the file might be harmful, choose Download anyway. Apps from outside the Play Store always get this warning.', 'Open the downloaded file (from the notification or the Downloads folder).', 'If asked, allow your browser to install unknown apps, then tap Install.'],
  },
  {
    id: 'windows', icon: '🪟', name: 'Windows', match: /\.exe$/i, fallback: APP_DOWNLOADS.windows,
    steps: ['Click Download on a Windows 10 or 11 computer.', 'Open the downloaded Setup file.', 'If Windows says "Windows protected your PC", click More info, then Run anyway. The installer is not yet signed with a certificate.', 'Follow the installer. Bible Quest appears on the Start menu and the desktop.'],
  },
];

const size = (b) => `${(b / 1048576).toFixed(0)} MB`;
const day = (s) => new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

function detect() {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/windows/i.test(ua)) return 'windows';
  return null;
}

function platformCard(p, release, mine) {
  const asset = release?.assets.find((a) => p.match.test(a.name));
  const href = asset ? asset.browser_download_url : p.fallback;
  return el('section', { class: `card download-card${mine ? ' mine' : ''}` },
    el('h2', { text: `${p.icon} ${p.name}${mine ? ' (this device)' : ''}` }),
    el('p', {},
      el('a', { class: `btn${mine ? ' btn-primary' : ''}`, href, text: `⬇ Download for ${p.name}` }),
      asset ? el('span', { class: 'small muted', text: `  ${asset.name}, ${size(asset.size)}` }) : null),
    el('details', { open: mine || undefined }, el('summary', { text: 'How to install' }),
      el('ol', { class: 'small' }, ...p.steps.map((s) => el('li', { text: s })))));
}

export async function downloadPage(main) {
  document.title = 'Download the app · Bible Quest';
  const mine = detect();
  const status = el('p', { class: 'muted', text: 'Loading the releases…' });
  main.replaceChildren(el('div', { class: 'prose download' },
    el('h1', { text: 'Download Bible Quest' }),
    el('p', { class: 'lead', text: 'The whole King James Bible with Hebrew and Greek word study, ten commentaries, and the Bible Quest game, all on your device and working without the internet. Free.' }),
    status));

  let releases = null;
  try {
    const res = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.ok) releases = (await res.json()).filter((r) => !r.draft && !r.prerelease);
  } catch { /* offline or rate limited: the fixed links below still work */ }
  const latest = releases?.[0] || null;

  const parts = [];
  if (latest) {
    parts.push(el('p', {}, el('strong', { text: `Latest version: ${latest.name || latest.tag_name}` }), ` · released ${day(latest.published_at)} · `,
      el('a', { href: latest.html_url, target: '_blank', rel: 'noopener', text: 'release page' })));
  } else {
    parts.push(el('p', { class: 'small muted', text: 'Could not load the release details from GitHub just now. The buttons below still download the latest version.' }));
  }
  if (mine === 'ios') {
    parts.push(el('div', { class: 'error-box', text: 'There is no iPhone or iPad app yet. On an iPhone you can keep using this website: in Safari tap Share, then Add to Home Screen.' }));
  }
  // One download button for the device in hand; the other platforms are
  // folded away so a phone never shows a Windows button next to its own.
  const own = PLATFORMS.find((p) => p.id === mine);
  if (own) {
    parts.push(platformCard(own, latest, true));
    parts.push(el('details', { class: 'other-devices' }, el('summary', { text: 'Downloading for another device?' }),
      ...PLATFORMS.filter((p) => p !== own).map((p) => platformCard(p, latest, false))));
  } else if (mine === 'ios') {
    parts.push(el('details', { class: 'other-devices' }, el('summary', { text: 'Download for an Android phone or a Windows computer' }),
      ...PLATFORMS.map((p) => platformCard(p, latest, false))));
  } else {
    parts.push(...PLATFORMS.map((p) => platformCard(p, latest, false)));
  }
  if (latest?.body) parts.push(el('h2', { text: 'What is in this version' }), el('p', { class: 'small', text: latest.body }));

  const older = (releases || []).slice(1);
  if (older.length) {
    parts.push(el('h2', { text: 'Earlier versions' }), el('ul', {}, ...older.map((r) => el('li', {},
      el('a', { href: r.html_url, target: '_blank', rel: 'noopener', text: r.name || r.tag_name }), ` · ${day(r.published_at)} · `,
      ...r.assets.flatMap((a, i) => [i ? ', ' : '', el('a', { href: a.browser_download_url, text: `${a.name} (${size(a.size)})` })])))));
  }
  parts.push(el('p', { class: 'small muted' }, 'Your progress in the app is kept on your device. Profile > Game progress on this device saves a backup you can move to another device. All releases: ',
    el('a', { href: `https://github.com/${REPO}/releases`, target: '_blank', rel: 'noopener', text: 'github.com/' + REPO + '/releases' })));
  status.replaceWith(...parts);
}
