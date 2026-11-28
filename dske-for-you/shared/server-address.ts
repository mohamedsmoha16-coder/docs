// Test builds ask for the server address on first launch (no rebuild per address). Pure rules, unit-tested.

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * "192.168.1.20:3000" -> "http://192.168.1.20:3000" (a PC on the venue Wi-Fi), "api.example.com" -> "https://api.example.com".
 * Trailing slashes and a trailing "/api" are removed. Returns null for anything that is not a plain http(s) origin.
 */
export function normalizeServerAddress(input: string | null | undefined): string | null {
  let value = (input ?? "").trim();
  if (!value || /\s/.test(value)) return null; // never guess: "bad host" is not "badhost"
  if (!/^https?:\/\//i.test(value)) value = `${PRIVATE_HOST.test(value) ? "http" : "https"}://${value}`;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) return null;
  if (!/^[a-z0-9.-]+$/i.test(url.hostname)) return null;
  const path = url.pathname.replace(/\/+$/, "").replace(/\/api$/, "");
  if (path) return null; // the API lives at the origin root
  return `${url.protocol}//${url.host}`;
}
