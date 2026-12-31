import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(ROOT, 'extension', 'src');
const DIST_DIR = path.join(ROOT, 'extension', 'dist');
/** What is built: each file of dist/ and where it starts. */
const ENTRIES = { 'content.js': 'content.js', 'ocd.js': 'ocd/bridge.js' };
/**
 * `--out <folder>` builds somewhere else, for trying things out without touching the loaded extension. With the name of
 * a .js file it is only the one with the panel.
 */
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : DIST_DIR;
const TARGETS = OUT.endsWith('.js') ? [[OUT, ENTRIES['content.js']]] : Object.entries(ENTRIES).map(([name, entry]) => [path.join(OUT, name), entry]);
const scriptsIn = (dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => path.join(ROOT, dir, f));

/**
 * Tiny zero-dependency ES module bundler that wraps each module in its own
 * closure so top-level identifiers never collide, emitting a single IIFE file
 * ready for Chrome MV3 content scripts.
 */
function bundle(entryPath) {
  const ordered = [];
  const visited = new Set();
  const idMap = new Map();

  function getModId(absPath) {
    if (!idMap.has(absPath)) idMap.set(absPath, `__mod_${idMap.size}`);
    return idMap.get(absPath);
  }

  function visit(absPath) {
    const normalized = path.resolve(absPath);
    if (visited.has(normalized)) return;
    visited.add(normalized);

    const src = fs.readFileSync(normalized, 'utf8');
    const importRegex = /^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm;
    const deps = [];
    let match;
    while ((match = importRegex.exec(src)) !== null) {
      const target = path.resolve(path.dirname(normalized), match[2]);
      deps.push(target);
      visit(target);
    }

    ordered.push({ absPath: normalized, src, deps });
  }

  visit(entryPath);

  const chunks = ['(() => {', '"use strict";'];

  for (const mod of ordered) {
    const modId = getModId(mod.absPath);
    const exportsList = [];

    let body = mod.src;

    // Rewrite named imports: import { a, b as c } from './x.js';
    body = body.replace(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (_full, names, relPath) => {
      const target = path.resolve(path.dirname(mod.absPath), relPath);
      const depId = getModId(target);
      const spec = names
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const parts = s.split(/\s+as\s+/);
          return parts.length === 2 ? `${parts[0].trim()}: ${parts[1].trim()}` : parts[0].trim();
        })
        .join(', ');
      return `const { ${spec} } = ${depId};`;
    });

    // Rewrite exported declarations and collect export names
    body = body.replace(/^export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm, (_f, asyncKw, name) => {
      exportsList.push(name);
      return `${asyncKw || ''}function ${name}`;
    });
    body = body.replace(/^export\s+class\s+([A-Za-z0-9_$]+)/gm, (_f, name) => {
      exportsList.push(name);
      return `class ${name}`;
    });
    body = body.replace(/^export\s+(const|let|var)\s+([A-Za-z0-9_$]+)/gm, (_f, kw, name) => {
      exportsList.push(name);
      return `${kw} ${name}`;
    });

    const relLabel = path.relative(ROOT, mod.absPath);
    chunks.push(`\n// --- ${relLabel} ---`);
    chunks.push(`const ${modId} = (() => {`);
    chunks.push(body.trim());
    if (exportsList.length > 0) {
      chunks.push(`return { ${Array.from(new Set(exportsList)).join(', ')} };`);
    }
    chunks.push('})();');
  }

  chunks.push('})();\n');
  return chunks.join('\n');
}

function build(outFile, entry) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const output = bundle(path.join(SRC_DIR, entry));
  // Chrome rejects the whole script as "not UTF-8" when it holds an unescaped non-character like U+FFFF.
  const refused = output.match(/[\p{Noncharacter_Code_Point}\p{Surrogate}]/u);
  if (refused) throw new Error(`Character U+${refused[0].codePointAt(0).toString(16).toUpperCase()} must be escaped, or Chrome will not load the script`);
  fs.writeFileSync(outFile, output, 'utf8');
  // Verify syntax with Node
  execFileSync(process.execPath, ['--check', outFile]);
  const kb = (Buffer.byteLength(output, 'utf8') / 1024).toFixed(1);
  console.log(`Built ${path.relative(process.cwd(), outFile)} (${kb} KB)`);
}

/** The compiler inside the extension judges as the local runner does, with the same code. */
function copyShared() {
  const [from, to] = [path.join(ROOT, 'native-host', 'shared'), path.join(ROOT, 'extension', 'engine', 'shared')];
  fs.mkdirSync(to, { recursive: true });
  for (const file of fs.readdirSync(from)) fs.writeFileSync(path.join(to, file), `// Copied from native-host/shared/${file} by build.mjs. Do not edit.\n${fs.readFileSync(path.join(from, file), 'utf8')}`);
}

copyShared();
for (const [outFile, entry] of TARGETS) build(outFile, entry);
const others = ['extension/background.js', 'extension/src/submit-autofill.js', 'extension/popup/popup.js'].map((f) => path.join(ROOT, f));
for (const file of [...others, ...scriptsIn('extension/background'), ...scriptsIn('extension/engine').filter((f) => !f.includes('llvm')), ...scriptsIn('native-host')]) execFileSync(process.execPath, ['--check', file]);
console.log('Syntax checks passed.');
