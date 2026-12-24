/**
 * A notebook's Settings (since 0.10.0, at /n/<name>/settings or /o/<org>/n/<name>/settings; step T3a
 * of Design: Teams, chosen from previews on 2026-12-14), for people with Full access to it:
 *
 * - General: its title, line and colour, which the notebook itself keeps, so saving them is a commit
 *   of its own; then Move to…, Archive, and (since 0.10.3) Delete, which opens its Delete dialog
 *   (dialogs/DeleteNotebook.tsx).
 * - Access: who can see it and at what level, as its Share shows them (dialogs/Share.tsx).
 * - Review (since 0.13.0, at #review; step T6a of Design: Teams): whose commits need review: nobody's,
 *   AIs', or everyone's who can't review. Only in an organization's notebook: in your own there is
 *   nobody else to review, and its AIs tab has their commits wait for you.
 * - AIs (since 0.11.0, at #ais; step T4a of Design: Teams): its own rule for AIs, which only lowers
 *   what its organization's rule allows, or in your own notebook each AI's own mode: every AI commit
 *   here waits for review, or AIs only read it, as for a sensitive notebook.
 * - AI instructions: its own, which every AI gets before it reads or writes here.
 * - Backup: how its backup to GitHub stands, and for the owner of this Quillipi, its repo there;
 *   since 0.10.3, Try again for one that stopped or keeps failing, as the Delete dialog points to.
 *
 * Each tab opens by its hash, such as #access from Share's Notebook settings. Anyone else who comes
 * here is told who changes these. It sits inside the notebook, under its tab bar.
 */
import {
  AI_RULE_WORDS,
  MAX_ABOUT,
  MAX_NOTEBOOK_TITLE,
  NOTEBOOK_COLOURS,
  NOTEBOOK_RULE_WORDS,
  type NotebookAccess,
  type NotebookAiRule,
  type NotebookCard,
  REVIEW_WORDS,
  type RepoInfo,
  type ReviewRule,
  aboutLine,
  notebookTitle,
  rank,
} from '@inklog/core';
import { Archive, Check, ExternalLink, Eye, FolderInput, GitCommitHorizontal, Hourglass, PencilLine, RefreshCw, ShieldCheck, Sparkles, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Notice } from '../App';
import { api } from '../api';
import { settingsDeleteText } from '../deleting';
import { InstructionsEditor } from '../dialogs/Instructions';
import { AccessPanel } from '../dialogs/Share';
import { follow } from '../frame/Rail';
import { listed } from '../makers';
import { href } from '../router';
import { cardAt, placesToMove } from '../spaces';
import { useApp, useLevel, useShelf } from '../store';
import { Button, ButtonLink } from '../ui/Button';
import { Field, inputStyles } from '../ui/Dialog';
import { BackupLine } from '../ui/Marks';
import { NotebookTile } from '../ui/NotebookTile';
import { SettingsCard, SettingsTabs, useChosen, useSettingsTab } from '../ui/Settings';

type Tab = 'general' | 'access' | 'review' | 'ais' | 'instructions' | 'backup';
const TABS: { tab: Tab; label: string }[] = [
  { tab: 'general', label: 'General' },
  { tab: 'access', label: 'Access' },
  { tab: 'review', label: 'Review' },
  { tab: 'ais', label: 'AIs' },
  { tab: 'instructions', label: 'AI instructions' },
  { tab: 'backup', label: 'Backup' },
];

