/** `chrome` as a content script sees it. The storage is kept in memory and is gone with the page. */
export function createChrome(answer) {
  const kept = new Map();
  const changed = new Set();
  const heard = new Set();
  const copy = (value) => (value === undefined ? undefined : structuredClone(value));

  /** Chrome takes a callback or gives a promise. Either way the answer comes later. */
  const reply = (value, callback) => {
    const later = Promise.resolve(value);
    if (!callback) return later;
    later.then(callback);
    return undefined;
  };
  const change = (entries) => {
    const changes = {};
    for (const [key, value] of entries) {
      changes[key] = { oldValue: copy(kept.get(key)), newValue: copy(value) };
      if (value === undefined) kept.delete(key);
      else kept.set(key, copy(value));
    }
    queueMicrotask(() => changed.forEach((listener) => listener(changes, 'local')));
  };
  const pick = (keys) => {
    const wanted = keys === null || keys === undefined ? [...kept.keys()] : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    const defaults = keys && typeof keys === 'object' && !Array.isArray(keys) ? keys : {};
    return Object.fromEntries(wanted.filter((key) => kept.has(key) || key in defaults).map((key) => [key, copy(kept.has(key) ? kept.get(key) : defaults[key])]));
  };
  const event = (listeners) => ({ addListener: (f) => listeners.add(f), removeListener: (f) => listeners.delete(f), hasListener: (f) => listeners.has(f) });

  return {
    chrome: {
      runtime: {
        id: 'demo',
        lastError: undefined,
        sendMessage: (message, callback) => reply(answer(copy(message)), callback),
        onMessage: event(heard),
      },
      storage: {
        onChanged: event(changed),
        local: {
          get: (keys, callback) => reply(pick(keys), callback),
          getKeys: (callback) => reply([...kept.keys()], callback),
          set: (items, callback) => { change(Object.entries(items)); return reply(undefined, callback); },
          remove: (keys, callback) => { change([keys].flat().map((key) => [key, undefined])); return reply(undefined, callback); },
        },
      },
    },
    /** A message to the page, as from the background worker. */
    tell: (message) => heard.forEach((listener) => listener(copy(message))),
    /** Starts the storage over with these values. */
    fill: (values) => {
      kept.clear();
      for (const [key, value] of Object.entries(values)) kept.set(key, copy(value));
    },
    /** The page is about to be replaced by another one: nobody listens any more. */
    disconnect: () => { changed.clear(); heard.clear(); },
  };
}
