/**
 * Signs this browser out: a form posted from Quillipi itself to its `/signout`, so another site
 * can't do it, which clears the session cookie and opens the sign-in page. With `everywhere`,
 * every session of this person ends at once (since 0.9.1).
 */
export function signOut(everywhere = false): void {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = '/signout';
  if (everywhere) {
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = 'everywhere';
    field.value = '1';
    form.append(field);
  }
  document.body.append(form);
  form.submit();
}