export function NotebookSettings() {
  const info = useApp((state) => state.info)!;
  const notebook = useApp((state) => state.notebook)!;
  const card = useShelf((state) => cardAt(state.cards, notebook));
  const coming = useShelf((state) => state.host === 'cloud' && !state.loaded);
  const level = useLevel();
  // Review is for an organization's notebook: in your own there is nobody else to review anything.
  const shared = card?.space?.kind === 'org';
  const tabs = useMemo(() => TABS.filter((option) => shared || option.tab !== 'review'), [shared]);
  const [tab, choose] = useSettingsTab(tabs);
  const back = href({ page: 'notebook', id: notebook, folder: '' });

  if (level !== 'full') {
    return (
      <Notice title="Only people with Full access change these">
        <p>{info.name}’s settings are for the people with Full access to it. Its Share says who they are.</p>
        <p>
          <a href={back} onClick={follow}>
            Back to {info.name}
          </a>
        </p>
      </Notice>
    );
  }
  if (!card) {
    // Opened by its address, the page can be here before the library's cards are; then it only has to wait (since 0.13.0).
    if (coming) return <Notice>Opening…</Notice>;
    // A laptop's notebook has no settings page: its title and colour are on its overview.
    return (
      <Notice title="Nothing is here">
        <p>
          <a href={back} onClick={follow}>
            Back to {info.name}
          </a>
        </p>
      </Notice>
    );
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-5 py-2 text-[14px] max-md:px-3">
        <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 font-medium">
          <a href={back} onClick={follow} className="truncate rounded-md px-1 py-0.5 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {info.name}
          </a>
          <span className="text-muted-foreground" aria-hidden="true">
            /
          </span>
          <span aria-current="page">Settings</span>
        </nav>
      </div>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-6 py-7 max-md:px-4 max-md:py-5">
          <SettingsTabs tabs={tabs} shown={tab} onChoose={choose} />
          <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-${tab}`}>
            {tab === 'general' ? (
              <General info={info} card={card} />
            ) : tab === 'access' ? (
              <SettingsCard title="Access" text="Who can see this notebook, and what each of them may do there.">
                <AccessPanel card={card} />
              </SettingsCard>
            ) : tab === 'review' ? (
              <Review info={info} card={card} />
            ) : tab === 'ais' ? (
              <Ais info={info} card={card} />
            ) : tab === 'instructions' ? (
              <SettingsCard title="AI instructions" text="What this notebook is and how to work in it. Every AI gets them before it reads or writes here.">
                <InstructionsEditor scope="notebook" />
              </SettingsCard>
            ) : (
              <Backup info={info} card={card} />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * Review (since 0.13.0): whose commits wait for someone who can review them before they go into the
 * history. A change applies from the very next commit; what waits already still waits for its answer.
 */
function Review({ info, card }: { info: RepoInfo; card: NotebookCard }) {
  const orgs = useShelf((state) => state.orgs);
  const org = orgs.find((each) => each.id === card.space?.id);
  const [access, setAccess] = useState<NotebookAccess>();
  const { shown, error, choose: chosen } = useChosen<ReviewRule | null>(card.review ?? null);
  const choose = (rule: ReviewRule | null) => chosen(rule, async () => useShelf.getState().putCard(await api.setNotebookReview(card.id, rule)));
  useEffect(() => {
    let current = true;
    api.access(card.id).then(
      (loaded) => current && setAccess(loaded),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [card.id]);
  const reviewers = (access?.people ?? []).filter((person) => rank(person.level) >= rank('review')).map((person) => person.name);
  const names = reviewers.length > 4 ? [...reviewers.slice(0, 3), `${reviewers.length - 3} others`] : reviewers;
  const choices: { rule: ReviewRule | null; name: string; text: string; Icon: typeof Eye }[] = [
    { rule: null, ...REVIEW_WORDS.none, Icon: GitCommitHorizontal },
    { rule: 'ais', ...REVIEW_WORDS.ais, Icon: Sparkles },
    { rule: 'everyone', ...REVIEW_WORDS.everyone, Icon: Users },
  ];

  return (
    <SettingsCard title="Whose commits need review" text="A commit that needs review waits, exactly as it was asked for, until someone who can review reads it and approves it or sends it back with a note. People who can review never wait; their AIs still do.">
      <fieldset className="flex flex-col gap-1.5">
        <legend className="sr-only">Whose commits need review in {info.name}</legend>
        {choices.map(({ rule, name, text, Icon }) => (
          <label key={rule ?? 'none'} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <input type="radio" name="notebook-review" value={rule ?? 'none'} checked={shown === rule} onChange={() => choose(rule)} className="mt-0.5 size-4 accent-[var(--accent)]" />
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="text-[13.5px] leading-snug">
              <span className="font-semibold">{name}</span> <span className="text-muted-foreground">{text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {names.length > 0 && (
        <p className="mt-3 text-[13px] leading-snug text-muted-foreground">
          {listed(names)} can review here.{' '}
          <a href={href({ page: 'notebook-settings', id: card.address ?? card.id, tab: 'access' })} className="font-medium text-brand hover:underline">
            Change who can, in Access
          </a>
          .
        </p>
      )}
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <p className="mt-4 flex items-center gap-1.5 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0 text-added" aria-hidden="true" />
        People with Full access to {info.name} change this, and {org ? `${org.name}’s` : 'the organization’s'} audit log keeps each change and each answer. No AI tool can.
      </p>
    </SettingsCard>
  );
}

/**
 * AIs (since 0.11.0): its own rule for AIs. Without one, AIs here follow its organization's rule, or
 * in your own notebook their own modes; a rule only lowers that, never raises it. A change applies
 * from each AI's next call.
 */
function Ais({ info, card }: { info: RepoInfo; card: NotebookCard }) {
  const orgs = useShelf((state) => state.orgs);
  const org = card.space?.kind === 'org' ? orgs.find((each) => each.id === card.space!.id) : undefined;
  // The rule as last chosen, shown at once and saved in turn.
  const { shown, error, choose: chosen } = useChosen<NotebookAiRule | null>(card.ai ?? null);
  const choose = (rule: NotebookAiRule | null) => chosen(rule, async () => useShelf.getState().putCard(await api.setNotebookAi(card.id, rule)));
  const choices: { rule: NotebookAiRule | null; name: string; text: string; Icon: typeof Eye }[] = [
    org
      ? { rule: null, name: `As ${org.name}’s`, text: `${org.name}’s rule for AIs: ${AI_RULE_WORDS[org.ai.mode].name}.`, Icon: org.ai.mode === 'read' ? Eye : org.ai.mode === 'review' ? Hourglass : PencilLine }
      : { rule: null, name: 'As each AI’s own', text: 'Each AI does what its own mode says, which you choose on Agents.', Icon: PencilLine },
    { rule: 'review', ...NOTEBOOK_RULE_WORDS.review, Icon: Hourglass },
    { rule: 'read', ...NOTEBOOK_RULE_WORDS.read, Icon: Eye },
  ];
  // Where the organization's rule is already as low, this one changes nothing until that one does.
  const already = org && shown && org.ai.mode !== 'edit' && (org.ai.mode === 'read' || shown === 'review') ? `${org.name}’s rule for AIs is already ${AI_RULE_WORDS[org.ai.mode].name}, so this one only counts if its Owners and Admins change that.` : undefined;

  return (
    <SettingsCard
      title="What AIs may do here"
      text={`${org ? `As ${org.name}’s rule for AIs says, or less for this notebook.` : 'As each AI’s own mode says, or less for this notebook, such as a sensitive one.'} A notebook’s rule only lowers that, never raises it; each AI still does no more than its person may here.`}
    >
      <fieldset className="flex flex-col gap-1.5">
        <legend className="sr-only">What AIs may do in {info.name}</legend>
        {choices.map(({ rule, name, text, Icon }) => (
          <label key={rule ?? 'none'} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <input type="radio" name="notebook-ai" value={rule ?? 'none'} checked={shown === rule} onChange={() => choose(rule)} className="mt-0.5 size-4 accent-[var(--accent)]" />
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="text-[13.5px] leading-snug">
              <span className="font-semibold">{name}</span> <span className="text-muted-foreground">{text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {already && <p className="mt-3 text-[12.5px] leading-snug text-muted-foreground">{already}</p>}
      {card.review && shown !== 'read' && (
        <p className="mt-3 text-[12.5px] leading-snug text-muted-foreground">Under Review, AIs’ commits here already wait for someone who can review them, whatever this says.</p>
      )}
      {error && (
        <p className="mt-3 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
      <p className="mt-4 flex items-center gap-1.5 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0 text-added" aria-hidden="true" />
        {org ? `People with Full access to ${info.name} change this, and ${org.name}’s audit log keeps each change.` : 'Only you change this.'} No AI tool can.
      </p>
    </SettingsCard>
  );
}

/** Its title, line and colour, saved together as one commit; then where it is and whether it is archived. */
function General({ info, card }: { info: RepoInfo; card: NotebookCard }) {
  const orgs = useShelf((state) => state.orgs);
  const kept = { name: info.name, about: info.about ?? '', colour: info.colour ?? card.colour };
  const [name, setName] = useState(kept.name);
  const [about, setAbout] = useState(kept.about);
  const [colour, setColour] = useState(kept.colour);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [archiving, setArchiving] = useState(false);
  const changes = {
    ...(notebookTitle(name) !== kept.name ? { name: notebookTitle(name) } : {}),
    ...(aboutLine(about) !== kept.about ? { about: aboutLine(about) } : {}),
    ...(colour !== kept.colour ? { colour } : {}),
  };
  const changed = Object.keys(changes).length > 0;
  const me = useShelf((state) => state.me);
  const elsewhere = placesToMove(card, orgs, me).length > 0;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.setDetails(changes);
      setSaved(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const archive = async () => {
    setArchiving(true);
    setError(undefined);
    try {
      useShelf.getState().putCard(await api.archive(card.id, !card.archived));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsCard title="General" text="The notebook keeps these itself, so everyone sees the same, and saving them is a commit of its own.">
        <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
          <Field label="Title">
            <input
              required
              value={name}
              maxLength={MAX_NOTEBOOK_TITLE}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              className={inputStyles}
            />
          </Field>
          <Field label="What it is for" hint="Optional">
            <input
              value={about}
              maxLength={MAX_ABOUT}
              placeholder="One line"
              onChange={(event) => {
                setAbout(event.target.value);
                setSaved(false);
              }}
              className={inputStyles}
            />
          </Field>
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium">Colour</legend>
            <div className="flex flex-wrap items-center gap-2">
              {NOTEBOOK_COLOURS.map((option) => (
                <label key={option} title={option} className="relative grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 transition-transform hover:scale-110 has-checked:ring-2 has-checked:ring-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring touch:size-10" style={{ background: option }}>
                  <input
                    type="radio"
                    name="notebook-colour"
                    value={option}
                    checked={colour === option}
                    onChange={() => {
                      setColour(option);
                      setSaved(false);
                    }}
                    aria-label={`Colour ${option}`}
                    className="peer sr-only"
                  />
                  <Check className="size-4 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
                </label>
              ))}
              <NotebookTile colour={colour} size={32} className="ml-2" />
            </div>
          </fieldset>
          {error && (
            <p className="text-[13px] text-removed" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-3">
            {saved && !changed && (
              <span className="flex items-center gap-1 text-[13px] font-medium text-added" role="status">
                <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" /> Saved and committed
              </span>
            )}
            <Button type="submit" variant="primary" disabled={!changed || !notebookTitle(name) || busy}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </SettingsCard>
      {elsewhere && (
        <SettingsCard
          title="Move it"
          text="To another of your spaces. Its history, its AI instructions and its GitHub repo come with it; who can see it starts again from the new space’s rules."
          action={
            <Button onClick={() => useShelf.getState().setMoving(card)}>
              <FolderInput className="size-4" aria-hidden="true" /> Move to…
            </Button>
          }
        />
      )}
      <SettingsCard
        title={card.archived ? 'Archived' : 'Archive it'}
        text={card.archived ? 'It is hidden from Home and from AIs’ list of notebooks. Bring it back to show it again.' : 'Hide it from Home and from AIs’ list of notebooks. Nothing in it changes, and you can bring it back.'}
        action={
          <Button onClick={() => void archive()} disabled={archiving}>
            <Archive className="size-4" aria-hidden="true" /> {card.archived ? 'Unarchive' : 'Archive'}
          </Button>
        }
      />
      <SettingsCard
        title="Delete this notebook"
        text={settingsDeleteText(info.backup, card.space?.kind === 'org' ? orgs.find((org) => org.id === card.space?.id)?.name : undefined)}
        danger
      >
        <Button variant="outline" className="border-removed/40 text-removed hover:bg-removed/5" onClick={() => useShelf.getState().setDeleting(card)}>
          <Trash2 className="size-4" aria-hidden="true" /> Delete {info.name}…
        </Button>
      </SettingsCard>
    </div>
  );
}

/**
 * How its backup to GitHub stands; its repo there for the owner of this Quillipi, whose organization
 * holds the repos; and since 0.10.3, for a backup that stopped or keeps failing, Try again, which
 * carries on at once, as the Delete dialog points to before a notebook not backed up is deleted.
 */
function Backup({ info, card }: { info: RepoInfo; card: NotebookCard }) {
  const me = useShelf((state) => state.me);
  const repo = me?.owner && me.github ? `https://github.com/${me.github}/${card.id}` : undefined;
  const [trying, setTrying] = useState(false);
  const [said, setSaid] = useState<string>();
  const stuck = info.backup?.state === 'stopped' || info.backup?.state === 'retrying';
  const retry = async () => {
    setTrying(true);
    try {
      setSaid((await api.retryBackup(card.id)).text);
    } catch (failure) {
      setSaid((failure as Error).message);
    } finally {
      setTrying(false);
    }
  };
  return (
    <SettingsCard
      title="Backup"
      text={`Every commit is copied to its own private GitHub repo, with its whole history, so nothing depends on Quillipi alone. The repos are in ${me?.owner ? 'your' : `${me?.ownerName ?? 'the owner'}’s`} organization for notebooks on GitHub.`}
      action={
        repo && (
          <ButtonLink href={repo} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" aria-hidden="true" /> View on GitHub
          </ButtonLink>
        )
      }
    >
      {info.backup ? <BackupLine backup={info.backup} className="text-[13.5px]" /> : <p className="text-[13.5px] text-muted-foreground">This notebook isn’t backed up to GitHub.</p>}
      {stuck && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button onClick={() => void retry()} disabled={trying}>
            <RefreshCw className="size-4" aria-hidden="true" /> {trying ? 'Trying…' : 'Try again'}
          </Button>
          {said && (
            <p className="min-w-0 flex-1 text-[12.5px] text-muted-foreground" role="status">
              {said}
            </p>
          )}
        </div>
      )}
    </SettingsCard>
  );
}
