/**
 * The signed connection to the Apps Script relay (docs/ARCHITECTURE.md §9.1), shared by the mail
 * worker and sheet backups. Every request body is { payload, ts, sig } with sig = hex HMAC-SHA256 of
 * `${ts}.${payload}` under APPS_SCRIPT_SECRET (Apps Script's doPost can't read headers).
 *
 * Secrets: APPS_SCRIPT_URL, APPS_SCRIPT_SECRET.
 */

/** Same clean-up as the script: copy-pasted secrets often carry spaces or quotes. */
export const relaySecret = () =>
  (Deno.env.get('APPS_SCRIPT_SECRET') ?? '').trim().replace(/^["']|["']$/g, '');

export const relayConfigured = () => Boolean(Deno.env.get('APPS_SCRIPT_URL') && relaySecret());

export interface RelayHealth {
  reachable: boolean;
  /** The script project that answered, to compare with Project Settings → IDs → Script ID. */
  scriptId?: string;
  secretSet?: boolean;
  propertyNames?: string[];
  version?: number;
  /** Set when the URL answered but not with the current relay (old deployment, wrong URL). */
  problem?: 'old_version' | 'not_json' | 'unreachable';
  secretLength: number;
}

/** Asks the relay (GET) which script project it is and whether it can see its secret. */
export async function relayHealth(): Promise<RelayHealth> {
  const secretLength = relaySecret().length;
  const url = Deno.env.get('APPS_SCRIPT_URL');
  if (!url) return { reachable: false, problem: 'unreachable', secretLength };
  try {
    const response = await fetch(url, { redirect: 'follow' });
    const text = await response.text();
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Apps Script answers "Script function not found: doGet" as HTML for the old relay.
      return {
        reachable: true,
        problem: /doGet/.test(text) ? 'old_version' : 'not_json',
        secretLength,
      };
    }
    return {
      reachable: true,
      scriptId: typeof body.scriptId === 'string' ? body.scriptId : undefined,
      secretSet: body.secretSet === true,
      propertyNames: Array.isArray(body.propertyNames) ? body.propertyNames.map(String) : [],
      version: typeof body.version === 'number' ? body.version : undefined,
      secretLength,
    };
  } catch {
    return { reachable: false, problem: 'unreachable', secretLength };
  }
}

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** JSON with every non-ASCII character (“ ” ’ ₹ …) escaped as \uXXXX: it means the same, but the signed
 *  text is plain ASCII, so the script's HMAC matches whatever charset it hashes with. */
function asciiJson(value: unknown) {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/**
 * Sends one signed request to the Apps Script relay and returns its JSON answer. `message.kind` picks
 * what the script does (email by default; sheet_info, sheet_check, sheet_write, sheet_read).
 */
export async function callRelay(
  message: Record<string, unknown>,
  timeoutMs = 60_000,
): Promise<Record<string, unknown>> {
  const scriptUrl = Deno.env.get('APPS_SCRIPT_URL');
  const secret = relaySecret();
  if (!scriptUrl || !secret) return { ok: false, error: 'relay_not_configured' };
  const payload = asciiJson(message);
  const ts = String(Date.now());
  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload, ts, sig: await hmacHex(secret, `${ts}.${payload}`) }),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const result = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    return result ?? { ok: false, error: `http_${String(response.status)}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

/**
 * Checks a request the relay signed (the scheduled backup): same secret, same `${ts}.${payload}` HMAC,
 * at most five minutes old. Returns the payload, or null.
 */
export async function verifyRelaySigned(body: unknown): Promise<Record<string, unknown> | null> {
  const secret = relaySecret();
  if (!secret || typeof body !== 'object' || body === null) return null;
  const { payload, ts, sig } = body as Record<string, unknown>;
  if (typeof payload !== 'string' || typeof ts !== 'string' || typeof sig !== 'string') return null;
  const age = Math.abs(Date.now() - Number(ts));
  if (!Number.isFinite(age) || age > 5 * 60 * 1000) return null;
  const expected = await hmacHex(secret, `${ts}.${payload}`);
  let diff = expected.length === sig.length ? 0 : 1;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (sig.charCodeAt(i) || 0);
  if (diff !== 0) return null;
  try {
    const parsed = JSON.parse(payload) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
