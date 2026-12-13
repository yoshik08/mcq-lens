import { browser } from 'wxt/browser';
import { GOOGLE_AI_MODE, loadSettings, saveSettings, type Settings } from '@/utils/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const f = {
  enabled: $<HTMLInputElement>('enabled'),
  intervalSec: $<HTMLInputElement>('intervalSec'),
  allowedDomains: $<HTMLTextAreaElement>('allowedDomains'),
  highlightColor: $<HTMLInputElement>('highlightColor'),
  overlayOpacity: $<HTMLInputElement>('overlayOpacity'),
  providerUrl: $<HTMLInputElement>('providerUrl'),
};
const opacityOut = $('opacityOut');
const saved = $('saved');

function fill(s: Settings) {
  f.enabled.checked = s.enabled;
  if (document.activeElement !== f.intervalSec) f.intervalSec.value = String(s.intervalSec);
  if (document.activeElement !== f.allowedDomains) f.allowedDomains.value = s.allowedDomains.join('\n');
  f.highlightColor.value = s.highlightColor;
  f.overlayOpacity.value = String(s.overlayOpacity);
  opacityOut.textContent = `${Math.round(s.overlayOpacity * 100)}%`;
  if (document.activeElement !== f.providerUrl) f.providerUrl.value = s.providerUrl;
}

let flash = 0;
async function save(patch: Partial<Settings>) {
  fill(await saveSettings(patch));
  saved.classList.add('show');
  clearTimeout(flash);
  flash = window.setTimeout(() => saved.classList.remove('show'), 1200);
}

f.enabled.addEventListener('change', () => save({ enabled: f.enabled.checked }));
f.intervalSec.addEventListener('change', () => save({ intervalSec: Number(f.intervalSec.value) }));
f.allowedDomains.addEventListener('change', () => save({ allowedDomains: f.allowedDomains.value.split(/[\n,]+/) }));
f.highlightColor.addEventListener('input', () => save({ highlightColor: f.highlightColor.value }));
f.overlayOpacity.addEventListener('input', () => save({ overlayOpacity: Number(f.overlayOpacity.value) }));
f.providerUrl.addEventListener('change', () => save({ providerUrl: f.providerUrl.value.trim() }));
$('resetProvider').addEventListener('click', () => save({ providerUrl: GOOGLE_AI_MODE }));
$('clear').addEventListener('click', async () => {
  await browser.runtime.sendMessage({ type: 'clear-cache' });
  saved.textContent = 'Cache cleared';
  saved.classList.add('show');
  setTimeout(() => {
    saved.classList.remove('show');
    saved.textContent = 'Saved';
  }, 1400);
});

browser.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && c.settings) loadSettings().then(fill);
});
loadSettings().then(fill);

if (location.hash === '#welcome') $('welcome').hidden = false;
