const KEY_SETTINGS = 'cfse:settings';
const INSTALL_CMD = 'bash /Users/apple/Code/C_Cpp_shit/Codeforces_extension/install.sh';

const hostBadge = document.getElementById('host-badge');
const toggleBtn = document.getElementById('toggle-btn');
const autoOpenEl = document.getElementById('auto-open');
const hideSidebarEl = document.getElementById('hide-sidebar');
const toolchainInfo = document.getElementById('toolchain-info');
const installBox = document.getElementById('install-box');
const copyCmdBtn = document.getElementById('copy-cmd');

chrome.storage.local.get([KEY_SETTINGS], (res) => {
  const s = res?.[KEY_SETTINGS] || {};
  document.documentElement.dataset.theme = s.theme === 'light' ? 'light' : 'dark';
  autoOpenEl.checked = s.autoOpen !== false;
  hideSidebarEl.checked = s.hideSidebar !== false;
});

function updateSetting(patch) {
  chrome.storage.local.get([KEY_SETTINGS], (res) => {
    const next = { ...(res?.[KEY_SETTINGS] || {}), ...patch };
    chrome.storage.local.set({ [KEY_SETTINGS]: next });
  });
}

autoOpenEl.addEventListener('change', () => updateSetting({ autoOpen: autoOpenEl.checked }));
hideSidebarEl.addEventListener('change', () => updateSetting({ hideSidebar: hideSidebarEl.checked }));

toggleBtn.addEventListener('click', () => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs?.[0];
    if (!tab?.id) return;
    chrome.tabs.sendMessage(tab.id, { type: 'cfse:toggle-panel' }, () => {
      if (chrome.runtime.lastError) {
        toggleBtn.textContent = 'Open a Codeforces problem first';
        setTimeout(() => {
          toggleBtn.textContent = 'Toggle editor on this tab';
        }, 1800);
      } else {
        window.close();
      }
    });
  });
});

copyCmdBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(INSTALL_CMD).catch(() => {});
  copyCmdBtn.textContent = 'Copied!';
  setTimeout(() => {
    copyCmdBtn.textContent = 'Copy install command';
  }, 1500);
});

chrome.runtime.sendMessage({ type: 'cfse:native-ping', refresh: true }, (res) => {
  if (chrome.runtime.lastError || !res?.ok) {
    hostBadge.textContent = 'Offline';
    hostBadge.className = 'badge err';
    toolchainInfo.textContent = res?.error || chrome.runtime.lastError?.message || 'Local runner daemon not installed.';
    installBox.hidden = false;
    return;
  }
  hostBadge.textContent = 'Connected';
  hostBadge.className = 'badge ok';
  installBox.hidden = true;
  const tc = res.toolchains || {};
  const lines = [
    `C++    : ${tc.cpp?.options?.[0]?.label || 'missing'}`,
    `C      : ${tc.c?.options?.[0]?.label || 'missing'}`,
    `Python : ${tc.python?.options?.[0]?.version || 'missing'}`,
    `Java   : ${tc.java?.available ? tc.java.version : 'not installed'}`,
    `Node   : ${res.nodeVersion}`,
  ];
  toolchainInfo.textContent = lines.join('\n');
});
