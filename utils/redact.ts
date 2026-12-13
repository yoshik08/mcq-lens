/**
 * Strips things that look like personal or secret data before any text leaves
 * the page. Practice questions never need these, so over-redacting is fine.
 */
type Rule = [RegExp, (match: string) => string];

const RULES: Rule[] = [
  // JWTs and long opaque tokens (API keys, hashes, session ids)
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, () => '[token]'],
  [/\b[A-Za-z0-9_-]{32,}\b/g, () => '[token]'],
  // URLs (can carry session tokens in their query strings)
  [/\bhttps?:\/\/\S+/gi, () => '[link]'],
  // e-mail addresses
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, () => '[email]'],
  // payment-card-like digit runs (13–19 digits, optional spaces/dashes)
  [/\b(?:\d[ -]?){12,18}\d\b/g, () => '[number]'],
  // phone numbers: 10+ digits with optional +country and separators
  [/\+?\d[\d ()-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? '[phone]' : m)],
];

export function redact(text: string): string {
  let out = text;
  for (const [re, fn] of RULES) out = out.replace(re, fn);
  return out;
}
