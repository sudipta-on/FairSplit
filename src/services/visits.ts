/**
 * Anonymous visit counting for the admin dashboard. Sends a random browser id (kept in this
 * browser only), the page path, the referring site's host name and a device class. No IP address,
 * no user agent, no cookies. Browsers that send Do Not Track or Global Privacy Control are skipped.
 * Off in development unless VITE_TRACK_VISITS=true, and off in automated tests.
 */
const STORAGE_KEY = 'fairsplit-visitor';

function enabled(): boolean {
  const flag = import.meta.env.VITE_TRACK_VISITS as string | undefined;
  if (flag === 'false') return false;
  if (import.meta.env.DEV && flag !== 'true') return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.doNotTrack === '1' || nav.globalPrivacyControl === true) return false;
  return true;
}

function visitorId(): string | null {
  try {
    let id = localStorage.getItem(STORAGE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

function deviceClass(): 'mobile' | 'tablet' | 'desktop' {
  const width = window.innerWidth;
  return width < 768 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop';
}

function referrerHost(): string | null {
  try {
    const host = document.referrer ? new URL(document.referrer).hostname : '';
    return host && host !== window.location.hostname ? host : null;
  } catch {
    return null;
  }
}

const sent = new Set<string>();

export function recordVisit(path: string): void {
  if (!enabled() || path.startsWith('/admin') || path.startsWith('/moderator') || sent.has(path)) return;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  const visitor = visitorId();
  if (!url || !key || !visitor) return;
  sent.add(path);
  void fetch(`${url}/rest/v1/rpc/record_visit`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: key },
    body: JSON.stringify({ visitor, page: path, referrer: referrerHost(), device: deviceClass() }),
  }).catch(() => undefined);
}
