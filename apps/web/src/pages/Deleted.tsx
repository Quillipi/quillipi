/**
 * Recently deleted (since 0.10.3, at /deleted and /o/<org>/deleted; step T3c of Design: Teams, chosen
 * from previews on 2026-12-16): a space's deleted notebooks, each with who deleted it and when, the
 * days left, how its backup to GitHub stands, and Restore; your own space's also lists the
 * organizations you deleted as their Owner, whose space went with them. Only what you may restore is
 * here: your own notebooks, an organization's for its people with Full access, an organization for
 * its Owners. The row under Archived in the side panel leads here.
 */
import { type DeletedItem, type Restored, leftText } from '@inklog/core';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Notice, Problem } from '../App';
import { api } from '../api';
import { backupNote, deletedIn, deletedIntro, rowWarning } from '../deleting';
import { follow } from '../frame/Rail';
import { SpaceChip, useHere } from '../frame/SpaceSwitcher';
import { Band, TopBar } from '../frame/TopBar';
import { plural } from '../news';
import { href, useRoute } from '../router';
import { loadHome, useShelf } from '../store';
import { Button } from '../ui/Button';
import { Ago, Pill } from '../ui/Marks';
import { Context } from './Home';
import { NotebookTile } from '../ui/NotebookTile';
import { OrgTile } from '../ui/SpaceTile';

export function Deleted() {
  const route = useRoute();
  const here = useHere();
  const orgs = useShelf((state) => state.orgs);
  const loaded = useShelf((state) => state.homeLoaded);
  const items = deletedIn(useShelf((state) => state.deleted), here);
  const [error, setError] = useState<Error>();
  const [back, setBack] = useState<{ title: string; href: string; renamed?: string }>();

  useEffect(() => {
    loadHome().catch(setError);
  }, []);

  if (error) return <Problem error={error} />;
  if (route.page === 'deleted' && route.org && !orgs.some((org) => org.slug === route.org)) {
    return loaded ? <Notice title="Nothing is here">This organization isn't one of yours, or its address changed.</Notice> : <Notice>Opening…</Notice>;
  }
  const notebooks = items.filter((item) => item.kind === 'notebook');
  const deletedOrgs = items.filter((item) => item.kind === 'org');

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>
        <Context icon={<Trash2 className="size-[19px] text-muted-foreground" />} title="Recently deleted" figure={loaded && (items.length ? <><strong>{items.length}</strong> waiting</> : 'Nothing waiting')} />
      </TopBar>
      <Band>
        <nav aria-label="Where you are" className="flex min-w-0 items-center gap-1.5 text-[14px] font-medium">
          <SpaceChip here={here} />
          <span className="text-muted-foreground" aria-hidden="true">
            /
          </span>
          <span aria-current="page">Recently deleted</span>
        </nav>
      </Band>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-6 py-7 max-md:px-4 max-md:py-5">
          <p className="text-[14px] leading-relaxed text-muted-foreground">{deletedIntro(here)}</p>
          {back && (
            <p className="rounded-2xl bg-added/8 px-4 py-3 text-[13.5px] text-foreground" role="status">
              <span className="font-medium">{back.title}</span> is back{back.renamed ? `, as ${back.renamed}, since another notebook took its name while it waited` : ''}.{' '}
              <a className="font-medium text-brand hover:underline" href={back.href} onClick={follow}>
                Open it
              </a>
            </p>
          )}
          {!loaded ? (
            <p className="text-muted-foreground">Opening…</p>
          ) : notebooks.length === 0 && deletedOrgs.length === 0 ? (
            <section aria-label="Nothing deleted" className="grid place-items-center rounded-[24px] border border-dashed border-border px-6 py-12 text-center">
              <Trash2 className="size-7 text-faint" aria-hidden="true" />
              <h2 className="mt-3 text-[16px] font-semibold tracking-[-0.015em]">Nothing deleted lately</h2>
              <p className="mt-1 max-w-sm text-[13.5px] text-muted-foreground">Notebooks deleted {here.kind === 'org' ? `in ${here.org.name}` : 'from your own'} in the last 30 days wait here, for those who can restore them.</p>
            </section>
          ) : (
            <>
              {notebooks.length > 0 && <DeletedList label="Notebooks" items={notebooks} onBack={setBack} />}
              {deletedOrgs.length > 0 && <DeletedList label="Organizations" items={deletedOrgs} onBack={setBack} />}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function DeletedList({ label, items, onBack }: { label: string; items: DeletedItem[]; onBack(back: { title: string; href: string; renamed?: string }): void }) {
  return (
    <section aria-label={label}>
      <h2 className="mb-2 px-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{label}</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {items.map((item) => (
          <DeletedRow key={item.id} item={item} onBack={onBack} />
        ))}
      </ul>
    </section>
  );
}

