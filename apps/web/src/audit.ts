/**
 * An organization's audit log as its Settings show it (since 0.9.0): each entry in a sentence, who
 * first. Pure, so it is tested without a browser.
 */
import type { AuditEntry, AuditWho } from '@inklog/core';

/** Who did it, as the log names them: you, a person by name, or an AI and whom it worked for. */
export function auditWho(who: AuditWho, me?: string): string {
  if (who.kind === 'person') return who.id === me ? 'You' : who.name;
  return who.person === me ? `${who.name}, for you,` : who.name;
}

/** What happened, after who did it: "made Acme, on Teams (free during early access)". */
export function auditWhat(entry: AuditEntry): string {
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
  }
}

/** An entry in one sentence: "You made Acme, on Teams (free during early access)." */
export function auditText(entry: AuditEntry, me?: string): string {
  return `${auditWho(entry.who, me)} ${auditWhat(entry)}.`;
}
