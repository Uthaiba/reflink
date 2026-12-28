// Recovery links must return to an HTTPS application, never a local HTTP preview.
export function resolveRecoveryRedirect(origin, configuredUrl) {
  try {
    const url = new URL(configuredUrl || origin);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) return null;
    if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost')) return null;
    return url.href;
  } catch { return null; }
}
