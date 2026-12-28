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

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 2; // 2x supersampling for crisp edges
  const r = size * 0.22;
  const stroke = Math.max(1.2, size * 0.088);

  const mix = (c1, c2, t) => Math.round(c1 + (c2 - c1) * t);

  const sample = (fx, fy) => {
    // Rounded rect SDF
    const cx = fx - size / 2;
    const cy = fy - size / 2;
    const qx = Math.abs(cx) - (size / 2 - r);
    const qy = Math.abs(cy) - (size / 2 - r);
    const dRect = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    if (dRect > 0) return [0, 0, 0, 0];

    // Subtle dark-slate to deep-navy vertical gradient
    const gy = fy / size;
    let rr = mix(20, 12, gy);
    let gg = mix(27, 16, gy);
    let bb = mix(42, 26, gy);

    // Inner subtle top accent glow / border
    if (dRect > -Math.max(1, size * 0.045)) {
      rr = mix(rr, 59, 0.55);
      gg = mix(gg, 130, 0.55);
      bb = mix(bb, 246, 0.55);
    }

    // Draw crisp `< />` code glyph
    const dLeft1 = distToSegment(fx, fy, size * 0.34, size * 0.35, size * 0.19, size * 0.50);
    const dLeft2 = distToSegment(fx, fy, size * 0.19, size * 0.50, size * 0.34, size * 0.65);
    const dRight1 = distToSegment(fx, fy, size * 0.66, size * 0.35, size * 0.81, size * 0.50);
    const dRight2 = distToSegment(fx, fy, size * 0.81, size * 0.50, size * 0.66, size * 0.65);
    const dSlash = distToSegment(fx, fy, size * 0.56, size * 0.30, size * 0.44, size * 0.70);

    const dBlue = Math.min(dLeft1, dLeft2, dRight1, dRight2);
    if (dBlue <= stroke * 0.55) {
      return [96, 165, 250, 255]; // #60a5fa
    }
    if (dSlash <= stroke * 0.48) {
      return [16, 185, 129, 255]; // #10b981 emerald accent slash
    }
    return [rr, gg, bb, 255];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [rr, gg, bb, aa] = sample(x + (sx + 0.5) / ss, y + (sy + 0.5) / ss);
          rSum += rr * (aa / 255);
          gSum += gg * (aa / 255);
          bSum += bb * (aa / 255);
          aSum += aa;
        }
      }
      const n = ss * ss;
      const a = Math.round(aSum / n);
      const off = (y * size + x) * 4;
      if (a > 0) {
        const af = aSum / (n * 255);
        rgba[off] = Math.min(255, Math.round((rSum / n) / af));
        rgba[off + 1] = Math.min(255, Math.round((gSum / n) / af));
        rgba[off + 2] = Math.min(255, Math.round((bSum / n) / af));
      }
      rgba[off + 3] = a;
    }
  }
  return encodePng(size, size, rgba);
}

// 1. Generate icons
fs.mkdirSync(ICONS_DIR, { recursive: true });
for (const sz of [16, 48, 128]) {
  fs.writeFileSync(path.join(ICONS_DIR, `icon${sz}.png`), renderIcon(sz));
}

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
  version: '1.2.0',
  description: 'Side-by-side Codeforces and AtCoder editor with custom templates, local Mac test runner (g++-16/clang++/python3), and auto-submit.',
  key: manifestKey,
  permissions: [
    'storage',
    'scripting',
    'tabs',
    'notifications',
    'alarms',
    'unlimitedStorage',
  ],
  host_permissions: [
    'https://codeforces.com/*',
    'https://*.codeforces.com/*',
    'https://atcoder.jp/*',
    'https://kenkoooo.com/*',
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
