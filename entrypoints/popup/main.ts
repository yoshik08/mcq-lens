import { browser } from 'wxt/browser';
import type { Status } from '@/utils/messages';
import { isHostAllowed, loadSettings, normalizeDomain, saveSettings } from '@/utils/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const enabled = $<HTMLInputElement>('enabled');
const hostEl = $('host');
const toggleSite = $<HTMLButtonElement>('toggleSite');
const statusEl = $('status');

let tabUrl = '';

// Firefox lets users withhold or revoke site access for MV3 add-ons; without it
// nothing works, so say so and offer to ask again.
const ALL_SITES = { origins: ['<all_urls>'] };
const perm = $('perm');
$('grant').addEventListener('click', async () => {
  await browser.permissions.request(ALL_SITES).catch(() => false);
  render();
});

async function render() {
  const granted = await browser.permissions.contains(ALL_SITES).catch(() => true);
  perm.hidden = granted;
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

  const st = (await browser.runtime.sendMessage({ type: 'status' }).catch(() => null)) as Status | null;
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

$('options').addEventListener('click', () => browser.runtime.openOptionsPage());

browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  tabUrl = tab?.url ?? '';
  render();
});
setInterval(render, 1500);
