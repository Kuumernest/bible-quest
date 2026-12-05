import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

export const num = (s) => parseInt(String(s).replace(/\D/g, ''), 10) || 0;

// Normalise a Strong's number: "H07225" -> "H7225", "G25" -> "G25".
export const strongId = (s) => {
  const m = /^([HG])0*(\d+)/.exec(s);
  return m ? `${m[1]}${m[2]}` : null;
};

export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

// Minimal zip reader (stored or deflated entries). Enough for the OpenBible archive.
export function readZip(file) {
  const buf = fs.readFileSync(file);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error(`Not a zip file: ${file}`);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Bad zip central directory');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + size);
    out[name] = method === 0 ? data : zlib.inflateRawSync(data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// Convert lexicon/dictionary markup into safe "rich text" runs the client
// can render without innerHTML: [type, text, ref?]
//   t = text, b = bold, i = italic, r = scripture ref (ref = global verse key), n = line break
export function richText(html, refResolver) {
  const runs = [];
  const push = (type, text, ref) => {
    if (type !== 'n' && !text) return;
    const last = runs[runs.length - 1];
    if (last && last[0] === type && type === 't' && !ref) last[1] += text;
    else runs.push(ref ? [type, text, ref] : [type, text]);
  };
  let bold = 0;
  let italic = 0;
  let ref = null;
  let refText = '';
  let refDepth = 0;
  const re = /<\s*(\/?)\s*([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      const text = decodeEntities(m[4]).replace(/\s+/g, ' ');
      if (ref !== null) refText += text;
      else push(bold ? 'b' : italic ? 'i' : 't', text);
      continue;
    }
    const close = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3];
    if (tag === 'br' || (tag === 'p' && close)) push('n', '');
    else if (tag === 'b' || tag === 'strong') bold += close ? -1 : 1;
    else if (tag === 'i' || tag === 'em') italic += close ? -1 : 1;
    else if (tag === 'ref' || tag === 'scripref') {
      // Only the outermost reference becomes a link; nested ones add their text.
      if (!close) {
        refDepth++;
        if (refDepth > 1) continue;
        const a = /(?:osisRef|ref)\s*=\s*['"]([^'"]+)['"]/.exec(attrs) || /=\s*'([^']+)'/.exec(attrs);
        ref = a ? refResolver(a[1]) : null;
        refText = '';
        if (ref === null) ref = false;
      } else {
        refDepth = Math.max(0, refDepth - 1);
        if (refDepth > 0) continue;
        if (ref) push('r', refText.trim(), ref);
        else if (refText) push(bold ? 'b' : italic ? 'i' : 't', refText);
        ref = null;
      }
    }
  }
  // Trim leading/trailing breaks and collapse doubles.
  const clean = [];
  for (const r of runs) {
    if (r[0] === 'n' && (!clean.length || clean[clean.length - 1][0] === 'n')) continue;
    clean.push(r);
  }
  while (clean.length && clean[clean.length - 1][0] === 'n') clean.pop();
  return clean;
}
