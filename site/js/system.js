// Runs right after the ways to install, before they are drawn, so that nothing moves later: the way for this computer comes first.
(() => {
  const system = `${navigator.userAgentData?.platform || navigator.platform} ${navigator.userAgent}`;
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/android|iphone|ipad|ipod/i.test(system) || (/mac/i.test(system) && navigator.maxTouchPoints > 1)) {
    document.getElementById('on-phone').hidden = false;
    return;
  }
  const [mac, other] = [document.getElementById('on-mac'), document.getElementById('on-other')];
  const mine = /mac/i.test(system) ? mac : other;
  mine.querySelector('.badge').hidden = false;
  if (mine === mac) return;
  mac.before(other);
  other.classList.remove('dark');
  mac.classList.add('dark');
})();
