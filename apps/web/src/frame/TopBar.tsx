/**
 * The bar across the top of the white page, as in Cloud Dock: what the page is about on the left
 * (each page brings its own: the backups on Home, the open sections' tabs in a notebook), and on
 * the right the bell and you. When the panel is hidden, a button at the bar's start brings it back.
 * Under it a page may put a Band: where you are, and the page's main actions.
 *
 * The bell, in Bell.tsx, opens your Inbox and what happened since your last visit.
 */
import { Download, PanelLeft, RefreshCw, SquarePlus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { AddToHomeScreen } from '../dialogs/AddToHomeScreen';
import { install, update, useInstall } from '../installable';
import { cn } from '../lib/cn';
import { signOut } from '../sign-out';
import { useApp, useShelf } from '../store';
import { Button, ROUND_BUTTON } from '../ui/Button';
import { Dialog, DialogActions } from '../ui/Dialog';
import { Face } from '../ui/Marks';
import { type MenuItem, MenuButton } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import { Bell } from './Bell';
import { useFrame } from './Frame';

export function TopBar({ children, end, className }: { children?: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <header className={cn('flex h-[60px] shrink-0 items-center gap-3 px-5 max-md:h-14 max-md:px-3', className)}>
      <PanelButton />
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
      <div className="flex shrink-0 items-center gap-2">
        {end}
        <UpdateButton />
        <Bell />
        <Account />
      </div>
    </header>
  );
}

/** Brings the panel back when it is hidden; on a narrow screen it opens the panel over the page. */
export function PanelButton({ className }: { className?: string }) {
  const { panelOpen, togglePanel } = useFrame();
  if (panelOpen) return null;
  return (
    <Tooltip label="Show the panel" keys="Ctrl K">
      <button type="button" className={cn(ROUND_BUTTON, className)} aria-label="Show the panel" onClick={togglePanel}>
        <PanelLeft className="size-[17px]" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

/** The strip under a top bar: where you are on the left, the page's actions on the right. */
export function Band({ children, className, style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={cn('flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-y border-border bg-surface px-5 py-2 max-md:px-3', className)} style={style}>
      {children}
    </div>
  );
}

/**
 * A newer Quillipi is ready (installable.ts). It also comes by itself on the next move out of the
 * notebook; this loads it now, after saving what is open.
 */
export function UpdateButton() {
  const ready = useInstall((state) => state.updateReady);
  const [unsaved, setUnsaved] = useState(false);
  if (!ready) return null;
  return (
    <Tooltip label={unsaved ? 'Your latest words aren’t saved yet. Try again once Quillipi is connected.' : 'A new version of Quillipi is ready. What you have open is saved first.'}>
      <button
        type="button"
        className={cn(ROUND_BUTTON, 'flex w-auto items-center gap-1.5 border-brand-tint bg-brand-soft px-3 text-[13px] font-medium text-brand hover:bg-brand-tint hover:text-brand-strong touch:w-auto max-md:px-2.5')}
        onClick={async () => setUnsaved(!(await update()))}
      >
        <RefreshCw className="size-[15px]" aria-hidden="true" />
        <span className="max-md:sr-only">Update</span>
      </button>
    </Tooltip>
  );
}

/** You: your picture, who you are signed in as, installing the app, and Sign out. */
export function Account() {
  const host = useShelf((state) => state.host);
  const me = useShelf((state) => state.me);
  const person = useApp((state) => state.info?.person.name);
  const offer = useInstall((state) => state.offer);
  const shareMenu = useInstall((state) => state.shareMenu);
  const [explaining, setExplaining] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  const cloud = host === 'cloud';
  const name = me?.login ?? person ?? 'You';
  const installing: MenuItem[] = offer
    ? [{ label: 'Install Quillipi', hint: 'As an app on this device', icon: <Download />, onSelect: () => void install() }]
    : shareMenu
      ? [{ label: 'Add to Home Screen', hint: 'Open Quillipi in one tap', icon: <SquarePlus />, onSelect: () => setExplaining(true) }]
      : [];
  const items: (MenuItem | 'divider')[] = cloud
    ? [
        ...installing,
        ...(installing.length ? ['divider' as const] : []),
        { label: 'Sign out', onSelect: () => void signOut() },
        // Since 0.9.1: every other browser and installed app too, at once.
        { label: 'Sign out everywhere…', hint: 'Every browser and app signed in as you', onSelect: () => setEverywhere(true) },
      ]
    : [];
  return (
    <>
      <MenuButton
        label={`You: ${name}`}
        title="You"
        className="shrink-0 rounded-full outline-none transition-shadow hover:shadow-[0_0_0_3px_var(--accent-tint)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 touch:tap"
        align="end"
        header={
          <>
            <strong className="font-semibold">{me?.name ?? person ?? name}</strong>
            <span className="text-[12.5px] text-[#6a677d]">{cloud ? `Signed in with GitHub as ${name}` : 'Quillipi on this computer'}</span>
          </>
        }
        items={items}
      >
        <Face name={me?.name ?? name} login={cloud ? me?.login : undefined} size={36} className="ring-0" />
      </MenuButton>
      {explaining && <AddToHomeScreen onClose={() => setExplaining(false)} />}
      {everywhere && (
        <Dialog title="Sign out everywhere?" onClose={() => setEverywhere(false)}>
          <p className="text-[14px] leading-relaxed">Every browser and installed app signed in as you signs out now, this one too, and pages open there close. Words not saved yet stay on each device.</p>
          <p className="mt-2 text-[13px] text-muted-foreground">Your AIs stay connected. To end one, disconnect it on the Agents page.</p>
          <DialogActions>
            <Button onClick={() => setEverywhere(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void signOut(true)}>
              Sign out everywhere
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
