/**
 * The compiler inside the extension. It needs workers, which only a page can have, so it lives in engine/engine.html, a page
 * that Chrome keeps out of sight. That one closes itself after some minutes without work.
 */
self.cfseEngine = (() => {
  const PAGE = 'engine/engine.html';
  let opening = null;
  let available = null;

  /** Deep recursion and the console need JavaScript Promise Integration, which Chrome has since version 137. */
  const canRun = () => Boolean(chrome.offscreen) && typeof WebAssembly.Suspending === 'function' && typeof WebAssembly.promising === 'function';

  /** Also false in a copy of the source without the compiler, see compiler.mjs. */
  function isAvailable() {
    available ??= canRun()
      ? fetch(chrome.runtime.getURL('engine/llvm/about.json')).then((res) => res.ok, () => false)
      : Promise.resolve(false);
    return available;
  }

  async function open() {
    const pages = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (pages.length) return;
    opening ??= chrome.offscreen.createDocument({
      url: PAGE,
      reasons: ['WORKERS'],
      justification: 'Compiles the code of the user and runs it on the tests of the problem, on this computer.',
    }).finally(() => { opening = null; });
    await opening;
  }

  /** Answers like the local runner does. Events of a run go to the tab `tabId`. */
  async function request(path, body = null, tabId = 0) {
    const message = { target: 'cfse-engine', path, body, tabId };
    for (let attempt = 0; ; attempt += 1) {
      try {
        await open();
        return await chrome.runtime.sendMessage(message);
      } catch (error) {
        // It may have closed itself in this very moment, or its script is still loading
        if (attempt >= 20) return { ok: false, error: `The built-in compiler does not answer: ${error?.message || error}` };
        await new Promise((resolve) => { setTimeout(resolve, 100); });
      }
    }
  }

  /** Stops a run, without opening the page for it. */
  async function cancel() {
    if (canRun() && (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length) await request('/cancel');
  }

  return { isAvailable, request, cancel };
})();
