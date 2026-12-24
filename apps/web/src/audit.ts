/**
 * An organization's audit log as its Settings show it (since 0.9.0): each entry in a sentence, who
 * first; since 0.9.1 people's invites, joining, leaving, removal and roles too; since 0.10.0 who can
 * see each notebook, the Members' rules and archiving; since 0.10.2 Guests; since 0.10.3 deleting,
 * restoring and, by Quillipi itself, erasing; since 0.11.0 the rules for AIs, a notebook's own rule
 * for AIs and the instructions for every notebook; since 0.11.2 the organization's own keys, made,
 * renamed, changed and deleted, and a plain sentence for any entry a later release wrote; since 0.13.0
 * whose commits need review in a notebook, and each waiting commit a person approved or sent back.
 * Pure, so it is tested without a browser.
 */
import {
  AI_RULE_WORDS,
  type AuditEntry,
  type AuditWho,
  LEVEL_WORDS,
  MEMBERS_WORDS,
  NOTEBOOK_RULE_WORDS,
  ORG_KEY_MODE_WORDS,
  REVIEW_WORDS,
  ROLE_WORDS,
  type OrgRole,
  isAiMode,
  isLevel,
  isMembersGet,
  isNotebookAiRule,
  isReviewRule,
} from '@inklog/core';

/**
 * Who did it, as the log names them: you, a person by name, an AI and whom it worked for, or
 * Quillipi itself. Someone else's AI goes with its person's name (since 0.11.0): "Codex (Ravi Rao)".
 */
export function auditWho(who: AuditWho, me?: string): string {
  if (who.kind === 'person') return who.id === me ? 'You' : who.name;
  if (who.kind === 'quillipi') return 'Quillipi';
  if (who.person !== undefined && who.person === me) return `${who.name}, for you,`;
  return who.personName ? `${who.name} (${who.personName})` : who.name;
}

/**
 * What happened, after who did it: "made Acme, on Teams (free during early access)". `org` is the
 * organization's name now, for its own keys (since 0.11.2): "made Acme’s key n8n".
 */
export function auditWhat(entry: AuditEntry, me?: string, org?: string): string {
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
    // Deleting (since 0.10.3)
    case 'notebook deleted':
      return `deleted ${name}; it waits in Recently deleted for 30 days`;
    case 'notebook restored':
      return `restored ${name}${entry.now ? `, as ${entry.now}, since another notebook had its name` : ''}`;
    case 'notebook erased':
      return entry.now === 'backed up'
        ? `erased ${name}’s copy here, 30 days after it was deleted; its history stays on GitHub`
        : `erased ${name}, 30 days after it was deleted; it wasn’t backed up to GitHub, so nothing of it is left`;
    case 'org deleted':
      return `deleted ${name}, with its notebooks`;
    case 'org restored':
      return `restored ${name}, with its notebooks and people`;
    // AIs in teams (since 0.11.0)
    case 'ai rules':
      return aiRuleWords(entry);
    case 'notebook ai rule':
      return entry.now === 'none'
        ? `took away ${name}’s own rule for AIs, which was ${notebookRuleWords(entry.was)}; AIs follow the organization’s rule there again`
        : `set ${name}’s own rule for AIs to ${notebookRuleWords(entry.now)}${entry.was && entry.was !== 'none' ? `, was ${notebookRuleWords(entry.was)}` : ''}`;
    case 'org instructions':
      return 'changed the instructions for every notebook in it, which every AI here gets';
    // Its own keys, for bots (since 0.11.2)
    case 'org key made':
      return `made ${keyOf(org)} ${name}: ${orgKeyModeWords(entry.now)}, in ${keyNotebooks(entry.notebooks, org)}`;
    case 'org key renamed':
      return `renamed ${keyOf(org)} ${entry.was ?? '?'} to ${entry.now ?? name}`;
    case 'org key mode':
      return `changed what ${name} may do to ${orgKeyModeWords(entry.now)}${entry.was ? `, was ${orgKeyModeWords(entry.was)}` : ''}`;
    case 'org key notebooks':
      return `changed the notebooks ${name} may use to ${keyNotebooks(entry.notebooks, org)}, was ${keyNotebooks(entry.wasNotebooks, org)}`;
    case 'org key deleted':
      return `deleted ${keyOf(org)} ${name}; it stopped at once`;
    // Review (since 0.13.0)
    case 'notebook review rule':
      return `changed whose commits need review in ${name} to ${reviewWords(entry.now)}, was ${reviewWords(entry.was)}`;
    case 'commit approved':
      return `approved ${commitWords(entry)}${entry.commit?.number ? ` as #${entry.commit.number}` : ''}`;
    case 'commit sent back':
      return `sent back ${commitWords(entry)}${entry.commit?.note ? `: “${entry.commit.note}”` : ''}`;
    // An entry a later Quillipi wrote, which this one can't word, as after going back to an earlier release.
    default:
      return 'made a change that this version of Quillipi can’t describe';
  }
}

