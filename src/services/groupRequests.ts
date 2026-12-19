/** Public "request a new group" form → Edge Function `request-group`. */

export interface GroupRequestInput {
  fullName: string;
  email: string;
  groupName: string;
  /** Optional note to the administrator, e.g. why the group is needed. */
  message: string;
  /** Honeypot: hidden from people, left empty. */
  website: string;
}

export type GroupRequestField = Exclude<keyof GroupRequestInput, 'website'>;

export type GroupRequestOutcome =
  | { ok: true; reference: string }
  | { ok: false; fields: Partial<Record<GroupRequestField, string>>; message?: string };

export const MESSAGE_LIMIT = 1000;

/** Same rules as the server, so people see problems before sending. The server checks again. */
export function validateGroupRequest(input: GroupRequestInput): Partial<Record<GroupRequestField, string>> {
  const errors: Partial<Record<GroupRequestField, string>> = {};
  if (input.fullName.trim().length < 2) errors.fullName = 'Enter your name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) errors.email = 'Enter a valid email address.';
  if (input.groupName.trim().length < 2) errors.groupName = 'Give the group a name.';
  if (input.message.length > MESSAGE_LIMIT) errors.message = 'Keep the message under 1,000 characters.';
  return errors;
}

export async function submitGroupRequest(input: GroupRequestInput): Promise<GroupRequestOutcome> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !key) return { ok: false, fields: {}, message: 'Requests are not set up in this build.' };
  let response: Response;
  try {
    response = await fetch(`${url}/functions/v1/request-group`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key },
      body: JSON.stringify(input),
    });
  } catch {
    return { ok: false, fields: {}, message: "Couldn't send. Check your connection and try again." };
  }
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    reference?: string;
    fields?: Partial<Record<GroupRequestField, string>>;
  };
  if (response.ok && body.ok === true && body.reference) return { ok: true, reference: body.reference };
  if (response.status === 422) return { ok: false, fields: body.fields ?? {} };
  if (response.status === 429)
    return {
      ok: false,
      fields: {},
      message: 'Too many requests from this connection. Try again in an hour.',
    };
  return { ok: false, fields: {}, message: "Couldn't send the request. Try again in a few minutes." };
}
