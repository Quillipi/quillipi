/**
 * The space switcher (since 0.9.0; Design: Teams, TD18, chosen from previews on 2026-12-12): the
 * space you are in, at the top of the rail, as Slack keeps its workspace. Pressed, it lists your own
 * notebooks and each organization you are in, with your role and how many people are in it, then
 * Make an organization, for the Quillipi's owner. Choosing one opens its Home; Home, the panel and
 * New notebook follow it. A Guest sees 'Guest' alone under an organization's name, and someone who
 * is only a Guest here has no row of their own notebooks (since 0.10.2). On Agents, which shows your
 * AIs as they work in the space you're in (since 0.11.0), choosing one stays on Agents.
 *
 * On a phone the rail is a bar along the bottom, so the same list opens as a sheet from the space's
 * name on Home's band (SpaceChip).
 */
import type { Org } from '@inklog/core';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { Popover } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import { cn } from '../lib/cn';
import { passedOn } from '../lib/way-back';
import { lookAgain, navigate, useRoute } from '../router';
import { type Here, homeOf, lastSpace, orgRoleLine, rememberSpace, spaceHere, spaceName } from '../spaces';
import { useShelf } from '../store';
import { Dialog } from '../ui/Dialog';
import { OrgTile, PersonTile } from '../ui/SpaceTile';
import { Tooltip } from '../ui/Tooltip';
import { PHONE } from './Frame';

/** The space you are in now, as the address and the organizations you are in say. */
export function useHere(): Here {
  const route = useRoute();
  const orgs = useShelf((state) => state.orgs);
  return spaceHere(route, orgs, lastSpace());
}

/** A space's tile: an organization's, or your own. */
export function SpaceTile({ here, size }: { here: Here; size: number }) {
  return here.kind === 'org' ? <OrgTile org={here.org} size={size} /> : <PersonTile size={size} />;
}

