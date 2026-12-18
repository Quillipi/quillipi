/**
 * What AIs may do in a space and in a notebook (since 0.11.0, step T4a of Design: Teams, TD9): an
 * organization's rules for AIs, which its Owners and Admins choose, and a notebook's own rule for AIs,
 * which the people with Full access to it choose. Like a house rule on a company's cabinet ("helpers
 * write, but every page they sign waits for a person") and a stricter sign on one register ("helpers
 * only read this one").
 *
 *   an AI's mode in a notebook = the lowest of ( its own mode,
 *                                                its person's level there (Can view: read only),
 *                                                its organization's rule for AIs,
 *                                                the notebook's own rule for AIs )
 *   and in an organization nothing at all for an app, or a person's access key, that it doesn't let in
 *
 * An organization's own key (since 0.11.2), for a bot that works for it, has no person: it reaches
 * the organization's notebooks as Can edit would, so only its own mode and the rules cap it.
 *
 * One pure function, aiAccess, works it out with what limited it, so the door, the rooms and the app
 * say the same thing. A rule can only lower what an AI may do, never raise it: an AI never does more
 * than its person (Guarantee 3), and never more than its own mode.
 */
import type { Level } from './access.js';
import { type AiMode, isAiMode } from './protocol.js';

/** An organization's rules for AIs (TD9), which everyone in it sees and its Owners and Admins change. */
export interface AiRules {
  /**
   * The most an AI may do in the organization's notebooks: `edit` lets each do what its own mode
   * says (Read and write), `review` holds every AI commit for review (Commits wait for review), and
   * `read` lets AIs only read (Read only).
   */
  mode: AiMode;
  /**
   * The AI apps that may work in its notebooks, by the name each signs in with, which nobody can
   * rename; missing for every app. An app without a published identity names itself, so this is a
   * team's rule, not a lock.
   */
  apps?: string[];
  /** Whether people's access keys, for scripts and agents that can't sign in, may work in its notebooks. */
  keys: boolean;
}

/** As every organization was before 0.11.0: every AI does what its own mode and its person's level say, every app and key comes in. */
export const DEFAULT_AI_RULES: AiRules = { mode: 'edit', keys: true };

/** The most apps an organization's list holds. */
export const MAX_AI_APPS = 30;

/** Rules as kept, with any part missing or unknown taken from the defaults, so an older or partial record still reads. */
export function aiRulesOf(value: unknown): AiRules {
  const kept = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof AiRules, unknown>>;
  const apps = Array.isArray(kept.apps) ? appList(kept.apps) : undefined;
  return {
    mode: isAiMode(kept.mode) ? kept.mode : DEFAULT_AI_RULES.mode,
    ...(apps ? { apps } : {}),
    keys: typeof kept.keys === 'boolean' ? kept.keys : DEFAULT_AI_RULES.keys,
  };
}

/** An app list as kept: names, each once, tidied, at most MAX_AI_APPS. */
export function appList(names: readonly unknown[]): string[] {
  const seen = new Set<string>();
  for (const name of names) {
    if (typeof name !== 'string') continue;
    const tidy = name.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (tidy && tidy.length <= 60) seen.add(tidy);
    if (seen.size >= MAX_AI_APPS) break;
  }
  return [...seen];
}

/**
 * A notebook's own rule for AIs (since 0.11.0): it holds every AI commit there for review, or lets AIs
 * only read it, as for a sensitive notebook. Without one, AIs there follow its organization's rule, or
 * in a person's own notebook their own modes.
 */
export type NotebookAiRule = 'review' | 'read';

export function isNotebookAiRule(value: unknown): value is NotebookAiRule {
  return value === 'review' || value === 'read';
}

const MODE_ORDER: readonly AiMode[] = ['read', 'review', 'edit'];

/** The lower of two modes: Read only, then Commits wait, then Read and write. */
export function lowerMode(a: AiMode, b: AiMode): AiMode {
  return MODE_ORDER.indexOf(a) <= MODE_ORDER.indexOf(b) ? a : b;
}

/** What made an AI's mode in a notebook lower than its own: its person's level there, its organization's rule, or the notebook's own rule. */
export type AiLimit = 'person' | 'org' | 'notebook';

/** Where an AI stands toward one notebook, as the library knows it. */
export interface AiPlace {
  /** Its person's level there; undefined when they can't see it. */
  level: Level | undefined;
  /** The AI's own mode, which its person chose. */
  mode: AiMode;
  /** The rules of the notebook's organization, when it is in one. */
  rules?: AiRules;
  /** The notebook's own rule for AIs, if it has one. */
  notebook?: NotebookAiRule;
  /** The app's own name, as it signed in, for the organization's list of apps. */
  app: string;
  /** It is an access key, which the organization's keys rule decides on, not its list of apps. */
  key?: boolean;
  /**
   * It is the organization's own key (since 0.11.2), for a bot that works for it: its Owners and
   * Admins made it themselves, so the rule for people's keys doesn't cover it.
   */
  own?: boolean;
}

/**
 * What an AI may do in a notebook: its mode there, with what made it lower than its own (`limits`,
 * empty when nothing did), or that the organization doesn't let it in (`out`: its app, or access
 * keys). Undefined when its person can't see the notebook at all.
 */
export type AiAccess = { mode: AiMode; limits: AiLimit[] } | { out: 'app' | 'key' };

