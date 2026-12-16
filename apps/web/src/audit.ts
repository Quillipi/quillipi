/**
 * An organization's audit log as its Settings show it (since 0.9.0): each entry in a sentence, who
 * first; since 0.9.1 people's invites, joining, leaving, removal and roles too; since 0.10.0 who can
 * see each notebook, the Members' rules and archiving; since 0.10.2 Guests. Pure, so it is tested
 * without a browser.
 */
import { type AuditEntry, type AuditWho, LEVEL_WORDS, MEMBERS_WORDS, ROLE_WORDS, type OrgRole, isLevel, isMembersGet } from '@inklog/core';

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
    // Who may do what in its notebooks (since 0.10.0)
    case 'notebook access':
      return `changed what everyone gets in ${name} to ${membersWords(entry.now)}${entry.was ? `, was ${membersWords(entry.was)}` : ''}`;
    case 'notebook shared':
      return entry.was ? `changed ${aboutWho(entry, me)} to ${levelWords(entry.now)} in ${name}, was ${levelWords(entry.was)}` : `gave ${aboutWho(entry, me)} ${levelWords(entry.now)} in ${name}`;
    case 'notebook unshared':
      return `took back ${levelWords(entry.was)} in ${name} from ${aboutWho(entry, me)}`;
    case 'org rules':
      return ruleWords(entry);
    case 'notebook archived':
      return `archived ${name}`;
    case 'notebook unarchived':
      return `brought ${name} back from the archive`;
    // Guests (since 0.10.2)
    case 'guest invited':
      return `invited ${aboutWho(entry, me)} as a Guest of ${name}, with ${levelWords(entry.now)}`;
    case 'guest out':
      return `left ${aboutWho(entry, me)} with no notebook here, so they are no longer a Guest`;
  }
}

/** What everyone in an organization gets in a notebook, as Share says it: "Can edit", "No access". */
function membersWords(value: string | undefined): string {
  return isMembersGet(value) ? MEMBERS_WORDS[value] : (value ?? '?');
}

/** A level as Share says it: "Can view", "Full access". */
function levelWords(value: string | undefined): string {
  return isLevel(value) ? LEVEL_WORDS[value].name : (value ?? '?');
}

/** A change to the Members' rules, as Settings word each rule. */
function ruleWords(entry: AuditEntry): string {
  const on = entry.now === 'on';
  switch (entry.rule) {
    case 'makeNotebooks':
      return on ? 'let Members make notebooks' : 'stopped Members making notebooks';
    case 'invite':
      return on ? 'let Members invite people' : 'stopped Members inviting people';
    case 'newNotebooks':
      return `set what everyone gets in new notebooks to ${membersWords(entry.now)}${entry.was ? `, was ${membersWords(entry.was)}` : ''}`;
    default:
      return 'changed a rule';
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
