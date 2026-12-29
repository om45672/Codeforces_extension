// Runs right after the ways to install, before they are drawn, so that nothing moves later: the way for this computer comes first.
(() => {
  const system = `${navigator.userAgentData?.platform || navigator.platform} ${navigator.userAgent}`;
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/android|iphone|ipad|ipod/i.test(system) || (/mac/i.test(system) && navigator.maxTouchPoints > 1)) {
    document.getElementById('on-phone').hidden = false;
    return;
  }
  if (/cros|chrome ?os|chromium os/i.test(system)) return; // it says that it is Linux too
  const mine = document.getElementById(/mac/i.test(system) ? 'on-mac' : /\bwin/i.test(system) ? 'on-windows' : 'on-linux');
  mine.querySelector('.badge').hidden = false;
  document.getElementById('on-mac').before(mine);
  // White on the left, black on the right.
  document.querySelectorAll('.way').forEach((way, i) => way.classList.toggle('dark', i % 2 === 1));
})();