export function aiAccess({ level, mode, rules, notebook, app, key = false, own = false }: AiPlace): AiAccess | undefined {
  if (level === undefined) return undefined;
  if (rules && key && !own && !rules.keys) return { out: 'key' };
  if (rules && !key && rules.apps && !rules.apps.includes(app)) return { out: 'app' };
  const caps: [AiLimit, AiMode][] = [];
  if (level === 'view') caps.push(['person', 'read']);
  if (rules && rules.mode !== 'edit') caps.push(['org', rules.mode]);
  if (notebook) caps.push(['notebook', notebook]);
  const lowest = caps.reduce<AiMode>((now, [, cap]) => lowerMode(now, cap), mode);
  // Its own mode is the reason when it is as low; else every cap as low as what it may do now.
  const limits = lowest === mode ? [] : caps.filter(([, cap]) => cap === lowest).map(([limit]) => limit);
  return { mode: lowest, limits };
}

/** Who the sentences about limits name: the AI's person, the notebook's address, and its organization's name when it is in one. */
export interface LimitNames {
  person: string;
  address: string;
  org?: string;
}

/**
 * The rule that limits an AI, by name, when it is a rule and not its person's level: "Acme’s rule for
 * AIs", "acme/roadmap’s own rule for AIs", or both, "Acme’s rule for AIs and acme/roadmap’s own".
 * Empty when no rule does.
 */
export function ruleName(limits: readonly AiLimit[], { address, org }: Omit<LimitNames, 'person'>): string {
  const byOrg = limits.includes('org') && org !== undefined;
  const byNotebook = limits.includes('notebook');
  if (byOrg && byNotebook) return `${org}’s rule for AIs and ${address}’s own`;
  if (byOrg) return `${org}’s rule for AIs`;
  if (byNotebook) return `${address}’s own rule for AIs`;
  return '';
}

/**
 * Why an AI may do less here than its own mode, for map's `you:` line, after what it may do: "since
 * Priya Shah can only view acme/roadmap", "(Acme’s rule for AIs)", "(acme/roadmap’s own rule for
 * AIs)", or "(Acme’s rule for AIs and acme/roadmap’s own)". Empty when nothing limits it.
 */
export function limitLine(limits: readonly AiLimit[], names: LimitNames): string {
  if (limits.includes('person')) return `since ${names.person} can only view ${names.address}`;
  const rule = ruleName(limits, names);
  return rule ? `(${rule})` : '';
}

/**
 * The refusal of a tool that writes, for an AI that may only read here because of `limits`, naming
 * who can change that: "Acme’s rule for AIs lets them only read its notebooks, so you can’t use
 * patch. Acme’s Owners and Admins change that, in its Settings → AIs." `subject` is "you" in a reply
 * to the AI, or its name.
 */
export function limitRefusal(limits: readonly AiLimit[], names: LimitNames, tool: string, subject: string): string {
  const { person, address, org } = names;
  if (limits.includes('person')) {
    return `${person} can only view ${address}, so ${subject} may only read it, and can’t use ${tool}. Someone with Full access to it can change that, in its Share.`;
  }
  const byOrg = limits.includes('org') && org !== undefined;
  const byNotebook = limits.includes('notebook');
  if (byOrg && byNotebook) {
    return `${org}’s rule for AIs and ${address}’s own let AIs only read it, so ${subject} can’t use ${tool}. ${org}’s Owners and Admins, and the people with Full access to ${address}, change those, in their Settings → AIs.`;
  }
  if (byOrg) return `${org}’s rule for AIs lets them only read its notebooks, so ${subject} can’t use ${tool}. ${org}’s Owners and Admins change that, in its Settings → AIs.`;
  return `${address}’s own rule for AIs lets them only read it, so ${subject} can’t use ${tool}. People with Full access to it change that, in its Settings → AIs.`;
}

/**
 * Why an organization doesn't let an AI in at all, as the door answers when it names one of its
 * notebooks: its app isn't on the organization's list, or access keys may not come in.
 */
export function outText(out: 'app' | 'key', { org, app }: { org: string; app: string }): string {
  return out === 'key'
    ? `${org} doesn’t let access keys work in its notebooks, so ${app} can’t use them. Its Owners and Admins change that, in its Settings → AIs.`
    : `${org} doesn’t let ${app} work in its notebooks. Its Owners and Admins choose which AI apps may, in its Settings → AIs.`;
}

/** Each organization rule's mode as the AIs tab names it, and what it does, in one sentence. */
export const AI_RULE_WORDS: Record<AiMode, { name: string; text: string }> = {
  edit: { name: 'Read and write', text: 'AIs edit and commit, as far as their own mode and their person’s access go.' },
  review: { name: 'Commits wait for review', text: 'Every AI commit waits in History for its person, or someone who can review, to approve it.' },
  read: { name: 'Read only', text: 'AIs only read.' },
};

/** A notebook's own rule as its AIs tab names it: none means as its organization's (or as each AI's own, in a person's own notebook). */
export const NOTEBOOK_RULE_WORDS: Record<NotebookAiRule, { name: string; text: string }> = {
  review: { name: 'Commits wait for review', text: 'Every AI commit here waits in History for its person, or someone who can review, to approve it.' },
  read: { name: 'Read only', text: 'AIs only read this notebook, as for a sensitive one.' },
};
