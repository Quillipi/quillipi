/**
 * Invite people to an organization (since 0.9.1; Design: Teams, chosen from previews on
 * 2026-12-12): GitHub usernames first, each a chip with its face, and a role in one sentence; then,
 * below, the organization's invite link, which anyone can join with as a Member until it ends.
 * Where its Owners and Admins let Members invite (since 0.10.0), a Member invites by username, as
 * Members; the role and the link stay with the Owners and Admins.
 *
 * Quillipi sends no email yet, so after inviting, the dialog shows each person's own link to send,
 * with a line ready to paste. A person's invite works only for their GitHub account, so its link is
 * safe to send anywhere; the organization's link lets in whoever holds it, so Reset is one press.
 */
import { type InviteRole, MAX_INVITES_AT_ONCE, type Org, type OrgInvite, type OrgPeople, ROLE_TEXT, isGitHubLogin } from '@inklog/core';
import { Check, Copy, ExternalLink, Link2, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Said } from '../aloud';
import { api } from '../api';
import { cn } from '../lib/cn';
import { copy } from '../lib/copy';
import { Button } from '../ui/Button';
import { Dialog, DialogActions } from '../ui/Dialog';
import { Face } from '../ui/Marks';

const ROLES: { role: InviteRole; name: string; text: string }[] = [
  { role: 'member', name: 'Member', text: ROLE_TEXT.member },
  { role: 'admin', name: 'Admin', text: ROLE_TEXT.admin },
];

