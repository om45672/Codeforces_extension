import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const EXT_DIR = path.join(ROOT, 'extension');
const ICONS_DIR = path.join(EXT_DIR, 'icons');
const MANIFEST_PATH = path.join(EXT_DIR, 'manifest.json');

function extensionIdFromPubKeyDer(derBuf) {
  const hash = crypto.createHash('sha256').update(derBuf).digest('hex').slice(0, 32);
  let id = '';
  for (const ch of hash) {
    const n = parseInt(ch, 16);
    id += String.fromCharCode('a'.charCodeAt(0) + n);
  }
  return id;
}

// Minimal pure-Node PNG encoder for RGBA buffer
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 4);
    raw[rowOff] = 0; // filter none
    rgba.copy(raw, rowOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * The logo: a tile that is half white and half black, like a problem with the editor beside it, and a bracket on each
 * side in the colour of the other. The grey edge keeps both halves visible on light and on dark toolbars.
 * Measures are for a tile of 128. The small sizes get a thicker line and edge, or they would turn grey.
 */
function logo(size) {
  const small = size <= 16;
  return {
    edge: small ? 8 : size <= 48 ? 4 : 3,
    round: 28,
    line: small ? 14.5 : 13,
    brackets: small
      ? [[[49, 37], [23, 64], [49, 91]], [[79, 37], [105, 64], [79, 91]]]
      : [[[50, 37], [23, 64], [50, 91]], [[78, 37], [105, 64], [78, 91]]],
  };
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const { edge, round, line, brackets } = logo(size);
  const ss = 8; // samples per pixel and direction

  const sample = (x, y) => {
    const qx = Math.abs(x - 64) - (64 - round);
    const qy = Math.abs(y - 64) - (64 - round);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - round;
    if (outside > 0) return null;
    if (outside > -edge) return 128;
    const right = x >= 64;
    const [a, b, c] = brackets[right ? 1 : 0];
    const onBracket = Math.min(distToSegment(x, y, ...a, ...b), distToSegment(x, y, ...b, ...c)) <= line / 2;
    return onBracket === right ? 255 : 0;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let inside = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const grey = sample(((x + (sx + 0.5) / ss) * 128) / size, ((y + (sy + 0.5) / ss) * 128) / size);
          if (grey === null) continue;
          sum += grey;
          inside += 1;
        }
      }
      const off = (y * size + x) * 4;
      if (inside) rgba.fill(Math.round(sum / inside), off, off + 3);
      rgba[off + 3] = Math.round((inside / (ss * ss)) * 255);
    }
  }
  return encodePng(size, size, rgba);
}

function logoSvg() {
  const { edge, round, line, brackets } = logo(128);
  const path = (points) => `M${points.map((p) => p.join(' ')).join('L')}`;
  const tile = (inset) => `x="${inset}" y="${inset}" width="${128 - 2 * inset}" height="${128 - 2 * inset}" rx="${round - inset}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><clipPath id="t"><rect ${tile(edge / 2)}/></clipPath></defs>`
    + '<g clip-path="url(#t)"><path fill="#fff" d="M0 0h64v128H0z"/><path d="M64 0h64v128H64z"/></g>'
    + `<g fill="none" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round"><path stroke="#000" d="${path(brackets[0])}"/><path stroke="#fff" d="${path(brackets[1])}"/></g>`
    + `<rect ${tile(edge / 2)} fill="none" stroke="#808080" stroke-width="${edge}"/></svg>\n`;
}

// 1. Generate icons
fs.mkdirSync(ICONS_DIR, { recursive: true });
for (const sz of [16, 48, 128]) {
  fs.writeFileSync(path.join(ICONS_DIR, `icon${sz}.png`), renderIcon(sz));
}
const SITE_IMG = path.join(ROOT, 'site', 'img');
fs.writeFileSync(path.join(SITE_IMG, 'logo.svg'), logoSvg());
fs.writeFileSync(path.join(SITE_IMG, 'icon-48.png'), renderIcon(48));
fs.writeFileSync(path.join(SITE_IMG, 'icon.png'), renderIcon(180));

// 2. Preserve existing manifest key if present, else generate deterministic public key
let manifestKey = null;
if (fs.existsSync(MANIFEST_PATH)) {
  try {
    const existing = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    if (existing.key) manifestKey = existing.key;
  } catch { /* regenerate */ }
}

if (!manifestKey) {
  const { publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  // Private key is intentionally discarded (local-only unpacked extension)
  manifestKey = publicKey.toString('base64');
}

const extId = extensionIdFromPubKeyDer(Buffer.from(manifestKey, 'base64'));
const manifest = {
  manifest_version: 3,
  name: 'CF Side Editor',
  version: '1.2.1',
  description: 'Side-by-side Codeforces and AtCoder editor with custom templates, a built-in C++ compiler to run tests, and auto-submit.',
  key: manifestKey,
  permissions: [
    'storage',
    'scripting',
    'notifications',
    'alarms',
    'unlimitedStorage',
  ],
  host_permissions: [
    'https://codeforces.com/*',
    'https://*.codeforces.com/*',
    'https://atcoder.jp/*',
    'https://kenkoooo.com/*',
    'https://ocd-repo.vercel.app/*',
    'http://localhost:3000/*',
    'http://127.0.0.1:27125/*',
  ],
  background: {
    service_worker: 'background.js',
  },
  action: {
    default_title: 'CF Side Editor',
    default_popup: 'popup/popup.html',
    default_icon: {
      16: 'icons/icon16.png',
      48: 'icons/icon48.png',
      128: 'icons/icon128.png',
    },
  },
  icons: {
    16: 'icons/icon16.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png',
  },
  content_scripts: [
    {
      matches: [
        'https://codeforces.com/problemset/problem/*',
        'https://codeforces.com/contest/*/problem/*',
        'https://codeforces.com/gym/*/problem/*',
        'https://codeforces.com/group/*/contest/*/problem/*',
        'https://codeforces.com/edu/course/*/lesson/*/*/practice/contest/*/problem/*',
        'https://*.codeforces.com/problemset/problem/*',
        'https://*.codeforces.com/contest/*/problem/*',
        'https://*.codeforces.com/gym/*/problem/*',
        'https://*.codeforces.com/group/*/contest/*/problem/*',
        'https://*.codeforces.com/edu/course/*/lesson/*/*/practice/contest/*/problem/*',
        'https://atcoder.jp/contests/*/tasks/*',
      ],
      js: ['dist/content.js'],
      run_at: 'document_end',
    },
    // Where dist/ocd.js runs also says which site the extension works with, see background/sites.js.
    { matches: ['https://ocd-repo.vercel.app/*', 'http://localhost:3000/*'], js: ['dist/ocd.js'], run_at: 'document_start' },
    { matches: ['https://ocd-repo.vercel.app/solve/*', 'http://localhost:3000/solve/*', 'https://ocd-repo.vercel.app/rounds/*/solve/*', 'http://localhost:3000/rounds/*/solve/*'], js: ['dist/content.js'], run_at: 'document_start' },
  ],
  commands: {
    'toggle-editor': {
      suggested_key: {
        default: 'Alt+Shift+E',
        mac: 'Command+Shift+E',
      },
      description: 'Show or hide the side editor',
    },
  },
};

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Generated icons (16, 48, 128) and manifest.json`);
console.log(`Pinned Extension ID: ${extId}`);