/** The rail's switcher: the space you are in, as a tile like the rail's places. */
export function RailSwitcher() {
  const here = useHere();
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip label={`${spaceName(here)}: switch space`} side="right">
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={`Space: ${spaceName(here)}. Switch space`}
            className="group relative grid size-11 place-items-center rounded-[14px] outline-none transition-transform duration-150 hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring aria-expanded:-translate-y-px max-md:hidden"
          >
            <SpaceTile here={here} size={40} />
            <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-white text-[#5f5c73] shadow-tile ring-1 ring-black/[0.04] transition-colors group-hover:text-[#1b1826]" aria-hidden="true">
              <ChevronsUpDown className="size-3" strokeWidth={2.2} />
            </span>
          </button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content side="right" align="start" sideOffset={12} collisionPadding={8} aria-label="Spaces" onCloseAutoFocus={(event) => passedOn() && event.preventDefault()} className="z-[60] w-[300px] max-w-[calc(100vw-16px)] animate-pop rounded-2xl bg-white p-1.5 text-[#1b1826] shadow-pop outline-none">
          <SpaceList here={here} onDone={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The space's name on a page's band, which switches too: a menu beside it on a wide screen, a sheet
 * from the bottom on a phone, where the rail has no room for the switcher.
 */
export function SpaceChip({ here, children }: { here: Here; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const chip = (
    <button
      type="button"
      aria-label={`Space: ${spaceName(here)}. Switch space`}
      onClick={(event) => {
        if (!matchMedia(PHONE).matches) return;
        event.preventDefault();
        setSheet(true);
      }}
      className="-ml-1.5 flex h-9 max-w-full min-w-0 items-center gap-2 rounded-xl px-1.5 text-[14px] font-semibold tracking-[-0.01em] outline-none transition-colors hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-black/[0.05] touch:h-11"
    >
      <SpaceTile here={here} size={26} />
      <span className="min-w-0 truncate">{spaceName(here)}</span>
      {children}
      <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
  return (
    <>
      <Popover.Root open={open} onOpenChange={(next) => setOpen(next && !matchMedia(PHONE).matches)}>
        <Popover.Trigger asChild>{chip}</Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={6} collisionPadding={8} aria-label="Spaces" onCloseAutoFocus={(event) => passedOn() && event.preventDefault()} className="z-[60] w-[300px] max-w-[calc(100vw-16px)] animate-pop rounded-2xl bg-white p-1.5 text-[#1b1826] shadow-pop outline-none">
            <SpaceList here={here} onDone={() => setOpen(false)} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {sheet && (
        <Dialog title="Spaces" onClose={() => setSheet(false)}>
          <SpaceList here={here} onDone={() => setSheet(false)} />
        </Dialog>
      )}
    </>
  );
}

/** Your own notebooks, each organization you are in, and Make an organization. */
function SpaceList({ here, onDone }: { here: Here; onDone(): void }) {
  const orgs = useShelf((state) => state.orgs);
  const me = useShelf((state) => state.me);
  // Only a Guest here has no space of their own, unless notebooks of theirs are still in it (since 0.10.2).
  const own = useShelf((state) => !state.me?.guest || state.cards.some((card) => card.space?.kind !== 'org'));
  const route = useRoute();
  const go = (space: Here) => {
    onDone();
    rememberSpace(space.kind === 'org' ? space.org.slug : undefined);
    // Agents spans every space and shows your AIs as they work in the one chosen, so it stays (since 0.11.0).
    if (route.page === 'agents') lookAgain();
    else navigate(homeOf(space));
  };
  return (
    <div className="flex flex-col">
      <ul aria-label="Spaces" className="scroll-quiet flex max-h-[min(60vh,420px)] flex-col gap-0.5 overflow-y-auto">
        {own && <Row current={here.kind === 'person'} onClick={() => go({ kind: 'person' })} tile={<PersonTile size={30} />} title="Your notebooks" text={me?.name ?? me?.login ?? 'Only you'} />}
        {orgs.map((org: Org) => (
          <Row
            key={org.id}
            current={here.kind === 'org' && here.org.id === org.id}
            onClick={() => go({ kind: 'org', org })}
            tile={<OrgTile org={org} size={30} />}
            title={org.name}
            text={orgRoleLine(org)}
          />
        ))}
      </ul>
      {/* Only the Quillipi's owner makes organizations; everyone else joins the ones they are invited to (since 0.9.1). */}
      {me?.owner !== false && (
        <>
          <span role="separator" className="mx-1 my-1.5 h-px bg-[#eceaf2]" />
          <button
            type="button"
            onClick={() => {
              onDone();
              useShelf.getState().setMakingOrg(true);
            }}
            className="flex min-h-11 items-center gap-3 rounded-[11px] px-2 text-left text-[13.5px] font-medium outline-none transition-colors hover:bg-[#f2f0f8] focus-visible:bg-[#f2f0f8] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-[30px] place-items-center rounded-[9px] bg-brand-soft text-brand" aria-hidden="true">
              <Plus className="size-4" strokeWidth={2.4} />
            </span>
            Make an organization
          </button>
        </>
      )}
    </div>
  );
}

function Row({ current, onClick, tile, title, text }: { current: boolean; onClick(): void; tile: ReactNode; title: string; text: string }) {
  return (
    <li>
      <button
        type="button"
        aria-current={current ? 'true' : undefined}
        onClick={onClick}
        className={cn(
          'flex min-h-12 w-full items-center gap-3 rounded-[11px] px-2 py-1.5 text-left outline-none transition-colors hover:bg-[#f2f0f8] focus-visible:bg-[#f2f0f8] focus-visible:ring-2 focus-visible:ring-ring',
          current && 'bg-[#f4f1fe]',
        )}
      >
        {tile}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn('truncate text-[13.5px]', current ? 'font-semibold' : 'font-medium')}>{title}</span>
          <span className="truncate text-[12px] text-[#6a677d]">{text}</span>
        </span>
        {current && <Check className="size-4 shrink-0 text-brand" strokeWidth={2.4} aria-label="You are here" />}
      </button>
    </li>
  );
}
