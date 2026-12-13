import type { Status } from '@/utils/messages';
import { isHostAllowed, loadSettings, normalizeDomain, saveSettings } from '@/utils/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const enabled = $<HTMLInputElement>('enabled');
const hostEl = $('host');
const toggleSite = $<HTMLButtonElement>('toggleSite');
const statusEl = $('status');

let tabUrl = '';

async function render() {
  const s = await loadSettings();
  enabled.checked = s.enabled;
  let host = '';
  try {
    const u = new URL(tabUrl);
    host = u.protocol === 'file:' ? 'file://' : /^https?:$/.test(u.protocol) ? u.hostname : '';
  } catch {
    /* no tab url */
  }
  hostEl.textContent = host || 'Not a web page';
  const allowed = host ? isHostAllowed(tabUrl, s.allowedDomains) : false;
  toggleSite.disabled = !host;
  toggleSite.textContent = allowed ? 'Remove' : 'Allow';
  toggleSite.dataset.allowed = String(allowed);

  const st = (await chrome.runtime.sendMessage({ type: 'status' }).catch(() => null)) as Status | null;
  statusEl.classList.remove('warn');
  if (!s.enabled) statusEl.textContent = 'Off.';
  else if (!allowed) statusEl.textContent = 'On, but not active on this site.';
  else if (st?.blockedUntil || st?.lastError) {
    statusEl.classList.add('warn');
    statusEl.textContent = st.lastError ?? 'Paused by Google.';
  } else if (st && (st.busy || st.queue)) statusEl.textContent = `Searching… ${st.queue} in queue`;
  else statusEl.textContent = `Watching this page every ${s.intervalSec}s.`;
}

enabled.addEventListener('change', async () => {
  await saveSettings({ enabled: enabled.checked });
  render();
});

toggleSite.addEventListener('click', async () => {
  const s = await loadSettings();
  const u = new URL(tabUrl);
  const entry = u.protocol === 'file:' ? 'file://' : normalizeDomain(u.hostname);
  const list =
    toggleSite.dataset.allowed === 'true'
      ? s.allowedDomains.filter((d) => !isHostAllowed(tabUrl, [d]))
      : [...s.allowedDomains, entry];
  await saveSettings({ allowedDomains: list });
  render();
});

$('options').addEventListener('click', () => chrome.runtime.openOptionsPage());

chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  tabUrl = tab?.url ?? '';
  render();
});
setInterval(render, 1500);
