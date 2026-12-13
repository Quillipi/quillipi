/**
 * An organization's audit log as its Settings show it (since 0.9.0): each entry in a sentence, who
 * first; since 0.9.1 people's invites, joining, leaving, removal and roles too. Pure, so it is
 * tested without a browser.
 */
import { type AuditEntry, type AuditWho, ROLE_WORDS, type OrgRole } from '@inklog/core';

/** Who did it, as the log names them: you, a person by name, or an AI and whom it worked for. */
export function auditWho(who: AuditWho, me?: string): string {
  if (who.kind === 'person') return who.id === me ? 'You' : who.name;
  return who.person === me ? `${who.name}, for you,` : who.name;
}

/** What happened, after who did it: "made Acme, on Teams (free during early access)". */
export function auditWhat(entry: AuditEntry, me?: string): string {
  const name = entry.name ?? '';
  switch (entry.what) {
    case 'org made':
      return `made ${name}${entry.now ? `, on ${entry.now.replace(/^Teams, /, 'Teams (').replace(/early access$/, 'early access)')}` : ''}`;
    case 'org renamed':
      return `renamed it from ${entry.was ?? '?'} to ${entry.now ?? name}`;
    case 'org address':
      return `changed its address from ${entry.was ?? '?'} to ${entry.now ?? '?'}`;
    case 'org colour':
      return 'changed its colour';
    case 'notebook made':
      return `made the notebook ${name}`;
    case 'notebook moved in':
      return `moved ${name} in, from ${entry.was ?? 'elsewhere'}`;
    case 'notebook moved out':
      return `moved ${name} out, to ${entry.now ?? 'elsewhere'}`;
    // People (since 0.9.1)
    case 'person invited':
      return `invited ${aboutWho(entry, me)} as ${aRole(entry.now)}`;
    case 'invite cancelled':
      return entry.about ? `cancelled the invite for ${aboutWho(entry, me)}` : 'cancelled the invite link';
    case 'invite declined':
      return 'said no to an invite';
    case 'invite link made':
      return 'made an invite link, for Members';
    case 'invite link reset':
      return 'reset the invite link; the old one stopped';
    case 'joined':
      return `joined as ${aRole(entry.now)}, ${entry.how === 'link' ? `with the invite link from ${entry.by ?? 'someone'}` : `invited by ${entry.by ?? 'someone'}`}`;
    case 'left':
      return 'left';
    case 'removed':
      return `removed ${aboutWho(entry, me)}`;
    case 'role changed':
      return `made ${aboutWho(entry, me)} ${aRole(entry.now)}${entry.was ? `, was ${ROLE_WORDS[entry.was as OrgRole] ?? entry.was}` : ''}`;
  }
}

/** The person an entry is about: you, or by name and username. */
function aboutWho(entry: AuditEntry, me?: string): string {
  const about = entry.about;
  if (!about) return 'someone';
  if (about.id === me) return 'you';
  return about.login && about.login !== about.name ? `${about.name} (@${about.login})` : about.name;
}

/** A role in a sentence: "a Member", "an Admin". */
function aRole(role: string | undefined): string {
  const word = ROLE_WORDS[role as OrgRole] ?? 'Member';
  return `${word === 'Admin' || word === 'Owner' ? 'an' : 'a'} ${word}`;
}

/** An entry in one sentence: "You made Acme, on Teams (free during early access)." */
export function auditText(entry: AuditEntry, me?: string): string {
  return `${auditWho(entry.who, me)} ${auditWhat(entry, me)}.`;
}
