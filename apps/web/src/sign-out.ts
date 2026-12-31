import { forgetWho } from './who';

/**
 * Signs this browser out: Quillipi clears its session cookie, this browser's other tabs hear that it
 * is nobody's (since 0.14.0), and the sign-in page opens. With `everywhere`, every session of this
 * person ends at once (since 0.9.1). Only Quillipi's own pages can ask it: another site's request
 * says where it comes from, and is refused.
 */
export async function signOut(everywhere = false): Promise<void> {
  const fields: Record<string, string> = everywhere ? { everywhere: '1' } : {};
  try {
    // Quillipi answers with a redirect to the sign-in page, which a page's own request can't read but can tell.
    const answer = await fetch('/signout', { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual' });
    if (answer.type !== 'opaqueredirect') return post(fields);
    forgetWho();
    location.assign('/signin');
  } catch {
    post(fields);
  }
}

/** The same as a form, whose answer the browser shows: for when it didn't work, so the person sees why. */
function post(fields: Record<string, string>): void {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = '/signout';
  for (const [name, value] of Object.entries(fields)) {
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = name;
    field.value = value;
    form.append(field);
  }
  document.body.append(form);
  form.submit();
}
