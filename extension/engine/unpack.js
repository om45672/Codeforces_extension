/**
 * Opens the packed parts of the compiler (slim.mjs packs them). That takes a second, so the browser keeps what came out, and
 * only the first start after an installation or an update has to do it.
 */
const KEPT = 'cfse-compiler-';

/** Unpacks an .xz file in one go, with the decoder in unxz.wasm. */
export function unxz(decoder, packed, size) {
  const { memory, room, unxz: run } = new WebAssembly.Instance(decoder).exports;
  const start = room(packed.length + size) >>> 0;
  if (!start) throw new Error('There is not enough memory for the built-in compiler.');
  new Uint8Array(memory.buffer).set(packed, start);
  if (run(start, packed.length, start + packed.length, size) !== size) throw new Error('The files of the built-in compiler are damaged. Install the extension again.');
  return new Uint8Array(memory.buffer, start + packed.length, size);
}

/** Where unpacked files are kept, or null. Files of an older compiler are thrown away. */
async function openKept(recipe) {
  try {
    if (globalThis.location?.protocol !== 'chrome-extension:') return null;
    const name = KEPT + recipe;
    for (const old of await caches.keys()) if (old.startsWith(KEPT) && old !== name) await caches.delete(old);
    return await caches.open(name);
  } catch {
    return null;
  }
}

/** Throws away what was unpacked. */
export async function forgetUnpacked() {
  for (const name of await caches.keys()) if (name.startsWith(KEPT)) await caches.delete(name);
}

/** A Response with the unpacked file `name` of llvm/. `load` is fetch, or what stands in for it outside a browser. */
export async function fetchUnpacked(name, load) {
  const get = (file) => load(new URL(`./llvm/${file}`, import.meta.url));
  const { recipe, sizes } = await (await get('about.json')).json();
  const kept = await openKept(recipe);
  // A cache wants an address of the web. Nothing is ever fetched from this one.
  const key = `https://compiler.invalid/${name}`;
  const found = await kept?.match(key).catch(() => null);
  if (found) return found;
  const [decoder, packed] = await Promise.all([get('unxz.wasm'), get(`${name}.xz`)].map(async (file) => (await file).arrayBuffer()));
  const bytes = unxz(new WebAssembly.Module(decoder), new Uint8Array(packed), sizes[name]);
  const response = () => new Response(bytes, { headers: { 'content-type': name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } });
  // Without room on the disk it is unpacked again next time
  void kept?.put(key, response()).catch(() => {});
  return response();
}