function DeletedRow({ item, onBack }: { item: DeletedItem; onBack(back: { title: string; href: string; renamed?: string }): void }) {
  const me = useShelf((state) => state.me);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const now = Date.now();
  const note = item.kind === 'notebook' ? backupNote(item.backup) : undefined;
  const warning = rowWarning(item, now);
  const by = item.by.id === me?.id ? 'you' : item.by.name;

  const restore = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const restored = await restoreItem(item);
      onBack({ title: item.title, href: restored.href, ...(restored.renamed ? { renamed: restored.renamed } : {}) });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-3.5 px-4 py-3.5 max-md:flex-wrap max-md:items-start">
      {item.kind === 'org' ? <OrgTile org={{ name: item.title, colour: item.colour }} size={38} /> : <NotebookTile colour={item.colour} size={38} />}
      {/* On a phone the text takes the row beside the tile, and Restore goes under it. */}
      <div className="min-w-0 flex-1 max-md:basis-[calc(100%-52px)]">
        <p className="truncate text-[14.5px] font-medium">{item.title}</p>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          Deleted by {by} · <Ago at={item.at} />
          {item.kind === 'org' && ` · ${plural(item.notebooks ?? 0, 'notebook')} · ${item.people === 1 ? '1 person' : `${item.people ?? 0} people`}${item.guests ? ` · ${plural(item.guests, 'Guest')}` : ''}`}
        </p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
          <span title={`Quillipi erases it on ${new Date(item.until).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`}>{leftText(item.until, now)}</span>
          {note && <Pill tone={note.tone}>{note.text}</Pill>}
          {item.waiting && <span>Waiting for GitHub: {item.waiting}</span>}
        </p>
        {warning && <p className="mt-1.5 text-[12.5px] text-removed">⚠ {warning}</p>}
        {error && (
          <p className="mt-1.5 text-[12.5px] text-removed" role="alert">
            {error}
          </p>
        )}
      </div>
      <Button onClick={() => void restore()} disabled={busy} aria-label={`Restore ${item.title}`} className="max-md:ml-[52px]">
        <RotateCcw className="size-4" aria-hidden="true" /> {busy ? 'Restoring…' : 'Restore'}
      </Button>
    </li>
  );
}

/**
 * Brings something back from Recently deleted, as Restore and Home's Undo do: the notebook or the
 * organization is in your lists again at once, and the answer says where it is now, and under what
 * address when another notebook took its name while it waited.
 */
export async function restoreItem(item: DeletedItem): Promise<{ href: string; renamed?: string; restored: Restored }> {
  const restored = await api.restore(item.id);
  const shelf = useShelf.getState();
  shelf.dropDeleted(item.id);
  if (restored.card) shelf.putCard(restored.card);
  if (restored.org) shelf.putOrg(restored.org);
  const target = restored.card
    ? href({ page: 'notebook', id: restored.card.address ?? restored.card.id, folder: '' })
    : restored.org
      ? href({ page: 'home', org: restored.org.slug })
      : href({ page: 'home' });
  return { href: target, ...(restored.renamed ? { renamed: restored.renamed } : {}), restored };
}
