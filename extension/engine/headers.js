/**
 * Where the compiler finds headers that were compiled ahead (headerFor in compile.js). Reading them takes most of the time of a
 * compilation. Each would make the download 20 MB larger, so they are made here: the usual ones after an installation or an
 * update, any other after the first program that needs it. The browser keeps them.
 */
const KEPT = 'cfse-headers-';
/** Each takes about 35 MB on the disk. */
const MOST = 8;

/** A cache wants an address of the web. Nothing is ever fetched from this one. */
const addressOf = (key) => `https://headers.invalid/${encodeURIComponent(key)}`;

let last = { key: '', bytes: null };
let cache = null; // a promise of the cache, or of null without a place for it

async function open() {
  try {
    // Made by another compiler they are of no use
    const name = KEPT + (await (await fetch(new URL('./llvm/about.json', import.meta.url))).json()).recipe;
    for (const old of await caches.keys()) if (old.startsWith(KEPT) && old !== name) await caches.delete(old);
    return await caches.open(name);
  } catch {
    return null;
  }
}

const findKept = async (key) => (await (cache ??= open()))?.match(addressOf(key));

export const hasHeader = async (key) => last.key === key || Boolean(await findKept(key).catch(() => null));

/** The bytes of a header, or null when there is none for these flags yet. */
export async function findHeader(key) {
  if (last.key === key) return last.bytes;
  const found = await findKept(key);
  if (!found) return null;
  last = { key, bytes: new Uint8Array(await found.arrayBuffer()) };
  return last.bytes;
}

/** False when it is only here until this worker ends, for example on a full disk. */
export async function keepHeader(key, bytes) {
  last = { key, bytes };
  try {
    const kept = await (cache ??= open());
    const old = await kept.keys();
    await Promise.all(old.slice(0, Math.max(0, old.length + 1 - MOST)).map((request) => kept.delete(request)));
    await kept.put(addressOf(key), new Response(bytes));
    return true;
  } catch {
    return false;
  }
}

/** For one that Clang refuses. */
export async function dropHeader(key) {
  if (last.key === key) last = { key: '', bytes: null };
  await (await (cache ??= open()))?.delete(addressOf(key));
}
