/**
 * New notebook: a title, what it is for (optional) and a colour, picked for you and changeable, and
 * where it goes (since 0.9.0): the space you are in, or another of yours. Beside them, its folder as
 * Home will show it, with the title as you type and the colour's tile; its address shows under the
 * title, `roadmap` or `acme/roadmap`, with -2 when that name is taken there, as the library will
 * make it. Create opens the new notebook's overview at once, ready to write in; its GitHub repo is
 * made in the background.
 *
 * Or a notebook whose repo is already in the notebooks' GitHub organization can be added.
 */
import { MAX_ABOUT, MAX_NOTEBOOK_TITLE, NOTEBOOK_COLOURS, colourFor, notebookId, notebookTitle } from '@inklog/core';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { useHere } from '../frame/SpaceSwitcher';
import { navigate } from '../router';
import { type Here, addressOf, inSpace, spaceName, spacesToMakeIn } from '../spaces';
import { useShelf } from '../store';
import { Button } from '../ui/Button';
import { Dialog, DialogActions, Field, inputStyles } from '../ui/Dialog';
import { NotebookFolder } from '../ui/NotebookFolder';
import { NotebookTile } from '../ui/NotebookTile';

export function NewNotebook({ onClose }: { onClose(): void }) {
  const cards = useShelf((state) => state.cards);
  const github = useShelf((state) => state.me?.github);
  const orgs = useShelf((state) => state.orgs);
  const here = useHere();
  const me = useShelf((state) => state.me);
  const spaces = spacesToMakeIn(orgs, me);
  const [where, setWhere] = useState<Here>(() => spaces.find((space) => key(space) === key(here)) ?? { kind: 'person' });
  // An organization whose Owners and Admins alone make notebooks (since 0.10.0): the dialog says so, rather than quietly making it elsewhere.
  const notHere = here.kind === 'org' && !spaces.some((space) => key(space) === key(here)) ? here.org.name : undefined;
  const [mode, setMode] = useState<'new' | 'github'>('new');
  const [title, setTitle] = useState('');
  const [about, setAbout] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Names are unique in their space; the room and repo the library picks is its own business.
  const taken = new Set(cards.filter((card) => inSpace(card, where)).map((card) => card.name ?? card.id));
  const id = notebookTitle(title) ? notebookId(title, (candidate) => taken.has(candidate)) : '';
  const address = id && where.kind === 'org' ? `${where.org.slug}/${id}` : id;
  const colour = chosen ?? colourFor(id || 'notebook');

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const card =
        mode === 'new'
          ? await api.createNotebook({ title: notebookTitle(title), ...(about.trim() ? { about } : {}), colour, ...(where.kind === 'org' ? { org: where.org.id } : {}) })
          : await api.addNotebook(repo.trim());
      useShelf.getState().putCard(card);
      onClose();
      navigate({ page: 'notebook', id: addressOf(card), folder: '' });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  const plain = notebookId(title, () => false);
  return (
    <Dialog
      title={mode === 'new' ? 'New notebook' : 'Add a notebook from GitHub'}
      description={mode === 'new' ? 'Ready to write in at once. Its private GitHub repo is made in the background.' : undefined}
      onClose={onClose}
      className={mode === 'new' ? 'w-[min(680px,calc(100vw-32px))]' : undefined}
    >
      <form onSubmit={(event) => void create(event)}>
        {mode === 'new' && notHere && (
          <p className="mb-4 rounded-xl bg-secondary px-3.5 py-2.5 text-[13px] leading-relaxed text-muted-foreground" role="note">
            Only Owners and Admins make notebooks in {notHere}. You can make this one in {spaces.length > 1 ? 'another space' : 'your own notebooks'}, or ask one of them to let Members make notebooks.
          </p>
        )}
        {mode === 'new' ? (
          <div className="grid grid-cols-[minmax(0,1fr)_212px] items-start gap-7 max-sm:grid-cols-1">
            <div className="flex flex-col gap-4">
              <div>
                <Field label="Title">
                  <input autoFocus required value={title} maxLength={MAX_NOTEBOOK_TITLE} placeholder="Such as Gym rollup" onChange={(event) => setTitle(event.target.value)} className={inputStyles} />
                </Field>
                <p className="mt-1.5 min-h-[34px] text-[12px] leading-snug text-muted-foreground" aria-live="polite">
                  {id ? (
                    <>
                      <code className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[11.5px] text-foreground">{address}</code>{' '}
                      {id !== plain ? `${plain} is taken there, so it gets this name: its address, which AIs use too.` : 'Its address, which AIs use too.'}
                    </>
                  ) : (
                    'Its address, made from the title, will show here.'
                  )}
                </p>
              </div>
              {spaces.length > 1 && (
                <Field label="In">
                  <select
                    value={key(where)}
                    onChange={(event) => setWhere(spaces.find((space) => key(space) === event.target.value) ?? { kind: 'person' })}
                    className={`${inputStyles} cursor-pointer`}
                  >
                    {spaces.map((space) => (
                      <option key={key(space)} value={key(space)}>
                        {spaceName(space)}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="What is it for?" hint="Optional">
                <input value={about} maxLength={MAX_ABOUT} placeholder="One line" onChange={(event) => setAbout(event.target.value)} className={inputStyles} />
              </Field>
              <fieldset>
                <legend className="mb-2 text-[13px] font-medium">Colour</legend>
                <div className="flex flex-wrap gap-2">
                  {NOTEBOOK_COLOURS.map((option) => (
                    <label key={option} title={option} className="relative grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 transition-transform hover:scale-110 has-checked:ring-2 has-checked:ring-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring touch:size-10" style={{ background: option }}>
                      <input type="radio" name="colour" value={option} checked={colour === option} onChange={() => setChosen(option)} aria-label={`Colour ${option}`} className="peer sr-only" />
                      <Check className="size-4 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <div className="rounded-2xl bg-surface p-4 pt-5 ring-1 ring-border max-sm:hidden" aria-hidden="true" title={spaceName(where)}>
              <NotebookFolder tone="deep" icon={<NotebookTile colour={colour} size={38} />} title={notebookTitle(title) || 'New notebook'} meta={about.trim() || 'As Home will show it'} sheets={['Start here', 'About']} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <Field label={`Repo in ${github}`}>
              <input autoFocus required value={repo} placeholder="Such as gym-rollup" onChange={(event) => setRepo(event.target.value)} className={inputStyles} />
            </Field>
            <p className="text-[13px] leading-relaxed text-muted-foreground">Its history is copied in from GitHub, with the same commit IDs, the first time you or an AI open it. The GitHub App must be able to reach the repo.</p>
          </div>
        )}
        {error && (
          <p className="mt-3 text-[13px] text-removed" role="alert">
            {error}
          </p>
        )}
        <DialogActions className="justify-between max-sm:flex-col-reverse max-sm:items-stretch">
          <Button variant="link" onClick={() => setMode(mode === 'new' ? 'github' : 'new')}>
            {mode === 'new' ? 'Add one already on GitHub' : 'Make a new one instead'}
          </Button>
          <span className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy || (mode === 'new' ? !id : !repo.trim())}>
              {busy ? (mode === 'new' ? 'Making…' : 'Adding…') : mode === 'new' ? 'Create notebook' : 'Add'}
            </Button>
          </span>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** A space as the picker keeps it. */
function key(space: Here): string {
  return space.kind === 'org' ? `org:${space.org.id}` : 'mine';
}
