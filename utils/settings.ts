import { browser } from 'wxt/browser';
export interface Settings {
  enabled: boolean;
  /** How often the page is rescanned for questions, in seconds. */
  intervalSec: number;
  /** Hostnames the content script may run on. Subdomains match. `*` = everywhere. */
  allowedDomains: string[];
  highlightColor: string;
  /** 0.1 – 1, applied to the whole overlay. */
  overlayOpacity: number;
  /**
   * Prefix the URL-encoded prompt is appended to. Defaults to Google AI Mode.
   * Changed only for local testing (the e2e suite points it at a mock page).
   */
  providerUrl: string;
}

export const GOOGLE_AI_MODE = 'https://www.google.com/search?udm=50&q=';

export const DEFAULT_SETTINGS: Settings = {
  enabled: false,
  intervalSec: 5,
  allowedDomains: ['localhost', '127.0.0.1'],
  highlightColor: '#22c55e',
  overlayOpacity: 0.9,
  providerUrl: GOOGLE_AI_MODE,
};

export const MIN_INTERVAL = 2;
export const MAX_INTERVAL = 3600;

export function sanitizeSettings(raw: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(raw ?? {}) };
  const interval = Number(s.intervalSec);
  const opacity = Number(s.overlayOpacity);
  return {
    enabled: Boolean(s.enabled),
    intervalSec: Number.isFinite(interval)
      ? Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Math.round(interval)))
      : DEFAULT_SETTINGS.intervalSec,
    allowedDomains: normalizeDomains(Array.isArray(s.allowedDomains) ? s.allowedDomains : []),
    highlightColor: /^#[0-9a-f]{6}$/i.test(s.highlightColor) ? s.highlightColor : DEFAULT_SETTINGS.highlightColor,
    overlayOpacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.1, opacity)) : DEFAULT_SETTINGS.overlayOpacity,
    providerUrl: /^https?:\/\//.test(s.providerUrl) ? s.providerUrl : GOOGLE_AI_MODE,
  };
}

/** Accepts "https://sub.example.com:8080/path", "*.example.com", "example.com" and keeps the hostname. */
export function normalizeDomain(entry: string): string {
  let d = entry.trim().toLowerCase();
  if (!d) return '';
  if (d === '*' || d === 'file://' || d === 'file') return d === '*' ? '*' : 'file://';
  d = d.replace(/^[a-z]+:\/\//, '').replace(/^\*\./, '');
  d = d.split('/')[0].split('?')[0].split('#')[0];
  // strip port (but not IPv6 brackets)
  if (!d.startsWith('[')) d = d.replace(/:\d+$/, '');
  return d;
}

export function normalizeDomains(list: string[]): string[] {
  return [...new Set(list.map(normalizeDomain).filter(Boolean))];
}

export function isHostAllowed(url: string, allowed: string[]): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'file:') return allowed.includes('file://') || allowed.includes('*');
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  return allowed.some((d) => d === '*' || host === d || host.endsWith('.' + d));
}

export async function loadSettings(): Promise<Settings> {
  const raw = await browser.storage.local.get('settings');
  return sanitizeSettings(raw.settings as Partial<Settings> | undefined);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitizeSettings({ ...(await loadSettings()), ...patch });
  await browser.storage.local.set({ settings: next });
  return next;
}