export function Invite({ org, onClose, onChanged }: { org: Org; onClose(): void; onChanged?(): void }) {
  const manager = org.role === 'owner' || org.role === 'admin';
  const [people, setPeople] = useState<OrgPeople>();
  const [names, setNames] = useState<string[]>([]);
  const [typing, setTyping] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [made, setMade] = useState<OrgInvite[]>();
  const input = useRef<HTMLInputElement>(null);

  const load = () =>
    void api.people(org.id).then(setPeople, (failure: Error) => setError(failure.message));
  useEffect(load, [org.id]);

  const waiting = people?.invites?.filter((invite) => invite.kind === 'person') ?? [];
  const link = people?.invites?.find((invite) => invite.kind === 'link');
  const inside = people?.people.filter((person) => person.role !== 'guest').length ?? org.members;
  // Someone already invited gets their invite again, which takes no new place.
  const already = new Set(waiting.map((invite) => invite.for?.login.toLowerCase()));
  const fresh = names.filter((name) => !already.has(name.toLowerCase())).length;
  const left = org.plan.members - inside - waiting.length - fresh;
  const ready = names.length > 0 && names.every(isGitHubLogin) && left >= 0 && !busy;

  /** Takes what was typed or pasted as usernames: split at spaces and commas, @ dropped, each once. */
  const add = (text: string) => {
    const found = text
      .split(/[\s,;]+/)
      .map((part) => part.replace(/^@/, ''))
      .filter(Boolean);
    if (!found.length) return;
    setNames((current) => {
      const next = [...current];
      for (const name of found) if (!next.some((each) => each.toLowerCase() === name.toLowerCase())) next.push(name);
      return next.slice(0, MAX_INVITES_AT_ONCE);
    });
    setTyping('');
    setError(undefined);
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === 'Enter' || event.key === ',' || event.key === ' ' || event.key === 'Tab') && typing.trim()) {
      event.preventDefault();
      add(typing);
    } else if (event.key === 'Backspace' && !typing && names.length) {
      setNames((current) => current.slice(0, -1));
    }
  };

  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text');
    if (!/[\s,;]/.test(text.trim())) return;
    event.preventDefault();
    add(text);
  };

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    const all = [...names, ...typing.split(/[\s,;]+/).map((part) => part.replace(/^@/, '')).filter(Boolean)];
    if (!all.length) return;
    setBusy(true);
    setError(undefined);
    try {
      const { invites } = await api.invite(org.id, [...new Set(all)], role);
      setMade(invites);
      setNames([]);
      setTyping('');
      onChanged?.();
      load();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={`Invite people to ${org.name}`} description={made ? undefined : 'They sign in with GitHub at this address, and their AIs use the same connector.'} onClose={onClose} className="w-[min(560px,calc(100vw-32px))]">
      {made ? (
        <Sent org={org} invites={made} app={people?.githubApp} onMore={() => setMade(undefined)} onClose={onClose} />
      ) : (
        <>
          <form onSubmit={(event) => void send(event)} className="flex flex-col gap-4">
            <PrivateApp app={people?.githubApp} />
            <div>
              <label htmlFor="invite-usernames" className="mb-1.5 block text-[13px] font-medium">
                GitHub usernames
              </label>
              {/* The chips and the box they are typed in look like one field. */}
              <div
                className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-field bg-background px-2 py-1.5 transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/15"
                onClick={() => input.current?.focus()}
              >
                {names.map((name) => (
                  <span
                    key={name.toLowerCase()}
                    className={cn('flex h-8 items-center gap-1.5 rounded-full bg-secondary py-0.5 pr-1 pl-0.5 text-[13px] font-medium', !isGitHubLogin(name) && 'bg-removed/10 text-removed')}
                    title={isGitHubLogin(name) ? undefined : 'This isn’t a GitHub username: those have only letters, digits and single hyphens.'}
                  >
                    {isGitHubLogin(name) ? <Face name={name} login={name} size={26} className="ring-0" /> : <span className="size-1" aria-hidden="true" />}@{name}
                    <button
                      type="button"
                      aria-label={`Take out @${name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setNames((current) => current.filter((each) => each !== name));
                      }}
                      className="grid size-6 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-black/[0.06] hover:text-foreground touch:size-8 touch:tap"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                <input
                  ref={input}
                  id="invite-usernames"
                  autoFocus
                  value={typing}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={names.length ? '' : 'Such as priya, then Enter'}
                  onChange={(event) => setTyping(event.target.value)}
                  onKeyDown={keyDown}
                  onPaste={paste}
                  onBlur={() => typing.trim() && add(typing)}
                  className="h-8 min-w-32 flex-1 bg-transparent px-1 text-[14px] outline-none placeholder:text-faint touch:text-[16px]"
                />
              </div>
            </div>
            {!manager ? (
              <p className="text-[13px] leading-relaxed text-muted-foreground">They join as Members, who work in the notebooks open to everyone in {org.name} and in those shared with them. An Owner or Admin can make them an Admin later.</p>
            ) : (
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">Role</legend>
              <div className="flex flex-col gap-1.5">
                {ROLES.map((option) => (
                  <label
                    key={option.role}
                    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-input px-3 py-2.5 transition-colors has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input type="radio" name="invite-role" value={option.role} checked={role === option.role} onChange={() => setRole(option.role)} className="mt-0.5 size-4 accent-[var(--accent)]" />
                    <span className="text-[13.5px] leading-snug">
                      <span className="font-semibold">{option.name}</span> <span className="text-muted-foreground">{option.text}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            )}
            {error && (
              <p className="text-[13px] text-removed" role="alert">
                {error}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className={cn('text-[12.5px] text-muted-foreground', left < 0 && 'text-removed')} role="status">
                {people ? (left < 0 ? `Early access covers ${org.plan.members} people: take out ${-left}.` : `${left} of ${org.plan.members} places left after ${names.length === 1 ? 'this one' : 'these'}`) : ' '}
              </span>
              <Button type="submit" variant="primary" disabled={!ready && !(typing.trim() && !names.length)}>
                {busy ? 'Inviting…' : `Invite${names.length > 1 ? ` ${names.length}` : ''}`}
              </Button>
            </div>
          </form>
          {manager && (
            <div className="mt-6 border-t border-border pt-5">
              <InviteLink org={org} link={link} onChanged={load} />
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

/**
 * For the Quillipi's owner while its GitHub App is private (since 0.9.2): GitHub lets only the
 * members of the organization that owns a private App sign in to it, so the people invited get
 * GitHub's 404 until the owner makes it public in the App's Advanced settings.
 */
export function PrivateApp({ app }: { app?: OrgPeople['githubApp'] }) {
  if (!app) return null;
  return (
    <div role="note" className="flex gap-2.5 rounded-xl border border-removed/25 bg-removed/[0.06] p-3 text-[13px] leading-relaxed">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-removed" aria-hidden="true" />
      <p>
        People you invite sign in through your GitHub App, which is private, so GitHub will show them a 404. Make it public:{' '}
        <a href={app.settings} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
          App settings → Advanced → Make public <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      </p>
    </div>
  );
}

/** After inviting: each person's link to send, since Quillipi sends no email yet. */
function Sent({ org, invites, app, onMore, onClose }: { org: Org; invites: OrgInvite[]; app?: OrgPeople['githubApp']; onMore(): void; onClose(): void }) {
  const lines = invites.map((invite) => `@${invite.for?.login ?? ''}: Join ${org.name} on Quillipi: ${invite.link}`).join('\n');
  return (
    <div className="flex flex-col gap-4">
      <Said as="p" className="flex items-center gap-2 text-[14px] font-medium text-added">
        <Check className="size-4" strokeWidth={2.6} aria-hidden="true" /> {invites.length === 1 ? 'Invited 1 person' : `Invited ${invites.length} people`}
      </Said>
      <p className="text-[13.5px] leading-relaxed text-muted-foreground">Quillipi sends no email yet, so send each of them their link. It works only for their GitHub account, for 7 days.</p>
      <PrivateApp app={app} />
      <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
        {invites.map((invite) => (
          <li key={invite.id} className="flex items-center gap-3 px-3 py-2.5">
            <Face name={invite.for?.name ?? invite.for?.login ?? '?'} login={invite.for?.login} size={30} className="ring-0" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{invite.for?.name ?? `@${invite.for?.login}`}</span>
              <span className="block truncate text-[12px] text-muted-foreground">
                {invite.for?.name ? `@${invite.for.login} · ` : ''}
                {invite.role === 'admin' ? 'Admin' : 'Member'}
              </span>
            </span>
            <CopyButton text={invite.link} label="Copy link" name={invite.for?.login ? `Copy @${invite.for.login}’s invite link` : undefined} />
          </li>
        ))}
      </ul>
      <DialogActions className="mt-2">
        {invites.length > 1 && <CopyButton text={lines} label="Copy all" />}
        <Button onClick={onMore}>Invite more</Button>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </div>
  );
}

/**
 * The organization's invite link: anyone with it joins as a Member until it ends. Make one, copy
 * it, or Reset it, which stops every copy of the old link at once.
 */
export function InviteLink({ org, link, onChanged, titled = true }: { org: Org; link?: OrgInvite; onChanged(): void; titled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [resetting, setResetting] = useState(false);
  /** The button that asks to reset it, which gets the keyboard back when the answer is no. */
  const asks = useRef<HTMLButtonElement>(null);
  const live = link && link.ends > Date.now() ? link : undefined;
  const make = async (reset: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      await api.inviteLink(org.id, reset);
      setResetting(false);
      onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      {titled && (
        <h3 className="mb-1 flex items-center gap-1.5 text-[13.5px] font-semibold">
          <Link2 className="size-4 text-muted-foreground" aria-hidden="true" /> Or share a link
        </h3>
      )}
      {live ? (
        <>
          <p className="text-[13px] text-muted-foreground">
            Anyone with it joins as a Member, until {dayOf(live.ends)}
            {live.joined ? ` · ${live.joined === 1 ? '1 person' : `${live.joined} people`} joined with it` : ''}.
          </p>
          <div className="mt-2.5 flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
            <input readOnly value={live.link} aria-label="Invite link" onFocus={(event) => event.target.select()} className="h-9 min-w-0 flex-1 rounded-xl border border-input bg-surface px-3 font-mono text-[12.5px] text-muted-foreground outline-none max-sm:flex-none touch:h-11" />
            <span className="flex gap-2">
              <CopyButton text={live.link} label="Copy" />
              <Button ref={asks} onClick={() => setResetting(true)} disabled={busy}>
                <RefreshCw className="size-3.5" aria-hidden="true" /> Reset
              </Button>
            </span>
          </div>
          {resetting && (
            <div className="mt-3 rounded-xl border border-removed/25 bg-removed/[0.04] p-3" role="alertdialog" aria-label="Reset the invite link?">
              <p className="text-[13px]">The old link stops at once, wherever it was sent. Anyone who joined with it stays.</p>
              <div className="mt-2.5 flex justify-end gap-2">
                <Button
                  size="sm"
                  autoFocus
                  onClick={() => {
                    setResetting(false);
                    asks.current?.focus();
                  }}
                >
                  Keep it
                </Button>
                <Button size="sm" variant="danger" onClick={() => void make(true)} disabled={busy}>
                  {busy ? 'Resetting…' : 'Reset link'}
                </Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch">
          <p className="text-[13px] text-muted-foreground">{link ? `The last link ended on ${dayOf(link.ends)}. ` : ''}A link anyone can join with, as a Member, for 7 days.</p>
          <Button onClick={() => void make(Boolean(link))} disabled={busy}>
            <Link2 className="size-3.5" aria-hidden="true" /> {busy ? 'Making…' : 'Make a link'}
          </Button>
        </div>
      )}
      {error && (
        <p className="mt-2 text-[13px] text-removed" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A button that copies text, then says Copied for a moment. */
export function CopyButton({ text, label, name, size = 'md' }: { text: string; label: string; name?: string; size?: 'md' | 'sm' }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      size={size}
      // A name of its own where several copy buttons share a dialog (since 0.10.2), as each Guest's invite does.
      aria-label={name}
      onClick={() =>
        void copy(text).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    >
      {copied ? <Check className="size-3.5 text-added" strokeWidth={2.6} aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      {copied ? 'Copied' : label}
    </Button>
  );
}

/** A day as invites say it, such as 19 Dec. */
export function dayOf(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
