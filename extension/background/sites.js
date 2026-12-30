/**
 * Which pages the extension works with. The OCD site is named in one place only, the manifest: it is where `dist/ocd.js` runs.
 * The popup loads this file too.
 */
self.cfseSites = (() => {
  const { content_scripts: scripts = [] } = chrome.runtime.getManifest();
  const patterns = scripts.filter((s) => s.js?.includes('dist/ocd.js')).flatMap((s) => s.matches);
  const ocd = patterns.map((pattern) => new URL(pattern.replace(/\*$/, '')).origin);
  const originOf = (url) => {
    try {
      return new URL(url).origin;
    } catch {
      return '';
    }
  };
  const isJudge = (url) => /^https:\/\/((?:[a-z0-9-]+\.)?codeforces\.com|atcoder\.jp)\//i.test(url || '');
  const isOcd = (url) => ocd.includes(originOf(url));
  /** The address of the page whose content script sent a message, or '' when it was no page of a tab. */
  const pageOf = (sender) => {
    if (sender?.id !== chrome.runtime.id || !sender.tab || sender.frameId) return '';
    const url = sender.url || '';
    // Both are filled in by Chrome. A page that is just being left can have a newer address than the script that asks.
    return !sender.origin || originOf(url) === sender.origin ? url : `${sender.origin}/`;
  };
  return { ocd, patterns, isJudge, isOcd, pageOf, originOf };
})();