/** Whose key it is, before its name: "Acme’s key". */
function keyOf(org: string | undefined): string {
  return `${whoseOrg(org)} key`;
}

/** Whose it is: "Acme’s", or "the organization’s" where its name isn't known. */
function whoseOrg(org: string | undefined): string {
  return org ? `${org}’s` : 'the organization’s';
}

/** What an organization's key may do, as its dialog names it: "Commits wait for review". */
function orgKeyModeWords(value: string | undefined): string {
  return isAiMode(value) ? ORG_KEY_MODE_WORDS[value].name : (value ?? '?');
}

/** The notebooks an organization's key may use: "Roadmap and Pricing", or "all of Acme’s notebooks". */
function keyNotebooks(titles: readonly string[] | undefined, org: string | undefined): string {
  if (!titles) return `all of ${whoseOrg(org)} notebooks`;
  if (titles.length < 2) return titles[0] ?? 'no notebook';
  return `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
}

/** A change to the rules for AIs (since 0.11.0), as Settings → AIs words each part. */
function aiRuleWords(entry: AuditEntry): string {
  switch (entry.rule) {
    case 'mode':
      return `set what AIs may do here to ${aiModeWords(entry.now)}${entry.was ? `, was ${aiModeWords(entry.was)}` : ''}`;
    case 'apps':
      return entry.now === 'every app' ? `let every AI app in, was only ${entry.was ?? '?'}` : `let only these AI apps in: ${entry.now ?? '?'}${entry.was && entry.was !== 'every app' ? `; was ${entry.was}` : ''}`;
    case 'keys':
      return entry.now === 'on' ? 'let people’s access keys in' : 'stopped people’s access keys';
    default:
      return 'changed a rule for AIs';
  }
}

function aiModeWords(value: string | undefined): string {
  return isAiMode(value) ? AI_RULE_WORDS[value].name : (value ?? '?');
}

function notebookRuleWords(value: string | undefined): string {
  return isNotebookAiRule(value) ? NOTEBOOK_RULE_WORDS[value].name : 'as the organization’s';
}

/** Whose commits need review, in a sentence: "nobody’s", "AIs’", "everyone’s". */
function reviewWords(value: string | undefined): string {
  if (isReviewRule(value)) return value === 'ais' ? REVIEW_WORDS.ais.name : REVIEW_WORDS[value].name.toLowerCase();
  return value === undefined || value === 'none' ? REVIEW_WORDS.none.name.toLowerCase() : value;
}

/** A commit that waited for review, by whom and where: "“Set the Team price” by Codex (Ravi Rao) in Roadmap". */
function commitWords(entry: AuditEntry): string {
  return `“${entry.commit?.message ?? ''}” by ${entry.commit?.by ?? 'someone'} in ${entry.name ?? 'a notebook'}`;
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
export function auditText(entry: AuditEntry, me?: string, org?: string): string {
  return `${auditWho(entry.who, me)} ${auditWhat(entry, me, org)}.`;
}
