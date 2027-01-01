# Quillipi architecture

Quillipi keeps a folder of documents under version control and lets people and AI agents edit
them safely. Every paragraph is a *block* with a permanent ID, so Quillipi always knows exactly
what changed, who changed it, and how to undo it.

This file explains how the code is organised and why. Read it before making larger changes.

**InkLog is Quillipi's code name.** The project was called InkLog until 0.4.0. The name stays where
changing it would break what already exists, and nowhere people read: the notebook format
(`inklog.json`, `.inklog/`, the `InkLog-Agent` and `InkLog-Co-Agent` commit trailers, and the key `inklog` that names a
release file's format), the packages (`@inklog/*`, `apps/inklog`), and names a browser keeps
(cookies such as `__Host-inklog`, local storage keys, the service worker's caches). Everything
else, from the app to the setup, the agent tools' text and the docs, says Quillipi.

## Layout

```
packages/core     Pure TypeScript, no I/O.
  blocks.ts         the block model
  inline.ts         inline formatting: Markdown text <-> runs of marked text, and the editor's
                    form of it, which agents' text is stored in
  instructions.ts   the owner's AI instructions: where they live in AGENTS.md, how agents get them;
                    in the cloud (since 0.11.0) in signed layers: the person's, the organization's,
                    the notebook's (renderLayers)
  markdown.ts       the section file format, and IDs for blocks that arrive without one
  diff.ts           block diffs (added, edited, moved, removed), word diffs, and what changed in a
                    block in a few words, for agents' replies
  merge.ts          three-way merges: a section block by block, one block word by word (lines in
                    code, cells in tables), and a person's edit with everyone else's (mergeEdits)
  after-save.ts     how the editor keeps a section in step: changes from elsewhere, the answer to
                    a save, and pins (pure, so it is tested alone)
  partial.ts        the staged version of a section for partial commits
  read-blocks.ts    blocks from outside, checked: a page's saves and its live words, by one rule
                    (since 0.14.0)
  canvas.ts         drawings: model, agent edits, SVG rendering, and a drawing in words
  patch.ts          agent edits, addressed by block ID and version hash, merged with what changed
                    since the agent read a block
  ai.ts             the text agents read: map, read, search, related blocks
  text.ts           small text helpers that walk a text once, such as trimEnds
  protocol.ts       what the program and the editor send each other
  spaces.ts         where a notebook lives (since 0.9.0): a person's own or an organization's; its
                    room, name and address; organizations, their roles, plan and audit log's entries
  access.ts         who may do what in a notebook (since 0.10.0): the four levels, what everyone in
                    an organization gets, the Members' rules, and the sentences that say why not
  ai-rules.ts       what an AI may do in a team (since 0.11.0): an organization's rules for AIs, a
                    notebook's own rule, the lowest of them with the AI's own mode and its person's
                    level (aiAccess), and the sentences that say which rule and who changes it
  live.ts           people live together (since 0.12.0): who is here, cursors and live words as
                    messages, checked (readLiveMessage); people's colours; others' words shown
                    over a page's own and taken out again (showLive, ownOf); pointers on drawings
                    (since 0.12.1)
  ai-here.ts        which AI chats are at work in a notebook, where, and for how long that holds
                    (since 0.12.1); and where an AI's cursor stays (since 0.13.1)
  inbox.ts          a person's Inbox (since 0.13.1): the letters there are, which tab each is in, which
                    are told of something lost, and when a newer one stands in for one not read yet

packages/engine   The engine, the agent tools and the stores. Runs anywhere JavaScript runs:
                  Node, a browser or a Cloudflare Worker, so the laptop and the cloud share it.
  engine.ts         owns one notebook: sections in memory, saves, merges, commits
  editor-api.ts     the editor's calls, files and live saves, the same for the laptop and the cloud
  store.ts          NotebookStore: the only way the engine reaches files and history
  memory-store.ts   a store in memory, for tests and as the model for the cloud store
  notebook.ts       starting a notebook in any store
  agent.ts          the agent tools, as functions that return text
  calls.ts          the call log: every agent tool call, in .inklog/calls/ (inklog calls)
  change-log.ts     the change log: every change to a block for a week, and its earlier versions,
                    in .inklog/log/
  waiting.ts        commits that wait for review: their records and what each holds, sealed in
                    .inklog/waiting/ (since 0.13.0)
  mcp.ts            the tools over the Model Context Protocol
  emitter.ts        a small event emitter that runs anywhere, used by the engine
  digest.ts         SHA hashes with the Web Crypto API
  git-objects.ts    Git's blob, tree and commit IDs, so every store names things as Git does

apps/inklog       The program you run on a laptop.
  cli.ts            commands: init, import, serve, mcp, calls
  setup.ts          init, import, and opening a folder (openFolder)
  repo.ts           the store on a laptop, a folder with Git; the only module that touches the disk
  server.ts         the editor's local server: sign-in, address checks, the built editor's files,
                    and EditorApi at the notebook's addresses
  owner.ts          one owner process per folder; other processes forward to it
  watch.ts          picks up edits other programs make to the files
  session.ts        starts and stops an owner: engine, server, watcher, remote access
  remote.ts         remote access: the door that apps in the cloud reach through a tunnel
  remote-auth.ts    sign-in for remote access: Quillipi's own OAuth authorization server
  approval-page.ts  the page where the person approves an app

apps/web          The app and the editor: React and TipTap, served by apps/inklog and the cloud.
  editor/schema.ts  the document schema
  editor/blockIds.ts, convert.ts, sync.ts, Margin.tsx, FigureView.tsx, CanvasEditor.tsx
  editor/presence.ts, together.ts, Carets.tsx  other people in a section (since 0.12.0): their
                    cursors, selections and waiting paragraphs, what the room says of them, and
                    the layer that draws them; and AIs, with their cursors (since 0.12.1)
  editor/ai-writing.ts  how an AI's edit comes in, word by word (since 0.12.1)
  editor/following.ts  your own moves in the page while you follow someone, which make following wait
                    (since 0.12.2)
  editor/Pointers.tsx, pointing.ts  others' pointers on a drawing, and its shapes gliding as they
                    move them (since 0.12.1)
  editor/flags.ts   where a cursor's name goes so that it covers no words (since 0.13.1)
  here.ts           who has the open notebook open, and where (since 0.12.0), the AIs at work in it,
                    and whom you follow (since 0.12.1)
  kept.ts           the words on a version kept for the person, beside the margin's clip
  undo.ts           the words on the card that undoes one AI's changes (History's Now)
  rights.ts         what each AI may do, as the Agents page says it: modes, notebooks, the log's
                    lines, and the Workers KV warning
  inbox.ts          what waits for you and your letters, each as a sentence that opens its place, and
                    how the Inbox's page keeps older letters in order (since 0.13.1)
  news.ts           what the bell says since your last visit, how Home reads the backups, and the
                    sentences for a paragraph held for AIs
  show-block.ts     opens a section at one of its paragraphs, once its page is there (since 0.13.1)
  spaces.ts         the space you are in (yours or an organization's), which notebooks are in it,
                    and how they are named and reached (since 0.9.0)
  levels.ts         what the app offers at each level (since 0.10.0): Share's choices, the line
                    above a notebook you can only view, who can be added, who manages a notebook
  review.ts         which waiting commits you may answer, whether yours would wait, the words for
                    them, and how each change shows to its reviewer (since 0.13.0)
  audit.ts          an organization's audit log in sentences
  aloud.tsx         what the app says to a screen reader, and each page's name (since 0.14.0)
  page-name.ts      what a page is called, from its address (since 0.14.0)
  who.ts            who is signed in to this browser, told to its other tabs (since 0.14.0)
  lib/              small helpers: the keys of a row of choices (choose.ts), where the keyboard goes
                    when something closes (way-back.ts), copying (copy.ts), media queries (media.ts)
  deleting.ts       what each space's Recently deleted lists, and the Delete dialogs' sentences
                    (since 0.10.3)
  index.css         the look: colours and type as tokens for Tailwind, and a few base rules
  editor/editor.css the document's own styles: the page, figures, the margin, the drawing editor
  frame/            the rail, the space switcher (SpaceSwitcher, since 0.9.0), the panel, the
                    notebook switcher, the notebook's tree (NotebookTree), the top bar, the bell
                    with the Inbox's panel (Bell, since 0.13.1), and the History panel (HistoryPanel)
  tree/             the animated-file-tree component (AnimatedTree.tsx) and the tree's moves
                    as pure functions (model.ts)
  installable.ts    the app installed (step 3.5): the service worker, updates after a deploy,
                    and installing
  sw/               the service worker (service-worker.ts) and the Vite plugin that builds it
                    with the app (plugin.ts)
  public/           the manifest, the app icons (icons/, drawn from icons/*.svg) and the
                    header rules Cloudflare applies to the app's files (_headers)
  ui/               the primitives, on Radix: Button, Menu, Dialog, Tooltip; the marks; the
                    notebook's tile and folder (NotebookFolder); a space's tile (SpaceTile), the
                    colours to choose from (Colours, since 0.14.0), the Teams plan's card (PlanCard)
                    and the parts of a Settings page (Settings, since 0.10.0: tabs, cards and
                    switches)
  dialogs/          New notebook, naming, moving and deleting, the AI instructions editor, New
                    key, what an AI may do (Rights), Make an organization (MakeOrg), Move to…
                    (MoveNotebook), an organization's address as it is typed (address.tsx),
                    Invite with the invite link (Invite, since 0.9.1), Share (since 0.10.0),
                    deleting a notebook (DeleteNotebook, since 0.10.3), and sending a waiting commit
                    back (SendBack, since 0.13.0)
  pages/            Home (yours or an organization's), a notebook's overview, a section, Agents,
                    an organization's Settings (OrgSettings, with People since 0.9.1 and Notebooks
                    since 0.10.0), a notebook's Settings (NotebookSettings, since 0.10.0), a
                    space's Recently deleted (Deleted, since 0.10.3), a commit that waits for
                    review (Review, since 0.13.0) and the Inbox (since 0.13.1)
  components/       the tabs, the toolbar, the line above a notebook you can only view (ViewOnly),
                    the breadcrumb and the views; an access key's row and dialogs (Keys, since
                    0.11.2), for your keys on Agents and an organization's in its Settings; the
                    faces of who is here, AIs too since 0.12.1, following and the follow bar
                    (People, since 0.12.0); a waiting commit's changes (ReviewChanges) and blocks
                    drawn without an editor (BlockView, since 0.13.0); the Inbox's rows, the same in
                    its panel and on its page (InboxRows, since 0.13.1)

apps/cloud        Quillipi in the cloud, on Cloudflare: always on, in its owner's own account
  src/index.ts           the Worker: workers-oauth-provider in front, /status, and the /dev/
                         routes under `wrangler dev` only
  src/kv-usage.ts        counts the Worker's Workers KV operations, for the free plan's daily limits
  src/door.ts            the door, /mcp, for every AI app: the tools for every notebook, and
                         create_notebook, behind sign-in, each call made as the app's connection
  src/sign-in.ts         sign-in with GitHub for AI apps, letting in the owner and the people in
                         its organizations: consent, GitHub, callback, how each app is credited,
                         its connection, and registrations tidied
  src/invite.ts          invites' signed links and the invite pages (since 0.9.1)
  src/pages.ts           the consent page, the invite page and the sign-in messages
  src/sign-in-limits.ts  how many sign-in steps strangers may start, per visitor and per day
  src/library.ts         the library: a card for every notebook, permanent IDs, New notebook,
                         adding from GitHub, the instructions for every notebook, last visits,
                         the AI apps' connections, what each may do with the log of changes to
                         it, Workers KV's operations by day, and since 0.9.0 where each notebook
                         lives and who may see it: every answer holds only a person's own; since
                         0.9.1 who may come in, sessions that end at once, and each person's own
                         instructions, default and log; since 0.10.0 who may do what in each
                         notebook; since 0.10.2 sharing by GitHub username, which invites Guests;
                         since 0.10.3 deleting, Recently deleted, Restore and erasing; since
                         0.11.0 what AIs may do in each space, which may come in, and the
                         instructions in layers; since 0.11.2 an organization's own keys, which
                         work for it rather than a person; since 0.13.0 whose commits need review
                         in each notebook
  src/orgs.ts            organizations, their members and roles, the addresses they gave up, and
                         their audit logs (since 0.9.0); invites, joining, leaving and removal
                         (since 0.9.1); Guests' invites with their notebooks, and guest places
                         (since 0.10.2); taking an organization's rows out and back (since 0.10.3);
                         its rules for AIs (since 0.11.0)
  src/trash.ts           Recently deleted (since 0.10.3): what was deleted, whole, until Restore or
                         erasing, and the rooms never to be used again
  src/inbox.ts           everyone's letters (since 0.13.1): written, read, kept 90 days; and which AIs
                         have worked in each organization
  src/library-object.ts  the library's Durable Object, one in the cloud, with Home's live news
  src/notebook-object.ts the Durable Object that owns one notebook, one instance per notebook
  src/presence.ts        who is here in a notebook's room (since 0.12.0): its pages, their
                         colours, cursors, live words and pointers passed on, and the word to Home
  src/notebook-host.ts   the notebook's store, engine and mirror, opened on first use, and its
                         report to the library; since 0.10.3 whether its room may be erased, and
                         the mark an erased room keeps
  src/durable-store.ts   NotebookStore on the object's SQLite: chunked files, commits, Git IDs
  src/mirror.ts          the GitHub mirror: imports a notebook's history, pushes every commit
  src/github.ts          the GitHub App's sign-in and the Git Data API calls the mirror makes
  scripts/dev-vars.mjs   writes .dev.vars with the App's key, for trying the mirror locally
  scripts/release.mjs    builds the release file, the same byte for byte wherever it is built
  scripts/deploy.mjs     deploys this repository's Quillipi from the release, as a copy deploys
  scripts/publish.mjs    publishes a new version's release file on GitHub, for copies
  wrangler.jsonc         Quillipi's own Cloudflare settings, including the Durable Object migrations;
                         nobody's values

deploy            what the Deploy to Cloudflare button copies: a Quillipi of one's own
  wrangler.jsonc         the copy's own settings: its Worker's name, its owner, its resources' IDs
  quillipi-release.json  the release it runs, pinned by its SHA-256 fingerprint
  build.mjs              gets that release, checks it, and makes dist/ for `wrangler deploy`
  update.mjs             the weekly update check and the update, run by .github/workflows/update.yml
  package.json           the build and deploy commands, Wrangler, and the deploy form's words
```

`core` is shared by the program and the editor, so a diff in the margin is computed by exactly
the same code that answers an agent.

## Data model

A **repo** is a folder. A **section** is one Markdown file under `sections/`, known by a
permanent **section ID** kept in its front matter (`id: pricing`): made from its title when it is
created, unique in the notebook, and never changed, so a section can be renamed or moved between
folders without breaking anything that names it. **Folders** are directories under `sections/`,
which may nest. A section is an ordered list of **blocks**:

```ts
interface Block {
  id: string;        // permanent, 8 characters, unique within the repo
  type: BlockType;   // p, h1, h2, h3, li, ol, task, quote, callout, code, hr, table, image, canvas
  text: string;      // inline Markdown for text blocks, raw code for code blocks
  attrs?: BlockAttrs // task state, table rows, figure placement, drawing elements…
}
```

IDs never change while a block exists. Edits keep the ID; a split keeps it on the half with
more text; a pasted copy gets a new one; a dragged block keeps its own. Margin marks, history,
agent patches and merges all rely on this.

## The file format

Section files are ordinary Markdown that GitHub renders, with a block ID at the end of each
block. The full rules are in `packages/core/src/markdown.ts`; in short:

```markdown
---
id: marketing-plan
---

# Marketing plan ^g2h7a3k9

Goal: earn **organic installs** first. ^k3f9b2m4

- [ ] New screenshots are live. ^c4xnf6p2

> [!NOTE]
> Give the store changes time to work. ^u3x5q8r2

![How a sound travels](canvas/k3m9pq2a.svg "canvas right 46% 1.6") ^k3m9pq2a
```

- One block per line, never hard-wrapped, so Git diffs are per block.
- Tables and dividers carry their ID on the next line; code blocks carry it in the fence.
- **One line stays one line** (since 0.8.1). The reader takes `\r\n` and a lone `\r` as line
  breaks, so a line break inside a text, a table cell or a code block's language would end its
  line and turn what follows into other blocks. `patch` refuses one in any of them (a `\r` in
  text included), and the writer puts a line break in a table cell as a space, whatever sent it.
  A cell's `|` is written `\|`; a backslash needs no escape of its own, since a cell is inline
  Markdown, which writes a backslash as `\\`, and the reader keeps a backslash unless a `|`
  follows it, so every cell, `\|` included, reads back exactly. U+2028 and U+2029 don't break a
  line, as in CommonMark: the reader's patterns that end in `(.*)$` have the `s` flag, so a line
  holding one is read as its block, in time in step with its length.
- Inline formatting is `**bold**`, `_italic_`, `~~strike~~`, `==highlight==`, `` `code` `` and
  `[label](url)`. Italic is written with `_` so it can never merge with bold's `**` into an
  ambiguous `***`; `*italic*` is still read. The round trip is exact (randomized tests).
- Text an agent writes is stored in the form the editor writes (`inEditorForm` in `core/patch.ts`,
  checked against the editor's own conversion in `apps/web/test`), so opening it in the editor
  changes nothing and no change is credited to the person. An agent's Markdown is read as GitHub
  reads it: `_` inside a word is an underscore (`create_section` is stored as `create\_section`),
  where the general reader would read the text between two of them as italics. That reading is
  applied only to what the agent sent, never to stored text, which may hold a person's italics
  inside a word.
- A drawing is stored as `canvas/<id>.json`, with a rendered `canvas/<id>.svg` that GitHub
  shows. Images live in `assets/`, named by a hash of their content. Figure placement is in the
  image title, which keeps the line valid Markdown.
- **A drawing's elements are checked** whenever they are read or saved (`canvasElements` in
  `canvas.ts`, since 0.4.1): plain IDs, known kinds, finite numbers, labels as text and image
  paths inside the notebook; anything else is left out. A canvas file arrives through Git from
  anyone, and the app draws the SVG into the page, so the renderer also escapes every value.
- A section file is named after its ID, `sections/<folders>/<id>.md`; a file keeps its name when
  it moves, and a file found under another name keeps it too. A file without an `id:` (written by
  another tool) gets one from its name, written into it once, as missing block IDs are. When two
  files claim one ID, such as a file and its copy, the file at that ID's path in the last commit
  keeps it, then one named after it.
- `inklog.json` holds the notebook's name and its **tree**: the order, each folder's display name,
  and empty folders, which Git can't keep (`packages/core/src/layout.ts`):
  `"tree": ["start-here", { "folder": "research", "name": "Research", "items": ["pricing"] }]`.
  The files are the truth about which sections exist and which folder each is in; `placeTree`
  joins the two and repairs a tree that disagrees, so a hand-edited `inklog.json` never loses a section.
- `AGENTS.md` is Quillipi's short guide for programs that edit the files, then the owner's **AI
  instructions** for this notebook under the heading `## Instructions` (`core/instructions.ts`).
- `.gitattributes` (`* text=auto eol=lf`) keeps the Unix line endings Quillipi writes on every
  computer, so Git on Windows doesn't warn on every commit. New notebooks get it.
- An image in `assets/` that no section uses and no commit holds is removed once it has been
  unused for a day (tracked in `.inklog/state.json`), not at once, so a person who deletes an image
  can still undo that in the editor. Images a commit holds stay.
- `.inklog/` holds local state that is never committed: who made each uncommitted block and who
  changed the arrangement (their makers, below), what the person left out of the next commit,
  the commits that wait for review (each one's content sealed in a file of its own under `waiting/`,
  since 0.13.0), which process owns the folder, the call log (`calls/`), and the change log (`log/`,
  one file per section, since 0.7.0).

The reader is tolerant: Markdown from other tools (hard-wrapped paragraphs, nested lists, deep
headings, front matter, GitHub alerts) loads, and front matter survives a save. Blocks that
arrive without an ID are matched back to the previous version by content (`restoreIds`), so a
tool that strips IDs causes edits rather than delete-and-add.

## Folders and the arrangement

The **arrangement** is where each section's file is, the order, and the folders with their names.
It is compared with the last commit for the sections in both, and any difference is one pending
change, `{ section: '', key: 'layout' }` (`LAYOUT_CHANGE`), credited to whoever made it, which can be
left out like any other. A new or deleted section isn't an arrangement change; it comes and goes
with its text.

- `Engine.organize` makes sections and folders, moves them and renames folders, all or nothing:
  its ops are tried on a copy (`Arrangement` in `engine.ts`), then the in-memory state changes in
  one go before any file is written. Moved files are written in the order they moved, before
  their old paths are removed, and a path another section uses by then is kept. Renaming a folder
  renames its directory. Names become slugs, never the device names Windows keeps (`con`, `aux`…),
  and a path stays under 180 characters for Windows.
- Deleting is the person's only (`deleteSection`, `deleteFolder`), and a deletion counts as the
  person's even in blocks an agent edited, so an agent's commit never commits it.
- A commit puts each section where the committed arrangement has it: its file now when the
  arrangement is included or unchanged, else where the last commit had it; a moved section's old
  path is removed, and `inklog.json` gets the matching tree. A commit can hold only a move. An
  agent's commit includes the arrangement only when no person changed it too.
- `history` with a path follows a section's ID back through moves; `compare` and `changes` show
  moves, such as `pricing: moved from research/ to the top`.
- The file watcher sees a file that turns up carrying the ID of a section whose file is gone
  (as after `git mv`) as that section, moved; a file without an `id:` carries the one its name gives.
- **The upgrade from nested sections.** Before folders, a section's ID was its path and a section
  could have sections under it. Opening such a notebook (`inklog.json` with `sections` instead of
  `tree`) makes one commit, built from the last commit's files so uncommitted work stays
  uncommitted, that adds an `id:` to every file and writes the tree; the working files follow, and
  local state moves to the new IDs. A section's ID comes from its file name (`-2` on a clash); files
  keep their names and places, so old names, which were paths, still resolve; a section with
  sections under it moves into their folder, which takes its title. Commits from before are read
  with the IDs the upgrade gives, so history and comparisons reach across it. Running it again,
  such as after an older Quillipi wrote the old `inklog.json` back, changes nothing it did before.

## How a change flows

One **engine** owns a folder. It holds every section in memory and is the only writer, so the
editor, agents and the disk never race.

```
editor  --WebSocket: save(section, baseVersion, blocks, from)-->  engine  --debounced, atomic-->  files
editor  --WebSocket: typing(section, blocks)------------------>  engine
agent   --MCP: patch(section, ops)------------------------------>  engine  --WebSocket broadcast-->  editors
files   --watcher: an edit made by another program-------------->  engine
```

- **Editor saves** go over the WebSocket a second after typing stops, and every 5 seconds while it
  goes on (since 0.12.1; before, after a quarter of a second's pause, which cost a request and
  several stored rows for every two or three keys), and name the version they were based on. The
  engine merges them with anything that changed since (`mergeEdits` in
  `core/merge.ts`): block by block, and word by word in a block both changed, so an agent's edit to
  other words is never lost. Where both changed the same words, the person's version stays and the
  other is kept for them (since 0.7.1, below). The editor merges changes from elsewhere the same
  way (`editor/sync.ts`), changing only what differs, so the cursor stays put, and keeping them
  out of the person's undo history. Until the engine has a save's words, they are also kept on
  the device, and a page opened after one that went takes them back (since 0.7.2, below).
- **Agent patches** name each block's version hash. If the block changed since the agent read
  it, the edit is merged with that change against the version the agent read (since 0.7.0, below);
  only when both changed the same words is nothing applied, and the reply says who changed what,
  with the text now. One patch can edit several sections, all or nothing. Agents can't edit a
  block the person is typing in, or saved in the last four seconds (since 0.7.1, below).
- **Edits by other programs** (another editor, `git pull`, a script) reach the engine through
  the file watcher and are merged the same way.

### Saves across a restart

A section's version is a string, `<run>.<n>`. `run` is a random ID made each time the engine
opens, and `n` counts the section's changes. The engine keeps the last 50 versions in memory and
nothing else, because in the cloud a notebook's room loses its memory after about ten seconds idle
while the editor stays connected (WebSocket hibernation), and starts again on the next message.

- A save based on a version the engine knows is merged as above.
- A save based on a version it doesn't know (from before it started, or older than the kept
  ones) changes nothing. The reply is **stale**: the engine's current version and text. Because
  `run` is new each time, a version from before a restart can never pass for one after it, as a
  plain counter that restarts at 1 could.
- The editor decides what to do with a reply in `core/after-save.ts`. A stale reply is merged
  the way changes from elsewhere are: the base is the last text the engine confirmed, ours is
  the engine's text and theirs is the editor's. So everything typed since stays, an agent's edits
  to other blocks and other words stay, and the editor saves again on the new version. Where both
  changed the same words, the block is pinned, so the next save says where the person's words
  started and the engine keeps the agent's version for them (since 0.7.1, below).
- Whoever hosts the engine must store a save before confirming it, so a confirmed save survives
  the restart. The laptop writes 300 ms after a change and flushes on exit; the cloud's room
  flushes before it replies, as it already does after every tool call.

### Agents' edits from an older version (since 0.7.0)

Step M4 of Design: many AIs and people at once (the InkLog notebook). Two AIs often read the same
section and edit it a moment apart. Before 0.7.0 the second was refused whole as soon as a block
it named had changed, even when the two touched different words, and it had to read and send
everything again. Now its edit is merged, as Git merges two branches of a file, but at once and
for one block.

```
an op whose @hash is old
   ├─ the block already holds its result ......... ✓ "already says that": nothing to change
   ├─ the version it read is kept ................ three-way merge (core/merge.ts, mergeBlock):
   │                                                  different words ✓ merged, shown with its text now
   │                                                  the same words  ✗ who, when, what, the text now
   ├─ a find/with whose words are there once ..... ✓ applied to the text now
   └─ otherwise .................................. ✗ refused, with the text now
```

- **The change log** (`packages/engine/src/change-log.ts`) keeps every change to a block for a
  week: its number on the change count, who made it (a maker key), when, and the block's @hash
  before and after, with the block before a deleted one. It keeps the version each change
  replaced, for a day, and a block's uncommitted changes and the versions they replaced however
  old. Past 50,000 changes or 2 million characters of versions in a notebook, the oldest go. One
  file per section in `.inklog/log/` (the arrangement's is `_arrangement.json`, a name no section
  can have), written only when that section changes, and looked over every 10 minutes. `update`
  is the one place blocks change, so every change is in it: an agent's, the editor's, an outside
  edit's, an undo's. It replaced `LocalState.stamps` (0.6.1), which kept only each block's last
  change and is taken into the log when a notebook from before opens.
- **Merging one block** (`mergeBlock`): what only one side changed takes that side's version;
  what both changed the same way is kept once; what both changed differently is a clash. Text goes
  word by word (`wordTokens`, as word diffs compare), code line by line, a table row by row and,
  where both changed the same rows without adding or removing any, cell by cell; a task's tick
  apart from its text; every other attribute whole, such as an image's place. Changes that touch,
  such as two insertions at one place, clash, since nobody can tell which should come first.
- **The agent's version** comes from the change log, or the last commit, or, for two ops of one
  call on one block, as the call found it (`PatchPast`, which the engine gives `applyPatch`). A
  `find`/`with` needs no version: its words still there exactly once are enough.
- **Drawings** are rebased, not merged: a `canvas` op's new shapes and arrows go on the drawing as
  it is now (`rebaseCanvasOps`), and renaming or removing a shape still works when someone else
  only moved it; when they renamed or removed it, or changed what an arrow joins, it clashes.
- **Deleted blocks.** Deleting a block someone already deleted counts as done. An insert or move
  after a deleted block goes after the nearest block before it that is still there, and the reply
  says who deleted it. An edit of a deleted block says who deleted it and where to insert the text
  again. A patch naming a deleted section says who deleted it.
- **Replies.** A merged edit is shown with its text now, so the agent can carry on without reading
  again: `✓ edited ^p1, merged with the change by ChatGPT (just now)`. A refused one names who
  changed it, when, what they changed and the text now: `✗ ^p1: ChatGPT changed the same words 3m
  ago: "fast" → "quick"`, with the other part when someone split the block. When a call fails,
  only its failed ops are listed, by number (`✗ op 2 · …`), then `Nothing was applied. The other 3
  ops were fine: send the call again with op 2 redone.` Before, the ops that would have applied
  were listed as done. An insert says when another AI's new block now comes right after it.
- **Moves are credited** on the blocks the last commit's order shows as moved, which can be others
  than the block the agent moved (a longest increasing subsequence picks them, `unmovedIds`); a
  block that is in order again, after another move or a deletion around it, has no change left.
  Before 0.7.0 such a move could be credited to nobody, so the person, and an AI's commit left it.
- **A call sent twice**, the same writing tool with the same arguments from the same chat within 5
  minutes, as an app retrying after a timeout, is answered with the first call's reply and a note,
  instead of being applied again (`LocalState.replies`, by a SHA-256 of the call, at most 20). Once a
  person took the chat's changes out, by Undo or by sending its commit back with taking out, the call
  is one to carry out again (`forgetCalls`, since 0.13.0). A commit has its own answer, 'Already
  committed as #157.', since the same message may commit new work; and in the cloud an AI asking again
  for the notebook it made within 5 minutes, with the same title and line, gets that notebook
  (`Library.create`).
- **Same-name sections.** An AI asking for a section whose title another section in that folder
  has (in any case) is told to write in it: `A section called "Pricing" is already in the top:
  pricing, made by Claude via claude.ai just now. Write in it with path: "pricing", or give the new
  one another title.` The person may name sections as they like.
- **Measured.** The call log records how many of a patch's ops were merged and refused for a clash
  (`CallRecord.merged`, `clashed`), and `quillipi calls` sums them per session and in total.
- No storage version changes (library 2, room 2): an older Quillipi never reads `.inklog/log/` or
  `replies`, so going back is possible, and a merge is always made against the exact version the
  agent read, found by its @hash, so a log that misses what an older Quillipi did can only refuse
  more, never merge wrongly.

### A person and an AI on one block (since 0.7.1)

Step M5 of Design: many AIs and people at once (the InkLog notebook). Before 0.7.1 the person's
save won a whole block both had changed, so an agent's edit that landed between the person's last
save and their next was lost without a trace; and agents were held off only for four seconds after
a save, not while the person typed. Like an order register where the owner writes over a
salesperson's line: the old line is now kept on a slip clipped to the page.

```
person types in ^p1 ── typing(^p1), at most every 2 s ──► engine: agents leave ^p1 alone until 4 s after
an edit gets in anyway (offline, the moment before the signal, a nap, another window)
        │
person's save ──► mergeEdits, against the version the person's words started from
                    ├─ different words ......... ✓ both kept, shown in the editor at once
                    ├─ the same words .......... the person's stay; the other is kept (a conflict)
                    ├─ person deleted, other changed .. stays deleted; the other's version kept
                    └─ other deleted, person changed .. the person's stays; the deletion noted
                  ──► the agent's chat is told in its next reply, from any tool
```

- **The typing signal.** While the person types, the editor sends `{type: 'typing', section,
  blocks}` on its live connection (`SectionSync.typing`), at most every 2 seconds for each block
  (`TYPING_SIGNAL_MS`); `touchedBlocks` in `editor/convert.ts` reads which blocks a transaction
  changed, before and after it, so deleting across blocks names them all. The drawing editor says
  the same of its drawing every second while it is open (FigureView, by `syncOf`). The
  engine keeps the time per block (`Engine.typingIn`) and refuses an agent's op on such a block
  until 4 seconds after the last signal or save, in M4's reply form: `✗ ^p1: Karan is typing in it
  now, so nothing changed. Try again in a few seconds, or edit other blocks.`, or for one op of
  several, `✗ op 2 · ^p1: Karan is typing in it now.` and `Nothing was applied. Send the call again
  in a few seconds, or now without op 2.` An insert after that block still works. The signal has
  no reply and changes nothing, so the cloud's room doesn't report to the library for it.
- **Merging a person's edit** (`mergeEdits`): changes to different blocks combine and new blocks
  keep their places, as `mergeBlocks` does; a block both changed is merged with `mergeBlock`
  (M4's three-way merge: words, lines, cells, ticks); where they changed the same words the
  person's version stays, a block the person deleted stays deleted, and a block the person changed
  stays even if the other deleted it. Each of those three is a clash, with the other's version.
  The engine runs it on every save; the editor runs the same function on every change from
  elsewhere (`rebase` in `core/after-save.ts`), so what the person sees is what the engine keeps.
- **Pins.** Where the editor kept the person's words over a change from elsewhere it couldn't
  merge, the block's version before that change is pinned, and every save sends the pins
  (`SaveMessage.from`). The engine merges a pinned block against that version instead of the
  save's base, so it sees the same clash and keeps the other version, even when the save's base
  already holds the other change, as after a change from elsewhere or a nap (a stale reply). A
  normal reply settles the pins the save carried and the blocks it changed: the engine merged them
  against everything it had when the save came in. A pin also goes once its block reads the same
  as the engine's. For this the cloud's room sends a save's reply the moment it is worked out,
  before it reports to the library, so news of a change made after a save never reaches the editor
  before the save's reply (`NotebookHost.editorMessage`); the laptop answers in the same turn.
- **Kept versions** (conflicts, `LocalState.conflicts`): the section and block, the block before it
  (where its clip goes when the block isn't in the page), what happened (`replaced`, `kept`,
  `deleted`), whose version it is (by maker key, from the change log's last entry for the block),
  when, the other version and the version both started from. A newer one from the same maker for
  the same block takes the older one's place; at most 100, each gone 30 days after it was made; the
  names of their makers are kept as long as they are. `RepoInfo.conflicts` lists them without their
  text; `GET conflict?id=` gives one in full and `POST conflict {id}` lets it go. Two windows of the
  person meet the same way: the later save wins the same words, and the earlier is kept.
- **In the app.** A paperclip in the margin, left of the change bar and under its ✦, orange for an
  agent's version (Karan chose it from previews, over a hollow bar and a badge). Its card shows the
  difference at once: red what only the page has, green what only the kept version has, then **Use
  <name>'s** (or Use this version, for a long name), **Merge** (`mergeBlockKeeping`: the other's
  changes where the person left those words alone, the person's where both changed them) and
  **Dismiss**; for a deleted block, **Put it back**, and for one the agent deleted, **Delete it**.
  Those change the page as the person's own edit, from the page as it is at the press, so Ctrl+Z
  undoes them, then let the version go. The bell rings for kept versions, in a notebook and on
  Home (`NotebookSummary.kept`), but not for one that someone else saved over (since 0.13.1): that has
  a letter in the Inbox, which opens at its paragraph.
- **Told to the agent** (`VisitRecord.heard`, `Engine.heardBy`), once, first among the notes of its
  chat's next reply from any tool, map included: `Karan's edit replaced yours in plan ^p1; your
  version is kept for Karan.`, `Karan deleted plan ^p1, which you had changed; …`, `Karan was
  editing plan ^p1, which you deleted, so it stays.`, `Karan undid your uncommitted changes to plan
  ^p1.` (the person put back blocks with its uncommitted changes as committed), `Karan rejected your
  changes held for review in plan ^p1.` and `Karan undid your commit #158; the undo isn't committed
  yet.` (`VisitRecord.commits` keeps each chat's last 20). 'Since you read' doesn't name those
  blocks again in the same reply.
- No storage version changes (library 2, room 2): an older Quillipi keeps local state's new fields
  as they are, so going back is possible (checked under `wrangler dev`: 0.7.1, then 0.7.0, which
  wrote and committed, then 0.7.1, which still had the kept version).

### Offline, and pages that go (since 0.7.2)

Found in M5's live check (Design: many AIs and people at once, in the InkLog notebook): on an
Android phone every word typed offline was lost, even one that clashed with nothing, with Undo
greyed out, because Android freed the installed app while Karan was in another app and opened the
page afresh when he came back, and unsaved words lived only in the page. On a laptop, the editor's
catch-up after reconnecting (fetch the section, then save) failed in Windows' network change and
nothing tried again. Like a salesperson keeping a carbon copy in the drawer while the line to head
office is down: if the desk is cleared, the copy is still in the drawer and goes out with the next
post.

```
type, line down ──► SectionDraft.keep: the page's unsaved words in local storage (every pause)
page goes ──► the words stay on the device
section opens ──► Drafts.toTakeBack ──► takeBack (core): merged like a change from elsewhere ──► saved
line back ──► SectionSync.catchUp: a save at once over the live connection; its answer brings the news
```

- **Kept on the device** (`apps/web/src/editor/drafts.ts`). `SectionSync` keeps a section's
  unsaved state in local storage after each pause of a quarter of a second in typing (before the
  save, which comes later and may wait on a dead connection), when a save goes out, and when it
  can't; it lets it go once the engine has
  everything the page shows. A draft holds the text the engine last confirmed (`order`, and in
  `base` only the blocks that differ from the page, since the rest are the page's), the page, the
  pins and when it was written, as `{format: 1, at, draft}` under
  `inklog:draft:<notebook>:<section>:<window>:<person>` (IDs encoded, so `:` only separates; the person
  since 0.14.0, by GitHub number, and none on a laptop). It is written again only when it changed. Drafts go after 30 days; when storage is full, those make room, and
  otherwise the words stay only in the page, as before. Without storage nothing is kept and
  nothing fails.
- **Per window.** Each window has an ID in session storage, which a page loaded again in the same
  tab keeps, and holds a Web Lock named `inklog:window:<id>` for as long as it lives. A duplicated
  tab copies session storage, so a window whose ID's lock is taken makes a new ID. When a section
  opens, the window takes back its own drafts and those of windows whose lock nobody holds (gone:
  closed, or thrown away by the phone), never an open window's, which saves its own words; a
  browser without Web Locks counts every other window as gone.
- **Taken back** (`takeBack` in `core/after-save.ts`; `openSection` in `SectionView.tsx`). Each
  draft, oldest first, is merged into the engine's text as it is now as `rebase` merges a change
  from elsewhere, with the draft's words as the person's, against the text the draft started from:
  everything the engine got meanwhile stays; where both changed the same words, the draft's stay
  and the block is pinned (the older pin when two drafts pinned one block), so the next save has
  the engine keep the other version under a paperclip, exactly as when the person was online. Two
  drafts of one section come only from two windows on one device that both went before saving;
  where they changed the same words, the newer stays. The editor opens on the merged text, the
  window keeps it at once as its own draft, the drafts taken back go, and it is saved; a line above
  the page says "Your unsaved words were kept on this device, and they’re back." (Dismiss), and the
  console says so too, with whether the browser had discarded the page (`document.wasDiscarded`),
  for a phone's inspector.
- **Catching up over the live connection** (`SectionSync.catchUp`). When the connection comes
  back, or the page comes back to the screen after a while away, every open section saves at once,
  even with nothing unsaved: a save names the version it is based on, so the engine merges and
  answers with everything that changed since (or, after a nap, a stale answer with its current
  text). It travels on the same ordered connection as all other news, so nothing older can arrive
  after it, which a fetched copy could. A save already on its way does the same, and is waited for.
- **A connection that stopped answering** (`Socket` and `Live` in `api.ts`). A save with no answer
  in 10 seconds (`SAVE_WAIT_MS`) gives up on its connection, even though the browser hasn't
  noticed, and opens a new one at once; so does the browser's `offline` event, and its `online`
  event, or the page coming back to the screen, tries a connection that isn't open now instead of
  waiting out the growing wait. Back on the screen after 5 seconds away (`AWAY_MS`) with the
  connection open, the page sends `back`, and the sections catch up, which also tests it. A
  connection given up on may still deliver; what it says is ignored. On the laptop the program
  stays reachable at `localhost` when the device goes offline, so the connection only opens again.
- **Calls tried until answered** (`untilAnswered` in `api.ts`): a call that fails without an
  answer, or gets none in 10 seconds (`TRY_MS`), is tried again after 0.5, 1, 2, 4, then every 8
  seconds; an answer, even an error, ends it, and so does the page no longer needing it. Used for
  the notebook's info after reconnecting (dropped when news on the live connection comes first),
  opening a section, the last commit the margin compares with, the History panel's changes, and a
  kept version's card and its buttons.
- No storage version changes (library 2, room 2), and the engine is unchanged: the catch-up is an
  ordinary save, and one with nothing new changes nothing (`Engine.update` returns early).

### Who is here, who wrote what, and undo one AI (since 0.7.3)

Step M6a of Design: many AIs and people at once (the InkLog notebook). With several AIs in one
notebook, each needs to see who else is at work, where, and who wrote what; the person needs to
take one AI's work back out, stop two AIs fighting over a paragraph, and cap a runaway agent. Like
the order register again: a board by the door says who is in the shop and at which shelf, every
line has initials and the last signature on it, one salesperson's lines can be torn out, a referee
tapes a line shut when two salespeople keep crossing each other out, and each salesperson may
write only so many slips an hour.

```
map ───────── you: Claude · visit v7k2
              here now: Karan typing in start-here (just now) · ChatGPT in plan (1m ago)
read ──────── ^p1 p @a1b2c3 …            uncommitted: ^p1 edited by ChatGPT 1m ago, you before
              who: true ─────────────── committed: #158 by ChatGPT 2h ago: ^p1 ^p4 · #120 by Karan …
changes ───── grouped by who: ChatGPT (#158, uncommitted): … · Karan (uncommitted): … · you (#159): …
an AI's revert of another's change, twice in 10 min ── the block held for AIs for 10 min (⏸, bell)
60 writing calls a minute, 2,000 blocks an hour per app ── then refused, saying when to try again
```

- **Here now** (`Engine.hereNow`). Each chat's visit record keeps the section its last call named
  (`VisitRecord.where`, from map's `read`, read's and patch's paths and commit's `sections`, set by
  `runTool`) and the name its app went by (`name`, so an AI that only read is named, not shown by
  its connection). map's header has one line after `you:` and the notes of what the person did:
  other chats that called in the last 5 minutes, with where, and the person while they typed or
  saved in the last 5 minutes (`personHere`, from the typing signal and saves; in memory, so a nap
  forgets it), the latest first, at most six and then "and 2 more". A visit map handed out that
  nobody passed back isn't at work, nor is an app's shared visit v0 whose last call was the map that
  handed a new chat its visit (`VisitRecord.handed`, cleared by its next call). A patch's reply ends
  with the same line, only for the sections it edited, when it applied.
- **Who changed what** (`uncommittedLine`, `blameLine`, `blame`). read ends each section, and each
  section map's `read` reads, with its uncommitted blocks in the section's order, the deleted last:
  what happened (edited, new, deleted, moved), the last maker as the reader reads it (you, your
  other chat v9pq, or a name), when (from the change log; a move isn't in it, so it has no time),
  the earlier makers ("you before"), and "held for Karan's review". `read`'s `who: true` adds who
  last committed each block that is in the last commit, grouped by commit, newest first: `blame`
  follows the section's file back through history, and through moves (`fileAt` finds its file by
  the ID in its front matter), reading only the commits that changed it or one of its drawings
  (whose shapes live in `canvas/<id>.json`), at most 500 back, and keeps the answer until the next
  commit (20 sections). A block further back is "earlier"; a commit of the chat's own is "you".
- **changes, grouped by who** (`changesText` in `agent.ts`, `Engine.changedBy`). The same block
  diff as before, from a commit to now, each change put under whoever made it last: the last maker
  of an uncommitted change, else the newest commit after `from` that changed it, found by reading
  only the files each commit changed (`commitChanges`), at most 50 commits back ("#120 or earlier"
  past that). A section moved to another folder goes under who moved it: the arrangement's last
  maker while it is uncommitted, else the commit. Others come first, in the order they appear, and
  the chat itself last, as "you"; the commit is named by number, a last visit's too.
- **Undo one AI** (`Engine.undoAiPlan`, `undoAi`; the editor's `GET undo-ai?name=` and `POST
  undo-ai {name}`; since 0.8.0 `?person=` and `{person}` take one person's words out the same
  way). The AI is named as the app shows it, so every chat of its app goes together
  (`keysNamed`). For each uncommitted change it made that isn't held for review: a block only it
  changed goes back as committed (`stagedBlocks` from the blocks now to the last commit's): edited back, added gone, deleted back where it was, moved back. Where others
  changed the block too, its own changes come out one by one, newest first, each a three-way merge
  (`mergeBlock`) against its versions before and after, which the change log keeps; a deletion of
  its is put back as it was. The block stays as it is, and the card says why, when someone changed
  the same words (`same-words`), it made the block and others wrote in it after (`made-by-it`),
  someone else deleted it after (`deleted-by-other`), it only moved it (`moved`), or the version
  from before its change isn't kept any more (`not-kept`, as for work from before 0.7.0). A block
  someone else added since the last commit and it deleted has no pending change, so it is found in
  the change log: its last entry a deletion by this AI after the last commit was asked for
  (`LocalState.committedN`, the change count then, set by every commit), with earlier entries by
  others; it comes back with its version, after the block before it then, and its other makers. A
  section it made with nothing else in it goes. The folders and order go back to the last commit's
  when it alone changed them (`undoArrangement` from the last commit, and the moves it made aren't
  told as the person's). Everything is the person's change: the blocks that still differ from the
  last commit have the person among their makers, so the person commits them, and the AI isn't
  among them any more, so it isn't credited for words that are gone. Its chats are told once:
  `Karan undid your uncommitted changes to plan ^p1.` (or "to marketing", or "to the folders and
  order"). The plan (`UndoPlan`, `UndoLine` in core's protocol) says what happens to each block;
  the app's `undo.ts` words it, and the card is worked out again when the changes do.
- **The edit-war guard** (`watchReverts`, `hold`). When an AI's change to a block makes it exactly
  what it was before the change just before it, by another chat (its @hash after is that change's
  @hash before, in the change log), it is a revert (`LocalState.reverts`, kept 10 minutes, at most
  100). The second revert between the same two chats on one block within 10 minutes of the first
  holds the block for every AI for 10 minutes (`LocalState.holds`, at most 50; `RepoInfo.holds`
  while they last, with both AIs' names). An AI's op on a held block is refused op by op, as the
  typing guard's are: `✗ ^p1: held for AIs for 9 more minutes, since you and ChatGPT kept undoing
  each other in it…`, then `Send the call again without op 2.`; an insert after it still works, and
  the person can edit it. Both chats are told once while the hold lasts (`Heard.what: 'held'`). Two
  chats of one app count as two, and are named "two chats of Codex". The call log counts the holds a
  call started (`CallRecord.frozen`, which `quillipi calls` sums). The very same call sent again
  within 5 minutes is still taken for an app's retry, as since 0.7.0.
- **Limits per AI app** (`useWriting`, `useBlocks`). Every writing call (patch, commit, organize)
  first counts against its app, all its chats together: at most 60 in a minute and 2,000 changed
  blocks in an hour per notebook; past either, the call is refused before it runs, saying when to
  try again (`Try again in 39 seconds.`). Kept in local state (`LocalState.usage`: the last minute's
  call times and the last hour's blocks per minute, per app at work), so a cloud room's nap doesn't
  reset them. The person and reading are never limited; new notebooks stay at 20 a day.
- **In the app.** History's Now gives an AI's row a ··· menu (`MenuButton`, as the Agents page's
  rows) with Undo <name>'s changes…, which opens the card under the row: one line per block, "<name>
  is told in its next reply.", Keep and Undo; the panel then says what was done (`undoneNote`).
  "chat idle · 2h" replaces "still working here" once every change in the row is from a chat quiet
  for 30 minutes (`PendingChange.idle`, from the chat's last call, or its last change). The margin
  draws a ⏸ beside a held paragraph, stacked with the clips, saying on pointing "Held for AIs until
  14:32: Claude and ChatGPT kept undoing each other here. You can edit it." (`holdSentence`); a tap
  opens the same in a card, the time in its title (`holdWords`). The bell says so too, in the
  notebook and on Home (`NotebookSummary.holds`); both draw again when a hold ends. The Delete
  dialog warns when AIs have uncommitted work in the section or folder.
- **Moves told.** Who last moved each section is kept until the arrangement is committed
  (`LocalState.moves`, a week at most): when someone else moves it after an AI did, that AI's chat
  is told in its next reply, `ChatGPT moved pricing after you moved it; it is in research/ now.`
- No storage version changes (library 2, room 2): an older Quillipi keeps local state's new fields
  as they are, so going back is possible (checked under `wrangler dev`: 0.7.3 held a block, then
  0.7.2 opened the same state, wrote and committed, then 0.7.3 still had the hold).

### People in the engine (since 0.8.0)

Step T1 of Design: Teams (the InkLog notebook). Until 0.8.0 the engine knew "the person": one owner,
whose changes were all `person`. Teams bring several people to one notebook, so every change, commit,
kept version and undo now belongs to a person by their GitHub number, or to an AI working for one.
With one person nothing looks or works differently. Like the order register again: every staff member
now initials their own lines, and every salesperson's stamp also names the staff member they work for.

```
a person at work ── {kind: 'person', person: {id, login, name, email}} ── maker key person:<GitHub number>
an AI at work ───── {kind: 'agent', agent, connection, visit, person} ─── maker key ai:<connection>#<visit>,
                                                                           its person in aiPeople
nobody named ────── the notebook's own person: a laptop's one person (plain `person`), or the cloud's owner
```

- **Who is who.** core's `Person` has `id` (the GitHub account's number) and `login` where they are
  known. A `PersonActor` is `{kind: 'person', person?}`, the notebook's own person when it names
  nobody; an `AgentActor` has `person`, whom it works for. `Engine.fromStore(store, name, {owner})`
  takes the own person from the host: the cloud passes the Quillipi's owner with their number
  (`ownerOf` in `notebook-object.ts`), and a laptop passes nothing, so the folder's Git settings name
  them. A person's maker key is `person:<number>`; plain `person` stays for a laptop's one person.
  Local state keeps each person's name, email and username (`people`) and the person each AI app
  works for (`aiPeople`), for as long as anything still names them.
- **Every person's act names them.** `save`, `typingIn`, `commit`, `setIncluded`, `approve`,
  `sendBack` (since 0.13.0; `approveHeld` and `rejectHeld` before), `undoCommit`, `undoAi`, `undoPerson`, `deleteSection`, `deleteFolder`,
  `setInstructions`, `setDetails`, `personVisit` and `dismissConflict` take the person (`by`), the own
  person when it is left out; `organize` and `createSection` take a `PersonActor`. EditorApi's
  `call(call, by)` and `receive(text, from, by)` require it, so a host can't forget: the laptop passes
  `engine.owner`, and a cloud room whoever the Worker says signed in.
- **Commits per person** (TD10). `pending(viewer)` ticks, by default, the changes whose every maker
  is the viewer or one of their AIs (`theirsAlone`), and not an AI's work of the last 2 minutes; a
  change someone else made, alone or with them, starts unticked, and ticking it (`setIncluded`) takes
  it in. What each person left out and ticked is kept per person (`leftOut`, `tickedBy`); someone
  else's change to a change ends a tick on it, since the tick was for the version seen. A commit's
  Git author is the person who committed, or for an AI's commit (and an AI's held commit once it is
  approved) the person the AI works for (`Committer.author`). Every other person whose work it holds,
  their own or their AIs', gets a `Co-authored-by: Name <email>` trailer after the InkLog ones
  (`core/credit.ts`), which GitHub shows; `CommitSummary.coAuthors` names them, and the AIs' history
  says `Karan with Priya (ChatGPT)`. The History panel shows the lines in the message, as for any
  commit with them, until it shows a commit's people itself (Teams' screens). An AI still commits
  only blocks no person also changed, and its reply names the people it left a change for.
- **Kept versions per person.** When a save meets someone else's change to the same words, an AI's
  version is kept for the person whose save it was, as since 0.7.1, and a person's for that person,
  whose words the later save replaced (TD10; `ConflictRecord.for` and `savedBy`). Two windows of one
  person are one person. `conflicts(viewer)`, `conflict(id, viewer)` and `dismissConflict(id, by)` see
  only the viewer's own. An AI whose version was replaced is told who replaced it.
- **Undo per person.** Every undo, rejection, approval and Undo this commit is the named person's
  change, credited to them, and the AIs whose work it took out are told that person's name
  (`Heard.by`). `undoPersonPlan(id)` and `undoPerson(id, by)` take one person's own words out, as
  `undoAi` does an AI's (the editor's `GET undo-ai?person=` and `POST undo-ai {person}`).
- **Typing and 'here now' per person.** The typing guard keeps who typed in each block, so an AI is
  told `✗ ^p1: Priya is typing in it now`, and `here now` lists each person typing, the latest first.
- **The AI instructions' makers** (`LocalState.instructions`) are kept as a block's are, so their
  change goes with the person who made it, and credits them.
- **Each person sees their own notebook.** `info(viewer)` has the viewer as `person`, their ticks in
  `pending` and their kept versions in `conflicts`. `EditorApi.listen` gives each update as a function
  of the viewer (`Update`), so a host sends every open editor its own person's info, worked out once
  per person.
- **In the cloud.** The library keeps the people (`people`: GitHub number, username, name, email,
  when first kept), the owner first, from Quillipi's settings (`keepOwner`, at every open and when
  the setup is done). The door's `access` gives an AI's actor its person. The app's notebook calls ask
  the library who is signed in, in the call that checks the notebook exists (`personFor`), and the
  Worker passes the person to the room in the header `quillipi-person`, which it sets itself whatever
  the browser sent (`withPerson` in `editor-door.ts`); a room answers no call without it (403). Each
  live connection keeps its person in its WebSocket attachment, which survives a nap, and is tagged
  `person:<number>`, so one person's connections can be found; one without a person, which only a
  release before 0.8.0 could have opened, is closed, and the editor opens another.
- **The upgrade** (`upgradeState`; rooms are storage 3). When a notebook opens, what its one person
  left out, ticked and last visited under 0.7.4's names (`excluded`, `ticked`, `visited`) becomes
  theirs by maker key; and where the host knows the own person's number (the cloud), every plain
  `person` becomes `person:<number>`, in local state (makers, the arrangement's and the instructions',
  kept versions, moves, what chats are told) and in the change log (`ChangeLog.renameMaker`). It runs
  at every open and changes nothing a second time. A laptop keeps plain `person`.

### Organizations and spaces (since 0.9.0)

Step T2a of Design: Teams (the InkLog notebook). A notebook belongs to a person, as their own, or to
an organization, whose members share it. Like the order register's shop taking on company accounts:
each company gets a cabinet of its own (an organization), its registers (notebooks) go in it, and a
staff member sees the cabinets they hold a card for. T2a builds the cabinets; only the owner can sign
in yet, so every organization holds just them. T2b brings the people (People join, below).

```
a notebook ── room (permanent, unique in the Quillipi) ── its Durable Object, its GitHub repo, its card's key
           ── space: { person: <GitHub number> } or { org: <permanent ID> }
           ── name, unique in its space ── its address: `inklog` (yours), `acme/roadmap` (an organization's)

app      /n/inklog · /o/acme · /o/acme/settings · /o/acme/n/roadmap/s/plan
calls    /api/n/inklog/… · /api/o/acme/n/roadmap/… ──► library.openFor(person, address) ──► the room, as /api/n/<room>/…
AIs      notebook: "acme/roadmap" ──► library.route(name, …, caller) ──► only the caller's person's notebooks
```

- **Rooms, names and addresses** (`core/spaces.ts`). A notebook's room never changes: it is its
  Durable Object's name, its GitHub repo's name and its card's key. Its name is unique in its space;
  a card from before 0.9.0 is the owner's own, named by its room, which the library writes into it
  when it opens (`fillSpaces`, once, idempotent). A new notebook's room is its name for the owner's
  own notebooks, as before, and the organization's address and its name in one (`acme-roadmap`),
  counting -2, -3 across the Quillipi from the title's plain name; anyone else's own (T2b) gets
  their username first. Its address is its name among a person's own, and the organization's
  address and its name in one (`notebookAddress`).
- **Organizations** (`apps/cloud/src/orgs.ts`, in the library's database): `orgs` (permanent ID,
  address, name, colour, its maker, its plan as JSON), `members` (organization, person, role,
  joined), `old_slugs` (an address an organization gave up, its own for 90 days) and `audit` (every
  organization's log, by space, 90 days and at most 100,000 entries each, 5,000 before 0.14.0). Making one makes its maker
  its Owner and starts the Teams plan on early access (`TEAMS_PRICE` $29, 10 members, 10 guests),
  which the code asks about, never a payment provider (TD16). Only Owners and Admins change it; only
  Owners delete it, with its name typed, and in T2a only when it holds no notebooks, archived ones
  included; deleting one with notebooks, with 30 days to undo it, is T3's. To anyone not in it, an
  organization doesn't exist: every refusal says 'No such organization.'
- **Who sees what** (`library.ts`, `canSee`): a person's own notebooks, and those of every
  organization they are in as Owner, Admin or Member; a guest sees only notebooks shared with them,
  which T3 brings. Nobody sees another person's own notebooks, Owners included. Every answer holds
  only what the person may see: Home (`cardsFor`, `orgsOf`), a notebook's calls (`openFor`, which
  also finds a notebook by its room, for links from before it moved), the door (`route` and
  `directory` filter by the caller's person; an unknown or unseen name lists only theirs), and
  Home's live connection (`messageFor`, per person: a card they may see, with its address; a card
  that moved out of their sight, as removed; an organization as they see it; the first AI to the
  owner). The Worker tells the library whose live connection it is, as it tells a room (the header
  `quillipi-person`); the connection keeps its person through a nap.
- **Moving** (`library.move`): only the card's space and name change, so the room, history, repo
  and what AIs may do with it stay. The person must manage it where it is (their own, or as the
  organization's Owner or Admin) and be able to make notebooks where it goes. Both organizations'
  audit logs say so, and Home's connections of those who no longer see it are told it went. A name
  from before still reaches it: by its room, or through an address its organization gave up; the
  door then begins its reply with `Note: "pricing" is now called "acme/pricing". Pass notebook:
  "acme/pricing" from now on.` (`Route.renamed`).
- **AIs** (`door.ts`): `create_notebook` takes `in`, an organization's address, to make the
  notebook there (`spaceFor`); its reply names the address. `map` and the instructions list
  notebooks by their addresses (`Directory`'s `name` and `defaultName`; the room's `RoomContext.name`
  says which one map is in). The room's first commit is made as the person who made the notebook, or
  whom the AI works for (`NewNotebookDetails.by`).
- **The app.** The router reads `/o/<org>`, `/o/<org>/settings` and `/o/<org>/n/<name>…`, and a
  notebook's route `id` is its address, so every page inside a notebook works unchanged. The space
  you are in follows the address; Agents, which spans every space, keeps the last one. The space
  switcher sits at the top of the rail (on a phone, the space's name on Home's band opens it as a
  sheet); Home, the panel and New notebook follow the space; an organization's Home has its band in
  its colour; its Settings have General, Plan and Audit log. These screens were chosen from previews
  on 2026-12-12.
- **No storage raise.** The library stays at 2 and rooms at 3: the new tables and the cards' new
  fields are ones 0.8.2 never reads. Going back to 0.8.2, organizations' notebooks show as the
  owner's, by their rooms, which they are while only the owner can be in one. T2b raises the
  library to 3, when other people's own notebooks and invites appear, which 0.8.2 would show to the
  owner.

### People join (since 0.9.1)

Step T2b of Design: Teams. The shop's company accounts get staff cards: an Owner or Admin writes a
card for one named person (an invite by GitHub username) or leaves visitor passes at the desk (the
invite link, Members only). The person shows it at the door with their own ID (GitHub), and from
then on the desk checks their card at every visit, so a card taken back stops working at once.

```
who may come in (library.standing)    owner    always (and everyone, before the owner is known)
                                      member   in an organization here: its notebooks and their own
                                      invited  an invite waits for them: the invite pages, nothing else
                                      none     refused, saying why
each app request   cookie (who, issued) ──► library.session(person, issued, address?) ──► standing, ended?, the notebook there
each AI call       grant or key (its person) ──► library.access ──► the same standing, before any room
```

- **Invites** (`orgs.ts`, the library's `invites` table). An invite by username is for one GitHub
  account, by its number, with the username and name GitHub gave; it makes a Member or an Admin.
  The invite link is one per organization and makes only Members. Each lasts 7 days
  (`INVITE_DAYS`); inviting someone again renews theirs; at most 10 at once
  (`MAX_INVITES_AT_ONCE`). Only Owners and Admins invite, and an organization's people plus those
  invited stay within its plan (`TEAMS_MEMBERS`, 10), checked when inviting and again when joining.
  The Worker looks a username up on GitHub (`GitHubApp.user`, with the App's installation token,
  else without a key) only after the library says the caller may invite there.
- **Links are signed, not stored** (`invite.ts`): `/invite/<id>.<signature>`, the signature being
  HMAC-SHA-256, keyed by `invite:` and `SESSION_SECRET`, of `quillipi invite`, the ID and the
  invite's version, in base64url. Nothing secret is kept; Reset raises the version, so every copy
  of the old link stops at once, and whoever joined with it stays. An ended, used, reset or
  made-up link answers 410 with the same page. A link by username works only for its account.
- **The invite pages** (`invite.ts`, `invitePage` in `pages.ts`): who invited you, to which
  organization, as what, for which account, and never a notebook's name. Not signed in, Continue
  with GitHub posts to `/signin` with the account as GitHub's hint and the invite as `next`; signed
  in, Join or Not now are forms posted with Quillipi's own `Origin`. The page's
  `Content-Security-Policy` allows GitHub's avatars and a form that ends at GitHub. `/invite` lists
  the invites waiting for the signed-in person, or opens the only one.
- **The GitHub App must be public** (since 0.9.2). GitHub lets only the members of the account
  that owns a private App sign in to it, and answers anyone else with its 404, so new copies make
  it public, and the owner of an older one sees, on People and in the Invite dialog, a notice
  linking to the App's Advanced settings (`OrgPeople.githubApp`). Quillipi learns the App's slug
  and owner from `GET /app` and asks `GET /apps/{slug}` without a key, which GitHub answers only
  for public Apps (`GitHubApp.visibility`); the answer is kept in the library, asked again after a
  minute while private and a day once public, and nothing is said when GitHub can't be asked.
- **Who signs in.** The browser's sign-in (`app-sign-in.ts`) lets in the owner, people in an
  organization, those an invite waits for (sent to `/invite`) and anyone coming back from a valid
  invite link (`inviteLetsIn`); anyone else gets a page saying whose Quillipi it is. An AI's sign-in
  (`sign-in.ts`) lets in the owner and people in an organization; someone only invited is told to
  join first. GitHub's account hint is the owner's username only while nobody else can come in
  (`alone`). Each sign-in keeps the person as GitHub names them (`keepPerson`): their profile's
  name or username, and the no-reply email `<number>+<username>@users.noreply.github.com` their
  commits carry; the owner's name and email stay those of Quillipi's settings.
- **Sessions that end at once.** The cookie is still the session, so nothing is written per
  sign-in, but every app request asks the library once (`session`, which also finds the notebook a
  call is for, so it costs no extra trip). Sign out everywhere (`POST /signout` with `everywhere`)
  records `people.signed_out`, which ends every session issued at or before it; the cookie keeps
  `issued` through its renewals (`renewed`). A session that ended answers 401 and someone let in
  no more 403 with `gone`, both clearing the cookie; someone only invited gets 403 with
  `invite`, which sends them to their invite. `people.active` notes the last use, at most
  hourly, for People's 'Active 2h ago'. A session that ended, or of someone let in no more, counts
  as a stranger's for the sign-in limits.
- **Live connections closed on purpose.** Home's and the notebooks' WebSockets are tagged with
  their person (`person:<number>`); signing out everywhere closes them with 4401
  (`CLOSE_SIGNED_OUT`), losing access with 4403 (`CLOSE_NO_ACCESS`), each with its reason, cut
  to fit the 123 bytes a close frame allows (`closeReason`). The app stops reconnecting on those
  codes and says why, with any words this device kept that the notebook never got, to copy
  (`unsavedWords`).
- **People and roles** (`setRole`, `remove`, `leave`): Owner, Admin and Member (Guests come with
  T3's sharing). Owners and Admins change roles and remove people; only an Owner changes who the
  Owners are or removes one; the last Owner stays one and can't leave. Leaving or removal is noted
  in `departures` for 90 days, so the app and AIs say why a notebook went out of reach. An
  organization with other people in it can't be deleted yet; deleting one with 30 days to undo it
  is T3's.
- **At once for their AIs and pages** (`afterLeaving`): the library's `member` change tells Home's
  connections (theirs drops the organization and its cards), the organization's rooms close the
  person's sockets (`NotebookObject.closeFor`), and their AIs are refused at their next call: the
  door checks the person's standing before any room (`admit`, which answers `{ refused }` with
  the reason, since 0.10.2: an error thrown from a Durable Object reaches the Worker as a plain
  `Error`, its class lost, so the door can't tell a refusal by `instanceof`), and `route` says
  "Priya Shah was removed from Acme, so its notebooks are out of reach." Out of every
  organization, every room of theirs closes and they can't come in at all, and the door answers
  their AIs `401`, `invalid_token`, with why.
- **Each person's own.** The AI instructions for every notebook, the default notebook, the last
  visit, the log of changes to what their AIs may do and the connections' 'first AI' note are kept
  per person (`instructions.person`, `defaults`, `visits` by number, `rights.person`); new notebooks
  are counted per person a day (`made_by`: 20 each, `NEW_NOTEBOOKS_PER_DAY`, and 100 for everyone,
  `NEW_NOTEBOOKS_PER_DAY_IN_ALL`). Only the owner makes organizations, and only the owner sees
  Quillipi's settings, its updates and the Get started card.
- **Home's news** (`peopleNews`): who joined or left the organizations a person manages since
  their last visit, from the audit logs, never themselves. The band on an organization's Home shows
  up to four faces, from GitHub's avatars by number.
- **A moved notebook's old address** (`old_names`, from T2a's live check): a move keeps the name it
  left, in its space, for 90 days; the door finds it there after a notebook's own names and titles
  and says its new address (`renamed`), and a notebook call answers with `quillipi-address`, which
  the app follows, taking along the words the device kept under the old address (`moveDrafts`).
  Making or moving a notebook to that name takes it over.
- **`map` tells each change once** (from T2a's live check): a chat's visit keeps the change count
  it had seen (`VisitRecord.seenN`), and 'since your last visit' leaves out the blocks whose latest
  change in the change log is at or before it. Before, it counted from the last commit the chat
  saw, so uncommitted work was told again on every map. Blocks moved within a section, which the log
  doesn't record, are always told.
- **Storage 3 for the library** (`LIBRARY_STORAGE`): 0.9.0 would show other people's own notebooks
  and invites to the owner, and read the per-person rows as the owner's, so it must not open a
  library 0.9.1 saved. On its first open at 3, `claimForOwner` gives the owner's rows (instructions,
  the Agents page's log), the default notebook and the last visit, which were kept by username, to
  the owner's number. Rooms stay at 3.
- **The screens** were chosen from previews on 2026-12-12: People as a tab in an organization's
  Settings with faces on its band; Invite with usernames first and the link below; the invite page
  saying who, where and which account joins; and after joining, the organization's Home with
  Connect your AI on top.

### Who may do what in a notebook (since 0.10.0)

Step T3a of Design: Teams. Each notebook is a room in the shop, and every staff card now says how
far its holder may go in each room: look, write, sign off other people's work, or hold the keys.
The desk stamps the card at the door, and the room itself checks the stamp before anything
happens, so a card changed at the desk is honoured in every room at once.

```
level         may                                                          (core/access.ts)
Can view      read it and its history                                      read
Can edit      write; commit their own work and work they wrote with others write
Can review    also commit, approve or undo anyone's work                   review
Full access   also its title, line, colour and AI instructions, who can   manage
              see it, moving and archiving

your level (levelIn)   your own notebook, or its organization's Owner or Admin      Full access
                       a Member: the higher of what everyone gets (members) and your own level
                       a Guest (since 0.10.2): your own level only, at most Can review
                       anyone else: none, as if it didn't exist
each app call   library.openFor ──► level ──► Worker stamps quillipi-level ──► the room checks it (EditorApi)
each AI call    library.route ──► the AI's mode, capped at its person's level (aiModeIn) ──► the door
a change        library ──► rooms.access(room, person, level) ──► open pages hear their new level, or close
```

- **The levels** (`access.ts`): `can(level, action)` for the four actions, `levelIn` for a
  person's level from their role, what everyone in the organization gets in that notebook
  (`MembersGet`: Can edit, Can view or No access; `edit` for every notebook from before) and
  their own level (`grants`, a row per room and person in the library). `whyNot` says why in one
  sentence, which the app and AIs show as it is.
- **Where it is decided.** The library works out the level wherever it lets someone in: `openFor`
  for the app's calls and pages, `route` for an AI's tools, `cardsFor` for Home. The Worker sends
  the level to the room in `quillipi-level` with `quillipi-person` (`withPerson`); a request with no
  valid level is treated as Can view (`levelFrom`). The laptop sends none, and its one person may
  do everything.
- **The room checks every call** (`EditorApi`, `EDITOR_CALLS`): reading needs Can view, writing Can edit,
  the notebook's title, line, colour and AI instructions Full access. Above the level it answers
  403 with `denied` and the sentence; a live save is answered with an error that says `denied`,
  and typing is ignored. A refused call changes nothing. The engine keeps its own guard on ticking:
  `setIncluded` refuses someone else's work to anyone who can't review, whoever calls it.
- **Your own work, and work you wrote with others.** A change whose makers include you or one of
  your AIs is yours to tick and commit with Can edit (`pending(viewer, review)`: `others` marks a
  change made only by others); with Can review, anyone's. Undoing an AI's changes needs every AI
  of that name to be yours (`aiIsTheirs`), since two people's AIs can share a name until T4 names
  them with their person; the app hears which AIs those are (`yourAis`). Answering your own AI's
  waiting commit needs Can edit, unless the notebook's review rule asks for a reviewer (since 0.13.0);
  anyone else's, Can review (`mayAnswer`, Review below).
  Undoing a commit makes the undo your own uncommitted work, so it needs Can edit.
- **An AI never does more than its person** (`aiModeIn`): with Can view its mode drops to read,
  and its `you:` line and every refusal say so: "read only, since Priya can only view this
  notebook". Its person's level is worked out on every call, so a change reaches it at its next.
- **At once** (`accessChanged`, `tellRooms`): changing what everyone gets, someone's own level,
  someone's role, a move or someone leaving tells the notebook's room each person whose level
  changed (`rooms.access`). The room updates each open page's level (kept on its WebSocket,
  `Attachment.level`) and sends it fresh info, or closes it with 4403 and the reason when they
  can't see it any more. Home's connections hear the card change, or that it went (`lost`), and
  only those who could see it hear its name.
- **Share and Settings** (`accessList`, `setMembers`, `grant`, `setRules`; `/api/notebooks/:room/access`
  and `/api/orgs/:id/rules`): everyone who can see a notebook may see who else can; only someone
  with Full access changes it, and only for a notebook in an organization: a notebook of your own
  is yours alone. A person must be in the organization to be given a level; Owners and Admins
  have Full access by their role and get none of their own. A Member who makes a notebook in an
  organization, or moves one in, gets Full access to it (`makerGetsFull`). Moving a notebook
  drops every level of its own and takes what everyone gets from the new organization's rules.
- **The Members' rules** (`OrgRules`, `orgs.rules`): whether Members make notebooks (on), whether
  they invite people (off: when on, they invite by username, as Members, and see and cancel their
  own invites), and what everyone gets in new notebooks (Can edit). Its Owners and Admins change
  them in Settings → Notebooks and People. Every change to them, to what everyone gets in a
  notebook, to someone's own level, and archiving, goes in the audit log.
- **The app shows only what you may use** (`info.level`, `card.access`; `levels.ts`,
  `useLevel` and `useCan` in `store.ts`): someone who can only view sees the page with a calm line
  above it in place of the editor's tools, naming who can give them edit access; no New, no
  dragging in the tree, and History to read. Share is a button in the notebook's tab bar, and on a
  phone at the end of the list of open sections (since 0.13.0, as others' faces left the section's
  name no room); a notebook's Settings (General, Access, AI instructions, Backup) and Move to… and
  Archive are for Full access; View on GitHub is for the owner of this Quillipi, whose organization
  holds the repos. A save refused because a level dropped keeps the words on the device, says so with
  Copy, and sends them if edit access comes back.
- **Storage 4 for the library** (`LIBRARY_STORAGE`): 0.9.2 knows nothing of levels and would show
  a notebook with No access to everyone in its organization, so it must not open a library 0.10.0
  saved. The upgrade adds the `grants` table and the organizations' `rules` column; every notebook
  keeps what it gave before (everyone in its organization can edit). Rooms stay at 3: a level is
  never kept in a room, only sent with each request.
- **The screens** were chosen from previews on 2026-12-14: Share as a button in the notebook's tab
  bar that opens a dialog (a sheet from the bottom on phones); a calm line above a page you can
  only view, with the editing tools hidden; and a Settings page for each notebook, with tabs.

### Guests (since 0.10.2)

Step T3b of Design: Teams. A staff card came only with a job at the company; now there is a
visitor's badge too. Someone with Full access writes a guest's GitHub name on one register; the
badge waits at the front desk for that account, and opens only the registers named on it: no staff
list, no other registers, no desk of their own. When the last register on it is taken back, the
badge stops working and the visitor leaves.

```
Share: "@sana-k", Can edit ──► library.mayShareWithGuestsIn (Full access, and may invite people)
                            ──► GitHub: who is @sana-k? (only after that check)
                            ──► in Acme already? a level of their own there, as before (grant)
                                else orgs.inviteGuest: a Guest's invite for that account,
                                     holding { room, level } for each notebook shared with them
the invite page ──► signed in as @sana-k? names the notebook and level : says only who and where
Join ──► member as Guest + a grant per notebook still in Acme, in one transaction ──► opens it
the last grant taken back, or its notebook moved out ──► dropIdleGuests ──► guestOut: no longer in Acme
```

- **Invites** (`orgs.ts`): a Guest's invite is a person's invite with role `guest` and a list of
  notebooks (`invites.notebooks`, JSON `[{room, level}]`). Sharing another notebook with the same
  account before they join adds it to the same invite and renews it for 7 more days; sharing one
  again changes its level; `unshareInvite` takes one off, and the invite goes with the last. A
  username already invited as a Member or Admin is shared notebooks once they join. Only a
  username makes a Guest: the invite link still only makes Members, and joining with it carries
  over the notebooks of a Guest's invite waiting for that account (`personInvite`).
- **Places**: during early access an organization has room for 10 people and, apart from them,
  10 Guests (`TEAMS_GUESTS`), each count including the invites waiting for it: `seats` counts
  people and Members' and Admins' invites, `guestPlaces` Guests and Guests' invites. Before 0.10.2
  `seats` counted every person's invite, when none was a Guest's.
- **Levels** (`access.ts`): `levelIn` gives a Guest their own level only, never above
  `GUEST_MOST` (Can review), whatever is kept; `grant` and `shareWith` refuse Full access for a
  Guest; `mayShareWithGuests(level, role, rules)` is Full access plus the right to invite people
  there (Owners and Admins, and Members while their rules let them invite).
- **What a Guest reaches**: their cards, routes and directory come from `levelsOf` as everyone's
  do, so only their notebooks show, to the app and to their AIs. `orgPeople` refuses them; Share
  shows them the people of their notebooks. `guestOnly(person)` is someone in organizations only as
  a Guest, and not the owner: they make no notebooks of their own (`mayMakeIn`), and the session
  says so (`SessionCheck.guest`, `Me.guest`), so the app takes them from `/` to the first
  organization that shared with them and shows them no New notebook.
- **Leaving with nothing** (`dropIdleGuests`, `guestOut`): after a level is taken back in Share,
  or a notebook moves out, every Guest of that organization with no grant left in its notebooks is
  no longer in it, as if removed (`departures`, 90 days), with `afterLeaving`'s effects at once:
  their pages close saying why, their AIs are refused, and out of every organization they can't
  come in at all. The audit log's `guest out` names who left them so.
- **Roles both ways** (`setRole`): a Guest becomes a Member, or more, while a person's place is
  free; a Member becomes a Guest while a guest place is, keeping only the notebooks shared with
  them by name, Full access lowered to Can review (each in the audit log), and refused when they
  have none. Nobody makes themselves a Guest.
- **People** (`orgPeople`): each Guest with the notebooks shared with them (`sharedWith`), and each
  Guest's invite with its notebooks (`invitedTo`), both only among the notebooks the person
  looking may see, so no name leaks to a Member a notebook is kept from.
- **Moving out of an organization** is for its Owners and Admins (`move`): since 0.10.0 Full access
  alone let a Member move an organization's notebook into their own notebooks, where nobody else in
  it could see it.
- **The screens** were chosen from previews on 2026-12-16: Share's one box ('Add from Acme, or a
  GitHub username…', a combobox whose list matches people as you type and offers 'Invite @… as a
  Guest' for a username nobody here has; `AddBox` in `dialogs/Share.tsx`), with Guests' invites in
  its list (Copy link, Cancel, their level once they join); a Guest's view of an organization's
  Home (`GuestBand`: only their notebooks, each with their level, Leave in its ···); and a Guests
  card in People, with Make a Member and Make a Guest in the role menus.
- **Storage 5 for the library** (`LIBRARY_STORAGE`): 0.10.1 would read a Guest's invite as a
  Member's (its `inviteOf` took any role but Admin as Member), so whoever joined with it would see
  every notebook open to Members, and it would show People to Guests. The upgrade adds the
  `invites.notebooks` column; nothing else changes. Rooms stay at 3.

### Deleting (since 0.10.3)

Step T3c of Design: Teams. A library's returns trolley: a book taken off the shelf waits there
30 days, whole, with its borrowing cards, and anyone who may shelve it can put it back exactly
where it was. When the 30 days are up, the library shreds its own copy, but only once the
archive (GitHub) has every page; the archive's copy is never shredded, and the shelf mark is
never given to another book.

```
Delete… (name typed) ──► library.deleteNotebook: Full access, nameTyped
                     ──► one transaction: card + its grants ──► trash.put (deleted, deleted_rooms)
                                          live rows (cards, grants) deleted; audit 'notebook deleted'
                     ──► Home: 'removed' to who could see it, 'deleted' list to who may restore it
                     ──► room.closeAll(4403, "X deleted Roadmap…")  ──► library alarm at +30 days
Restore ──► trash entry back into the live tables (another name if its own was taken), audit
alarm, day 30 ──► eraseDue: for each room, room.erase(force = 7 days past its day)
                  ├─ a push on its way: { waiting } ──► again in an hour
                  └─ GitHub has all of it, or never will: closeAll, deleteAlarm, deleteAll, one mark
              every room erased ──► rooms_gone; old_names and defaults go; audit 'notebook erased'
```

- **The trash** (`trash.ts`, in the library's database): `deleted` holds each deleted notebook, or
  organization with its notebooks, whole, as JSON (a notebook's card and its people's own levels;
  an organization's own rows from `orgs`, `members` and `invites`, raw, as `Orgs.takeOut` took
  them); `deleted_people` an organization's people and roles; `deleted_rooms` the rooms that wait;
  `rooms_gone` the rooms erased. The live tables hold only what is live, so nothing that reads them,
  from Home to the door, sees what is deleted, and a release before 0.10.3 doesn't either: the
  library's storage stays at 5, and the rooms' at 3.
- **Who**: a notebook is deleted and restored by people with Full access to it (its own person, in
  their own space); an organization by its Owners, as before 0.10.3, now whatever it holds.
  `nameTyped` compares the name typed as GitHub does a repo's, spaces and case aside. Recently
  deleted (`deletedFor`) lists only what the person may restore. `levelThere` works out the level
  someone would have in a deleted notebook now, from its kept card and grants and their role
  today, so Restore and the notices follow the same rules as a live notebook.
- **Telling people** (`deletedAt`, `deletedText`): someone who could see a deleted notebook, at
  its address, its room or its title, is told who deleted it, when and until when it can come back,
  and whether they may restore it: the app as a `410` with the notice (`SessionCheck.deleted`), an
  AI as the error of its call; anyone else hears that no such notebook exists, as before. Everyone
  in a deleted organization is told the same of it; someone it was the last organization of is
  told so (`lastOrgDeleted`), unless they left another since: at the door (`access`), by the app's
  `403` (`SessionCheck.lastOrg`) and on the sign-in page (`orgDeletedPage`), rather than that they
  aren't in this Quillipi. A deleted notebook's page lists its space's notebooks in the side panel,
  as one Quillipi closed on purpose does. The deleted organization's own pages say the same to someone
  who was in it, also while they have its Home open (since 0.13.1): `/api/o/<org>` answers for the
  organization itself, `410` with the notice, `403` to someone who left or was removed, and `404` to
  anyone else, whether or not there is such an organization (`NoOrgHere`).
- **Its people**: everyone loses it at once (`removed`, `org-removed`, `closeAll`). Someone in no
  other organization can't come in until it is restored (`closeOut`), except an Owner of an
  organization that waits, who may still come in to restore it (`standing`, `ownsWaitingOrg`). A
  Guest whose only notebook waits stays a Guest (`dropIdleGuests` counts grants in the trash), and
  is taken out, as Quillipi (`AuditWho` `quillipi`), once it is erased.
- **Restore** (`restoreNotebook`, `restoreOrg`): a notebook takes `name-2` when another took its
  name meanwhile, and the answer says so (`Restored.renamed`); levels come back only for people
  still in its organization, a Guest's at most Can review (`putGrantsBack`). An organization
  comes back with its rows, its invites that haven't ended, and its address, which was held for it
  (`old_slugs`, until the end of time) while it waited.
- **Erasing** (`eraseDue`, run by the library's alarm, `library-object.ts`): an entry is due 30
  days after it was deleted; at most `ERASE_PER_RUN` (20) rooms a run, the next run 10 seconds
  later. A room (`NotebookObject.erase`, `NotebookHost.eraseCheck`) goes once GitHub has every
  commit, or at once when it never will (no backup, or a stopped one, which the Delete dialog
  warned of in red); while a push or its repo is on its way it waits, an hour at a time, and is
  forced `ERASE_WAIT_DAYS` (7) later. Then `deleteAll` takes its SQL and its alarm (compatibility
  date 2026-02-24 or later), and one mark stays (`ERASED_KEY`): the room never starts, imports or
  serves a notebook again, and says so. A room that can't be reached is tried again in an hour; an
  alarm that fails sets the next one itself, since Cloudflare stops retrying after six.
- **Rooms are never used again** (`create`, `add`): a room that waits or was erased is never given
  to a new notebook, so its storage and its GitHub repo of the same name never meet another
  notebook. Its repo is never deleted: to bring a history back, rename the repo on GitHub and add
  it under its new name. A release before 0.10.3 knows no trash: under it, a new notebook may be
  started in an erased room, whose backup then stops, as the repo holds another notebook. 0.10.3
  serves that notebook: a mark counts only while its room holds no commit.
- **The screens** were chosen from previews on 2026-12-16: Recently deleted as a row under Archived
  in the side panel, leading to each space's page (`pages/Deleted.tsx`, `/deleted` and
  `/o/<org>/deleted`); one Delete dialog with its name typed (`dialogs/DeleteNotebook.tsx`, and
  `DeleteOrg` in `pages/OrgSettings.tsx`), its sentences in `deleting.ts`; erasing after 30 days
  with a red warning first for what isn't backed up; and Home's Undo line after deleting, with no
  pop-up. Settings → Backup has Try again (`POST /api/notebooks/<room>/backup/retry`), which the
  warning points to.
- **Under wrangler dev**, `POST /dev/erase {"days": 31}` runs erasing as if that many days had
  passed.

### AIs in teams (since 0.11.0)

Step T4a of Design: Teams. A company's stamps: every helper's stamp carries their boss's name too,
"Codex (Ravi Rao)", so two staff members' helpers of the same make are never mixed up. Each company
cabinet has a house rule for helpers on its door, such as "helpers write, but every page they sign
waits for a person", and one register can carry a stricter sign of its own, "helpers only read this
one". The instructions on the counter come as signed sheets: the helper's own boss's, the
company's, the register's.

```
Priya's Claude ─► patch acme/roadmap ─► door: library.route ─► aiIn: out? (apps, keys) ─► refused, saying why
                                                    │
                     mode = lowest of  its own mode ......... Read and write
                                       Priya's level there ... Can edit (view → read)
                                       Acme's rule for AIs ... Commits wait for review   ◄ lowest
                                       Roadmap's own rule .... as Acme's
                     limits = the sources as low as the mode: ['org']
                                                    │
               room (RoomContext: mode, limits, org, shared = HostInstructions)
                     ─► you: Claude via claude.ai for Priya Shah · visit v7k2 · read and write,
                             commits wait for review (Acme’s rule for AIs)
                     ─► a commit is held, 'waits for review under Acme’s rule for AIs', for Priya
                        or anyone who can review
```

- **Names** (`engine.ts`): an AI's maker key is `ai:<connection>#<visit>`, and `aiPeople` maps its
  app to the person it works for, so every name is worked out for the person reading it
  (`nameFor`, `aiCalled`): to anyone but its own person an AI is "Claude via claude.ai (Priya
  Shah)" in the app's per-person info, and "Priya Shah's Claude via claude.ai" to other AIs
  (`aiAs`, in `here now:`, `uncommitted:` and `recently`). A maker carries `of`, its person's
  GitHub number and name, so the app tells two people's AIs of one name apart, and **Undo** takes
  `of` (`keysNamed`), which closed T3a's known gap. What everyone is sent alike is named in the
  app (`makers.ts`: `aiCalled`, `commitAi`, `aiParts`): Home's recent edits and marks
  (`RecentEdit.of`, `SectionMark.ais`), its cards' last AI at work (`lastAgent.of`), holds
  (`holds[].of`), and commits by their Git author, the person the AI works for (since 0.8.0). The
  audit log names an AI's person as they are known when it is read (`AuditWho.personName`).
- **Rules** (`ai-rules.ts`, `orgs.ts`): an organization keeps `ai: { mode, apps?, keys }` in a
  column of `orgs`; every organization starts at Read and write, every app and keys let in
  (`DEFAULT_AI_RULES`), so nothing changes until someone chooses. Apps are told apart by `app`,
  the name each signs in with, which no rename touches (a key's is its name); an app without a
  published identity names itself, so the list is a team rule, not a lock. A notebook's own rule
  (`NotebookCard.ai`: `review` or `read`) is kept on its card and only lowers. `aiAccess` takes the
  lowest of the AI's own mode, its person's level (Can view reads), the organization's rule and
  the notebook's, and names the sources as low as the result (`limits`); `limitLine` and
  `limitRefusal` say which rule and who changes it, at the door and in the room alike.
- **Every request** (`library.route`, `aiIn`): the door asks the library on each call, so a rule
  changed applies from an AI's very next call. An app or key kept out doesn't see the
  organization's notebooks at all (`directory`, `defaultFor`), and naming one is refused with
  `outText`. `create_notebook` in an organization needs its rule to be Read and write, since a new
  notebook's first commit can't wait for review.
- **Commits wait for review** works like M6b's held commits (`agentCommit` with `rule`): the commit
  waits in History for the AI's own person, who approves or rejects with Can edit, or for anyone who
  can review, with the reason 'waits for review under Acme’s rule for AIs'.
- **Instructions in layers** (`instructions.ts`, `renderLayers`): the library hands every room
  `HostInstructions` on every call (`hostInstructions`, `hostInstructionsFor` for the editor's
  calls): the person's own for every notebook, signed with their name (the owner's from Quillipi's
  settings where they aren't kept as a person yet); in an organization its instructions for every
  notebook in it (kept with the people's, under `org:<id>`, with their earlier versions, saved by its
  Owners and Admins, read by everyone in it, Guests too, since their AIs get them); and the
  notebook's own, last, since the later win. The last line stays "End of the owner's
  instructions.", since ChatGPT keeps the server's first instructions, which name it. Before
  0.11.0 the room signed them with the Quillipi's owner's name for everyone's AIs. The laptop's are
  as before (`renderInstructions`).
- **The screens** were chosen from previews on 2026-12-18: an organization's **Settings → AIs**
  (its rules, Every app or Only these ticked from the apps its people use, People's access keys,
  and for Owners and Admins **AIs in Acme**, `GET /api/orgs/<id>/ais`) and **Settings →
  Instructions** (`GET`/`POST /api/orgs/<id>/instructions`), both read-only for Members and absent
  for Guests; a notebook's **Settings → AIs** (`POST /api/notebooks/<room>/ai`, Full access);
  **Agents** by space (`pages/Agents.tsx`, `InOrg`, with `aiInOrg` in `rights.ts` doing the door's
  sums from the cards), whose space chip stays on Agents (`lookAgain`); until you have an AI, it
  begins with the steps to connect one (since 0.14.0), and a letter that one connected counts it on
  the pages you have open (`setInbox` in `store.ts`). Each choice shows at once
  and is saved after the one before it (`useChosen`), so quick clicks never undo each other. The
  audit log has 'ai rules', 'notebook ai rule' and 'org instructions'.
- **Storage**: the library moves to 6, since 0.10.3 knows no rules for AIs and would let AIs write
  where an organization said Read only; rooms stay 3.

### Organization keys (since 0.11.2)

Step T4b of Design: Teams. The company's own franking machine: a manager buys it, it is labelled
"n8n (Acme)", it stays when that manager leaves, and its letters are signed by the company.

```
Acme's key ─► /mcp (Bearer qpk_…) ─► keys.ts: resolveKey ─► library.keyCaller: person = org:<id>
                                                    │
               library.access ─► orgKeyAccess: Acme here? (deleted: who, until when) · key live?
                     actor = { agent: n8n, connection, org: { id, name: Acme, email } }
                                                    │
               route: levelsOf(org:<id>) = Can edit in Acme's notebooks, nothing else
                     mode = lowest of  its own mode · Acme's rule for AIs · the notebook's own
                     (People's access keys and the list of apps don't cover it)
                                                    │
               room ─► "n8n (Acme)" to people · "Acme's n8n" to AIs · commits authored by Acme
```

- **Whose it is** (`library.ts`): an organization's key is a row of `connections` whose `person` is
  the organization's space key, `org:<id>`, as its instructions and audit log are kept, with `by`,
  the GitHub number of the Owner or Admin who made it. `keyOrg(person)` tells such a caller apart;
  a person is always a GitHub number. It is made, renamed, changed and deleted by the
  organization's Owners and Admins (`makeOrgKey`, `changeOrgKey`, `deleteOrgKey`; `POST
  /api/orgs/<id>/keys`, `/keys/<key>`, `/keys/<key>/delete`), each change in its audit log ('org
  key made', 'org key renamed', 'org key mode', 'org key notebooks', 'org key deleted', with the
  notebooks' titles then), at most 20 per organization. Its notebooks are chosen when it is made.
- **What it reaches** (`levelsOf`, `findFor`, `aiOutOf`): every notebook of its organization as Can
  edit would, those closed to Members too, as an Admin's AI would, and nothing else; a name alone
  is one of its organization's. `aiAccess` takes `own`, so the rule for people's keys doesn't keep
  it out, and keys are never judged by the list of apps. It gets its organization's instructions
  and the notebook's own, with no person's part (`hostInstructions`), and never makes notebooks: the
  door doesn't list `create_notebook` for it, and `create` refuses one.
- **While its organization is deleted** `orgKeyAccess` refuses it with who deleted it and until
  when it can be restored; restored, it works again; erasing the organization deletes its keys'
  rows. A deleted key's fingerprint goes at once, as a person's does.
- **In the engine** (`engine.ts`): `AgentActor.org` says an AI works for an organization; its
  `aiPeople` entry is then `org:<id>` and `people` keeps the organization's name and email, so
  `aiCalled` gives "n8n (Acme)" to everyone, `aiAs` "Acme's n8n" to other AIs, and a commit's Git
  author is the organization (`personOf`). `AiPerson.id` is `org:<id>` for it, which no GitHub
  number can be, so nobody takes it for their own: `isTheirsWaiting` and `aiIsTheirs` are false for
  everyone, so approving its waiting commits and undoing its changes need Can review, and its replies
  say "someone in Acme who can review it" (`orgNameOf`). Its email is its ID and
  address at this Quillipi's own host (`orgEmail`), which receives no mail, so GitHub links its
  commits to nobody. The laptop has no organizations, and nothing there changes.
- **The screens** were chosen from previews on 2026-12-19: **Acme's keys**, a card in an
  organization's **Settings → AIs** above **AIs in Acme**, which lists them too, "for Acme"; **New
  key** (`dialogs/NewKey.tsx` with `org`) with the notebooks chosen in it, reaching none until
  chosen; the key's rows and dialogs shared with Agents (`components/Keys.tsx`).
- **Storage**: none raised. The library adds the column `by`, which 0.11.1 never reads; 0.11.1
  refuses an organization's key as someone not let in (`standing('org:<id>')` is none) and lists it
  nowhere. A room keeps the organization in `people` and `aiPeople`, which 0.11.1 reads as whom an
  AI works for.

### Live together (since 0.12.0)

Step T5a of Design: Teams. A kitchen with glass walls: you see who is in, where each one stands
and what they are chopping as they chop, but only what goes into the pot (a save) is in the meal.

```
Priya's page ─ here {window, section, active} ─► room ─ presence [pages, colours] ─► everyone's pages
             ─ caret {anchor, head} ──────────►  │  ─ caret {from} ─► other people in that section
             ─ live {blocks, caret} ──────────►  │  ─ live {from} ──► other people in that section
             ─ typing / save (as before) ─────►  │  ─► engine: AI guard, saves, merges, kept versions
                                                 └─► library: here on the card (Home), leased 15 min
Karan's page: Priya's words over his own (showLive), never in his saves or drafts (ownOf);
              her paragraph waits for him until 3 s after her last word, or while her words show
```

- **Who is here** (`core/live.ts`, `cloud/presence.ts`): each page says where it is with `here`
  (its window's own ID from `editor/drafts.ts`, its section, whether it is in front) when it
  connects, opens or leaves a section, comes to the front or goes behind, and every 5 minutes. The
  room keeps that in the page's WebSocket attachment, never in storage, and tells every page
  `presence`: each page's name, which is its person's GitHub number and its window's ID, so a
  page that loads again or reconnects is the same page (`pageName`, and a window with an old
  connection not closed yet is one page); its person's name, login and number, never their email;
  its colour, section, whether it is in front and whether it may only view. `here`, `caret`,
  `pointer` and `live` are answered before the engine, so they never open a notebook, and `typing`
  still goes on to the engine too, for the AI guard.
- **Colours**: 8 (`PEOPLE_COLOURS`), each at least 4.99:1 against white, none the AIs' orange or
  the brand's violet. A person's colour goes by their GitHub number (FNV-1a), and when two people
  in a room would match, the one who came later gets the next free one (`personColours`).
- **Cursors** (`caret`): Spots, a block's ID and an offset, for the selection's ends, sent only
  from a focused editor, at most every 150 ms (`CARET_EVERY_MS`), and only while someone else has the
  section in front of them (`watched`). The room passes them to other people's pages in the same
  section, never to the person's own other windows, and gives a page that opens a section the cursors
  already there (`carets`), which the page keeps until the section's text has come (since 0.12.1,
  `Live.whileOpening`; a change saved in that moment is caught up with too). A cursor and its name
  stay until its page moves, leaves or goes (Karan's choice); a page behind other windows has its
  cursor at half strength. Your own cursor stays yours: a click moves it at once, but the browser
  tells the editor a few milliseconds later, so before anything from elsewhere goes on the page the
  editor hears where it is (`heedCursor`, since 0.12.1); a change in between used to put it back.
- **Live words** (`live`): while someone else watches, a page sends its blocks that differ from the
  version it last had from Quillipi (`liveWordsOf`: at most 20, those typed in first; where new ones
  go; which are removed), with its cursor, at most every 300 ms (`LIVE_EVERY_MS`, 150 ms before
  0.12.1), and none once its save has them, which takes along the ones still waiting to go. Words
  that say only what Quillipi's text has already show nothing (`hasNews`). The room checks them
  (`readLiveMessage`: IDs, block types and fields, at most 64 KB) and passes them on, never storing
  them. The page that gets them shows them over the blocks its person isn't changing (`showLive`),
  takes them out again before every save and draft (`ownOf`, with a block someone removed put back
  where it was), and lets them go when that person's save comes (`receive`'s `by`), after 5 s with
  no word from them (`LIVE_KEPT_MS`) or when their page leaves the section.
- **A paragraph waits** (`editor/together.ts`, `editor/presence.ts`): a block someone else typed
  in within the last 3 s (`WAIT_MS`), or that shows their live words, refuses the page's own
  changes (`filterTransaction`, which never touches changes from elsewhere), and its tag says so
  (`WAITING_EVENT`); unless its person typed there too in those 3 s or has it unsaved
  (`isTheirs`), when both type and the saves merge word by word (M5). The tag sits on the outline at
  the paragraph's top right, or its bottom right where a name flag would be under it, in the space
  between two paragraphs, so it covers no words (since 0.12.1). Flags and tags are measured in their
  own font and kept inside the page.
- **Following** (`components/People.tsx`): `FollowingHere` takes you where the followed page is,
  and keeps its cursor in sight, or the drawing it points at (`TogetherInSection.seek`), until Stop.
  Your own moves make it wait rather than end (since 0.12.2, `paused` in `here.ts`): scrolling them out
  of sight, a click or a tap in the page, writing there, a heading or a change you go to, or another
  section. The bar then says where they are, and Back takes you there; your view doesn't go along
  meanwhile. `editor/following.ts` tells your scrolling (the wheel, a finger and its glide, the
  scrollbar, keys) from the page's own, and following leaves your view alone until a second after it,
  so a small scroll that keeps them in sight changes nothing. With no cursor of theirs in the section,
  up to half a screen counts as small. If the page goes, following waits 10 s (`FOLLOW_BACK_MS`) for it
  to come back, as it does when it loads again. Whom you follow is kept in your window's session storage
  with the notebook (since 0.12.1), and that you look around (since 0.12.2), so it goes on when your own
  page loads again too.
- **Home** (`library.here`): the room tells the library who is here when the people change, and
  before its word runs out (15 minutes, renewed when under 5 are left), and nobody when the last
  page goes; at most 20 people, kept on the card as `here`, without changing when it was last
  changed. After a restart that no page reconnected to, a tile can show someone until that word
  runs out.
- **Kept versions between people** (`kept.ts`): another person's save that met your words keeps
  yours with their name ("Your version, kept for you", "Ravi Rao’s edit replaced it").
- **Limits**: the room passes on at most 20 messages a second from a page; more are dropped, but for
  where a page is (`here`), which the others then hear once, a second later (since 0.14.0). A page
  that may only view sends no words, and the room passes on none from it.
- **The cost**, measured under `wrangler dev` on 2026-12-24 over a minute at an ordinary pace (175
  keys, with the stops between words and to think that Karan's own typing has) with someone
  watching: 0.12.0 wrote 788 rows and made 325 requests; 0.12.1 writes 50 rows and makes 183 (140
  `live`, 23 `typing`, 13 `save`, 5 alarms and 2 reports to the library). The free plan allows 100,000
  of each a day, so the rows came first in 0.12.0, after about 2 hours; now the requests do, after
  about 9 at worst, everyone's typing taken together (twenty people: Ready for teams, below). How the free plan's daily limit counts a WebSocket message isn't in Cloudflare's
  docs: 20 messages are billed as one request on the paid plan, and the dashboard shows each one.
  Messages out are free, and the room is awake while people type, as it was for their saves.
- **The laptop** is for one person: its server ignores `here`, so its pages never see anyone and
  send no cursors or live words. They see AIs, as below.
- **Storage**: none raised. The card's `here`, which 0.11.2 passes on and Home ignores, and the
  room's last report to the library (`here-reported`, in its key-value storage), which 0.11.2 never
  reads.

### AIs live, and drawings (since 0.12.1)

Step T5b of Design: Teams. An AI has no page and no cursor; all Quillipi hears of it is its calls. So
it is like a cook you hear but don't see: each time it calls out, you know where it stands and what
it is doing, and what it puts on the plate is laid out in front of you piece by piece.

```
AI ─ read / patch ─► engine: the visit keeps which sections, read or written, and the last block
                       │ info.ais (each chat, how long ago) ─► every page: faces, tree, following
                       └ section {actor: the AI, blocks} ────► the page that has it open
page: the text at once ─► writingOf(before, after): new words, each with its time ─► decorations + CSS
      cursorAt(words, now) ─► the AI's cursor, every frame while they come in
Priya draws ─ live {the drawing as it looks, pointer} ─► Karan's page: shapes glide, his turn waits
      Done ─ save ─► the notebook        Cancel ─ live {nothing} ─► as it was
```

- **Which AIs are here** (`core/ai-here.ts`, `Engine.aisHere`): the engine keeps with each visit what
  its last call that named sections did (`at`: which, whether it wrote, when) and the last block it
  changed (`wrote`), said as the change goes out, since the call may go on with a commit. A notebook's
  info, which every page gets after each call anyway, lists the chats that called in the last 5
  minutes (`ais`), named for the person it is for, with how long ago instead of a time, so no two
  clocks are compared. Each page works out from there by its own clock what still holds (`aisNow`):
  busy for 30 s, faded after a minute, gone after 5. A visit that map handed out counts for its first
  minute, and after that only once a call has passed it back. A chat's name between pages is a
  fingerprint of its connection and visit (`aiChatId`).
- **Faces**: two chats of one AI are one face, the one that called last (`aiFacesOf`), as two pages of
  a person are. On the tree an AI shows on every section it is reading for 30 s, pulsing, and then on
  the last one. `RepoInfo.agents` stays for apps from before 0.12.1.
- **An edit comes in** (`editor/ai-writing.ts`, `TogetherInSection.aiWrote`): the page takes the AI's
  change as any other, and compares itself before and after: the new words of each changed block, in
  page order (`wordTokens`, `hunks`; a table cell by cell), 80 ms each, or as many at a time as it
  takes to be done in 3 s (`WRITES_MS`) in 100 steps at most (since 0.12.2; 60 ms, 1.6 s and 80 steps
  before). Each is an inline decoration with its
  time (`--at`), and the style sheet keeps it out of sight until then and fades its glow in 4 s. So
  the text is never held back from a save, a merge or undo; a block that anyone changes meanwhile
  loses its decorations and shows whole; and a block its person has unsaved words in, or that shows
  someone's live words, never gets any. A drawing, an image, or a block that only moved or changed its
  look glows as a whole.
- **The AI's cursor** goes along with the words, drawn each frame (`Carets.tsx`), and then stays where
  the edit ended, while the AI's latest call was in this section. Since 0.13.1 that place is a place in
  the paragraph's text (`stoppedAt`), which the engine and each page carry through later edits by one
  rule (`stillAt`): words that someone adds after it stay after it. Before, it was the paragraph's end,
  so the AI seemed to have written them.
- **Names cover no words** (since 0.13.1, `placeFlag` in `editor/flags.ts`): the name on a cursor goes
  above it where there is room, as between two paragraphs, or after it where the line ends, or under
  it. In the middle of a paragraph there is no such place: there a person's name stays above, since
  they are typing, and an AI's shrinks to a small mark, since its cursor stays for minutes after it is
  done and its face says who it is. While an AI's words come in, its name is under them.
- **Following an AI** goes by its chat: to the section its latest call named, once its words here have
  come in (`stillComingIn`, since 0.12.2), and along its words every 400 ms while they do. It stops
  once the AI has been quiet for 5 minutes.
- **Pointers** (`pointer`, or with the shapes in `live`): a place in the drawing's own units, sent
  only over a drawing, at most every 150 ms, while someone else has the section in front of them, and
  `null` when it leaves. The room passes them on, a viewer's too, and keeps none. A finger points only
  in the drawing editor, since on the page it scrolls.
- **Shapes as they move** (`SectionSync.draw`): the drawing editor keeps its changes to itself until
  Done, as before. Meanwhile the section's sync sends the drawing as it looks there as live words,
  which no save has; the others' pages show it over Quillipi's, and glide each shape to its new place
  (`useGliding`). The typing signal, every 2 s while the editor is open, keeps those shapes showing
  past the 5 s live words last, and makes the drawing wait for the others and for AIs. After a save of
  the person's other words, which lets the others' pages go back to Quillipi's text, the shapes are
  sent again.
- **Whose turn it is**: a drawing that waits doesn't open (`refusedNow`), and its tools go. One that
  is open is its person's, however late the signal comes, so Done is never refused. If someone else's
  version came in meanwhile, as when two opened it in the same moment, Done's save names the version
  its person started from (a pin, as in M5), so the engine keeps the other drawing for its person
  instead of writing over it.
- **The cost**, measured on 2026-12-24: dragging a shape or pointing with someone there sends about 7
  messages a second (430 and 400 a minute), and writes nothing. Twelve AI calls (8 reads, 4 patches)
  wrote 53 rows and made 6 requests besides their own, against 131 and 17 in 0.12.0.
- **Storage**: none raised. A visit's `at` and `wrote` in `state.json`, which 0.12.0 never reads.

### Review (since 0.13.0)

Step T6a of Design: Teams (TD12). Like a sealed envelope on the reviewer's desk. Until now a helper wrote
in the register in ink. In a room whose commits need review, the page goes into an envelope instead,
exactly as it was when they asked. The reviewer opens it, sees the old line beside the new one, and
stamps it, which puts just that page in the register, or hands it back with a note. What anyone
writes on the same page after it was sealed stays outside the envelope.

```
who commits              no rule   AIs' commits need review      everyone's need review   (needsReview)
an AI                    goes in   waits                         waits
a person who can edit    goes in   waits if it holds AI work     waits
someone who can review   goes in   goes in                       goes in

the rule      card.review (library) ─► Worker stamps quillipi-review, or RoomContext.review for an AI
              ─► the room has the commit wait
a commit asks ask() seals it: .inklog/waiting/<id>.json holds the sections it changes, whole;
              state.waiting its record: id, version, by, message, reasons, parts, makers
read          GET review?id=   the sealed text against the last commit now, change by change
answer        POST review {id, version, approve | send-back | take-back | again}
approve       the sealed text goes in on top of the last commit ─► author: its writer; Reviewed-by
send back     its changes are uncommitted again, or taken out ─► the note: History, and the AI's next reply
```

- **The rule** (`ReviewRule`, core's `review.ts`): `ais` or `everyone` on a notebook's card, or none.
  `setReview` in the library takes it from people with Full access, for an organization's notebooks
  only: in one's own there is nobody else to review. It goes when the notebook moves. The Worker
  stamps it on every call to the room beside the person and their level (`withPerson`,
  `quillipi-review`), and `route` gives it to the door for AIs, so it holds from the next commit. A
  room that can't read the stamp has everyone's commits wait (`reviewFrom`). The app reads it on the
  notebook's card, which the library keeps live. A page opened by its address has it from its own first
  call (`RepoInfo.review`, `ruleHere`): the cards come over another connection, often later, and until
  then it would offer someone an answer the room refuses.
- **Who waits and who answers** are two functions the app and the room both ask: `needsReview` and
  `mayAnswer`. Whoever can review answers. The one a commit belongs to, who asked or whose AI did,
  answers it too, while no rule needs a reviewer for it: an AI's own Commits wait for you, a risky
  cut, or a person's own words once the rule is gone.
- **A waiting commit is sealed** (`waiting.ts`): what it holds is copied when it is asked, each section
  it changes whole, and never read from the text again. `unsealed` puts it on top of the last commit
  now, block by block, as a partial commit is (`stagedBlocks`), so commits made meanwhile stay, and its
  page (`reviewPage`) is that same difference: what the page shows is what Approve does. Its blocks are
  in no other commit until it is answered (`waitsIn`); words written in them since are marked `newer`,
  and stay uncommitted, their writer's (`WaitingPart.n`, the change count when it was asked).
- **An answer names the version it read.** Asking again raises `version`, so an answer to older words is
  refused, and the page shows the newer ones first. Before 0.13.0 an answer named a place in a list,
  and a second click could approve the next one.
- **One ask per piece of work.** An AI that commits again about blocks of its own waiting commit joins it:
  same ID, next version, the new message under the first (`joinMessages`). Blocks it took back leave
  it; a commit that waited only for a cut goes in once the cut is gone (`risksNothing`). Other blocks
  wait beside it, or go in. A person asks again with a button.
- **Sending it back** takes a note (`reviewNote`, at most 1,000 characters). The person it comes back to
  has it in their info (`sentBack`) until they commit or ask about any of its blocks, or say they have
  seen it. An AI reads it first in its next reply, before the tool's own answer (`heardBy`'s `answers`).
  With `takeOut` its changes go back to the last commit by a three-way merge, so words changed since
  stay; the reply says how many did.
- **What was sent back starts unticked** (since 0.13.1): someone who can review never waits, so one press
  of Commit would put in the words they had just refused. The room keeps which blocks were sent back and
  who sent them (`refused` in its state), and those start unticked, with "Sent back" beside them, for
  whoever can review; for their writer who can only edit they stay ticked, since their commit asks
  again. The mark goes when a person writes there, or the block is asked for again or committed.
- **Who did what.** The commit is its writer's, or the AI's person's, with a `Reviewed-by` trailer for
  whoever approved it (`credit.ts`), but not for someone who approves only their own words. History shows
  co-authors and the reviewer by name, so those lines leave the message it shows. The room tells the
  library who approved or sent back what (`reviewed`), for the organization's audit log, before it
  answers.
- **The page** (`pages/Review.tsx`, `components/ReviewChanges.tsx`) draws blocks without an editor
  (`BlockView.tsx`), since a hundred changes would be a hundred editors. `changeLook` picks how a change
  shows, and puts every difference in the text or in a note: `inlineDiff` compares words with their
  formatting and link addresses, so a link that only changed where it goes still shows. Below half the
  text kept, the paragraph shows as it was and then as it would be.
- **Home** gets the waiting commits on each card (`NotebookSummary.waiting`, at most 20), with who asked
  by GitHub number, so each person's Inbox and Needs review count only what they may answer (`toReview`).
- **The screens** were chosen from previews on 2026-12-24: a page of its own for each waiting commit,
  and sending back with a note.
- **Storage** goes to 7 for the library and 4 for rooms. A room from before seals its held changes when
  it opens (`joinHeld`: sections an AI's one commit held apart become one again). An older release would
  see nothing wait, and commit what does, so it refuses both.

### The Inbox (since 0.13.1)

Step T6b of Design: Teams (TD14). An in-tray on each person's desk. On top lie the papers that wait for a
signature, and they stay until someone signs them, whoever it is. Under them are the letters: someone
did something that concerns you. You read a letter, and it's only kept.

```
waits for you   commits to review ◄── the cards (NotebookSummary.waiting, toReview)     worked out live,
                invites           ◄── the library's invites, their links from the Worker  kept nowhere

letters         review answered · words kept · role or level changed ·          library.tell(people, letter, by)
                came, left, removed · deleted, restored · an AI came ─────────► inbox.write (never to `by`)
                                                                                      │ one microtask later
every open page ◄─ {type: 'inbox', the newest 30, how many are new} ◄─ asRead: only what its reader may see now
the page /inbox ◄─ GET /api/inbox?before=&tab=   50 older ones at a time
```

- **What waits is never a letter.** A commit to review is on its notebook's card and an invite among its
  organization's, so what is answered by anyone, anywhere, is gone from everyone's Inbox at once, and
  Mark all read can't hide it (`waitsForYou` in the app's `inbox.ts`).
- **Letters** (`LetterWhat` in core's `inbox.ts`) tell of what a person or an AI did that changed something
  for their reader: their commit, or their AI's, approved or sent back; their words kept when someone
  saved over them; another role, or another level in a notebook; that they were removed, or that
  something they could see was deleted or came back; an AI or an access key that works as them; and, for
  an organization's Owners and Admins, who joined, left, was removed or said no, which AIs started
  working there, and keys made for it. Edits and commits aren't letters: the bell tells of those since
  the last visit (`news.ts`), under the Inbox.
- **Written where it happens.** An organization's changes already go to its audit log, so its entries make
  the letters about people, roles and the organization itself (`Orgs`' `onEntry`, `lettersAbout`). Who can
  do what in a notebook is compared before and after, whatever changed it (`levelLetters`). A room tells
  the library of a review's answer, as before, and of kept words (`wordsKept`). An AI is new to an organization once, the first time the door lets it in
  there (`aiCameIn`, the `org_ais` table); those already at work when 0.13.1 first opens a library are
  not (`startLetters`).
- **Told once.** `tell` leaves out whoever did it, but an AI or a key that works as someone is always told
  to them, since it might not have been them. A letter that says how one thing stands, such as your
  level in a notebook, takes the place of one about the same thing that you haven't read yet, told from
  where that one found it: Can edit made Can review and then Can edit again is no letter at all
  (`sameThing`, `inPlaceOf`).
- **Read through its reader's eyes, every time** (`asRead`). A letter keeps IDs, and names what it is
  about by its name and address now. One about an organization its reader is out of, or a notebook they
  can't open, isn't shown or counted, and comes back with their access; one that only an Owner or Admin
  should read isn't shown to someone who no longer is one. Only a letter that tells of the loss itself
  shows without it (`ABOUT_LOSS`), with the name it had and no way in, but to Recently deleted for
  someone who may restore it there (`Letter.restore`).
- **Live.** `hear` gathers whose letters or invites changed and tells their pages in a microtask, once the
  change's transaction is written, so one change is one message. The pages of whoever did it read their
  Inbox again too, since that may change what they may read of it. A connection gets the Inbox and whether
  invites wait as it opens, so a page opened straight at a notebook knows them too. The Worker signs
  invites' links, so the app asks for those by itself (`GET /api/invites`).
- **Kept 90 days**, at most 1,000 for each person, the oldest first to go. A library's storage stays at 7:
  0.13.0 never reads the new tables, and going back to it only writes no letters meanwhile.
- **The screens** were chosen from previews on 2026-12-24: a panel under the bell, a sheet on a phone, and
  the page `/inbox` with All, Reviews, Invites and AIs. The bell's number is what waits and what is new;
  without either, its orange dot says an AI was at work since your last visit. Opening a letter reads
  it. The page keeps the letters it has in order as new ones push others out of the newest
  (`PageLetters`), and starts over when it missed some, as after a night asleep.
- **The laptop** is for one person: its bell is What's new, with what waits for them and the news of its
  one notebook.

### Ready for teams (since 0.14.0)

Step T7 of Design: Teams, the last before launch. Before the shop lets other companies in, someone tries
every door as every kind of visitor, twenty people work at one table, and someone who can't see the signs
finds their way around. What each of them stumbled over was put right.

```
a page's save, or live words ── readBlock (core/read-blocks.ts), one rule ──► the engine · the other pages
a live connection opens ── askAgain ──► library.levelNow(person, when they signed in, room)
                                        ├─ as the Worker said ─► it stays
                                        ├─ another level ─────► every connection of theirs here gets it
                                        └─ none, or signed out everywhere ─► closed, saying why
a live connection closes ── its attachment goes: it is nobody's, whatever is still sent on it
someone is removed ── the invites they sent and the link end ── for 90 days no link lets them in
this browser's tabs ── inklog:me (local storage) ── someone else's, or nobody's ──► they load again
```

- **One rule for what comes in** (`readBlocks`, `readBlock`). Live words were checked closely, but a save
  only for being a list of blocks. A table whose cells weren't words went in, and then nobody could read,
  save or commit in the notebook until its room slept, when the words written since were gone. Now both
  are read by the same rule: a known type, an ID (or none, and the engine gives one), and only a block's own
  fields, each of its kind, with a drawing's elements as a file's are read. What it tidies goes back in the
  save's answer (`blocks`). A save over 5 MB is refused in words. What is pasted from another page passes the
  same rule (`copiedAttribute`), so a page can't make something its save would be refused for.
- **A failed write is one section's** (`Engine.flush`, `writeFile`): every other section and the state are
  saved, the failure is told, and the section is tried again at the next flush (`unwritten`). Before, one
  that failed kept what came after it from being saved.
- **A commit takes along only pictures that are in the notebook** (`assetsOf`, `isPicture`): one named by a
  web address, or by a path outside it, stopped every commit.
- **Live connections** (`NotebookObject.askAgain`, `endConnection`; the header `quillipi-session`). The
  Worker asks the library who someone is before it passes their WebSocket on, and a change made between the
  two reached only the connections already open. So the room asks once more when it has the connection; if
  the library can't be asked, it closes, and the page opens another. Home's connection is asked about the
  same way. A connection that Quillipi closed keeps no person: a page answers a close, but a program made
  to look like one may go on sending.
- **Staying out** (`Orgs.remove`, `accept`, `endInvite`). Taking someone out ends the invites they sent, by
  name, and the invite link, unless they were a Guest, who never sees it; `departures` then has every link
  refuse them for 90 days. An Admin made a Member keeps only the invites a Member may send, and a new Guest
  none. The Remove dialog names what goes, and the organization's keys they made, which stay: a bot
  shouldn't stop with whoever set it up.
- **Names within an organization** (`peopleNames(whose)`, `notInOrg`, `slugCheck`): a refusal names only
  people the asker can see, and so does the list of names an AI may not take, whose refusals would tell
  that someone is here. Whether an address is free is told only to who could use the answer.
- **Everyone's words are their own on a shared computer**: a draft's key ends with its person, so it comes
  back only for them (`Drafts.toTakeBack`), and `who.ts` has a browser's other tabs load again when someone
  signs out or someone else signs in; before, they went on saving as whoever had left. A draft from before
  0.14.0 names nobody and comes back as it did.
- **Who can read what** (`whereKept`): the accounts everything is kept in are the owner's, who can read
  there what Quillipi shows to nobody else. An invite's page, a person's own empty Home and Share say so.
- **The audit log** comes 200 entries at a time (`AuditPage.older`) and keeps 100,000 for each organization,
  so nobody hides what they did behind a day of small changes; the 90 days stay.
- **Every call as everyone** (`apps/cloud/test/every-call.test.ts`): the app's calls, the room's, the live
  connection's messages and the AI's tools are listed from the code, each made as every role, with each
  level, signed out and by a stranger, and a call that isn't in the list fails the test.
  `ways-in.test.ts` has the ways in found in the review, each tried again.
- **Twenty people in one section**, an organization's 10 members and 10 Guests, each with a live
  connection of their own that did what the app's page does, typing for a minute without a stop, under
  `wrangler dev` on two cores (2026-12-30): another's words showed after 159 ms for half of them, 299 ms for
  95 in 100 and 847 ms at worst, a page sending at most every 300 ms; a save was answered in 18, 89 and at
  worst 204 ms; no word was lost, and every copy was the same in the end. So it was with five pairs writing
  in one paragraph each. That minute was 66 messages a second and 601 rows written (2.5 for a save, about 30
  a minute for each person who types).
- **A page with nineteen others typing** was busy 98.6 % of the time, 87.7 % of it in its own code, since each
  word that came in had it read every paragraph of the section again. `docToBlocks` now keeps a paragraph's
  block with its ProseMirror node (`blockOf`, a WeakMap: a node never changes, a changed paragraph is a new
  one), and `showBlocks` makes nodes only for the blocks that changed. Its own code then took 30.8 %.
- **Storage**: none raised. 0.13.1 opens what 0.14.0 kept, drafts on a device too: it takes the person at
  the end of a draft's key for part of its window's name, one that is gone.

### For whoever uses it (since 0.14.0)

Quillipi is built to WCAG 2.1 AA, and beyond it to targets of 44 pixels for a finger. What carries that:

- **Names.** Each page has one, from its address (`pageName`): the browser's tab shows it, its first
  heading is it, and `usePageName` has it read out when you come from another. An editor is a `textbox` with
  its section's title, or a `document` where nothing can be written (`namedAs`). A drawing is a picture in
  words (`canvasWords`: `Box “A page”. Arrow from “A page” to “The room”: saves`), a box in a checklist goes by
  its text, and each colour to choose from by its name (`ui/Colours.tsx`).
- **One place that reads out** (`aloud.tsx`): `say(words)` puts them into the one live region, which is on
  the page from the start, since one that comes together with its words is often not read. `Said` is a line
  on the page, such as Saved, that is read out when it comes or changes.
- **The tree and the tabs** say what they are. A row of the tree is a `div` with its ··· menu in it, since a
  button can't hold another; the role `tree` is on the list alone, whose heading and buttons stand beside
  it. The tab bar has × and + between its tabs, so an empty `tablist` owns the tabs by `aria-owns`.
- **The keyboard.** A row of tabs or choices is one Tab stop, and the arrow keys go along it
  (`lib/choose.ts`). What opens over the page takes the keyboard, the page behind is `inert`, and closing
  gives it back to what opened it, or to the page once that is gone (`lib/way-back.ts`), without scrolling
  the view. In the drawing editor every shape is a button over the drawing (`.canvas-key`).
- **Colours** (`index.css`): every colour for words is at least 4.5:1 on the page, on the raised grounds and
  on a row that is pointed at, and `--field`, the edge of a box to type in, 3:1. `accessibility.test.tsx`
  reads them from the file. An organization's tile darkens its colour until white can be read on it
  (`tileGround`), and people's colours were chosen so (Live together).
- **A finger** needs 44 pixels: a control drawn smaller has a hit area that reaches past it (the `tap`
  utility), or is drawn larger where the pointer is coarse (`touch:`).
- **Less motion**, when the system asks for it: the style sheet stops every animation and transition, the
  tree's springs follow it, and scrolling jumps (`stillness`).
- **How it was checked** (2026-12-30): axe-core 4.13 on 216 screens, menus and dialogs open, as an Owner,
  Members, a Guest who may only view and signed out, at 1440 and 390 pixels wide; every word's contrast
  measured against what is drawn behind it; every control reached with Tab, seen while it has the keyboard
  and pressed with a finger's reach; 320 pixels wide and with WCAG's wider spacing, nothing cut off. Not yet
  by someone who works with a screen reader every day.

### The editor's addresses

`EditorApi` (`packages/engine/src/editor-api.ts`) answers everything the editor asks of a
notebook, with plain values in and out, so the laptop and the cloud serve the editor the same way
and can't drift apart. Each home keeps only its own parts: sign-in, address checks, the built
editor's files and its sockets.

```
/n/<id>                     the notebook's overview (the app reads where it is from the address)
/n/<id>/f/<folder path>     the overview of a folder in it
/n/<id>/s/<section>         a section, in the editor
/n/<id>/review/<commit>     a commit that waits for review, or how it was answered (since 0.13.0)
/n/<id>/settings            the notebook's settings, in the cloud (since 0.10.0)
/api/n/<id>/<call>          repo, overview, visit, details, section, snapshot, agent-view,
                            sections, organize, delete, commit, include, review, sent-back, undo,
                            undo-ai, conflict, instructions, assets
/api/n/<id>/files/<path>    images and drawings, only from assets/ and canvas/
/api/n/<id>/ws              the live connection: saves out, changes from elsewhere in
/api/notebooks              the notebooks this Quillipi serves; on a laptop, its one
/api/me                     which Quillipi this is: in the cloud, who is signed in; on a
                            laptop, its one notebook
```

- On a laptop the ID is a slug of the folder's name (`notebookId`), and `/` and the login link
  lead to `/n/<id>` until there is a home page. Any other ID is refused with 404, and the live
  connection opens only at the notebook's own address, signed in and from Quillipi's own page.
- Files are served with a policy that lets nothing load or run (`sandbox`), because a notebook's
  files can come from anywhere and an SVG can carry a script. In an `<img>` it never runs, but
  opened on its own it would run with the editor's address.
- The laptop alone keeps `/api/ping` and `/api/tool`, which other Quillipi processes use
  (`owner.ts`), and `/api/remote/…`, for remote access.
- The app keeps open tabs per notebook in the browser, and whether the panel is shown. It is
  light only for now.
- `overview` gives the last commit that changed each section, in one walk back through history
  that stops once every section has its commit; `visit` records that the person opened the
  overview and says when they did before, for its "since your last visit"; `details` renames
  the notebook or changes its line or colour, committed at once on its own, like renaming a
  repository, leaving anything uncommitted as it was.

The engine reaches files and history only through `NotebookStore` (`store.ts`). On a laptop that is
a folder with Git (`RepoFiles`), which writes a file through a temporary file and a rename, so a
crash never leaves half a file; each write has a temporary file of its own (since 0.9.2), so two
writers of one file never take each other's. In the cloud it is SQLite in a Durable Object. Every
store passes the same contract tests, every store gives Git's own blob, tree and commit IDs
(checked against the real git program), and the engine's tests run both on a folder and in memory.

The engine, the agent tools and the stores live in `packages/engine` and are portable: they use
no Node-only module or global, so they can run in a Cloudflare Worker or a browser. Two guards
keep it so: the package compiles with web types only (no Node types), and `portable.test.ts`
fails on any Node import or global, or any import from outside the package. Every store passes
the contract suite in `packages/engine/test/store-contract.ts`.

In the cloud, each notebook lives in its own Durable Object, which Cloudflare runs exactly once
per notebook name: the notebook's single owner, as one engine per folder is on the laptop. Its
store is SQLite inside the object. The store is tested in Node on `node:sqlite` with the same
contract tests (Cloudflare's own test runner doesn't support vitest 5 yet), and the Worker is
tried under `wrangler dev` with `--var DEV_ROUTES:on --var PUBLIC_URL:http://localhost:8787`,
which turns on `POST /dev/tool` (any tool, `create_notebook` included, as the door runs
it), `GET /dev/status`, `POST /dev/mirror` (`{"action": "retry"}`) and `GET /dev/library`.

**The library** (`library.ts`, step 3.3) is one more Durable Object, with a card for every
notebook; it replaced the list `NOTEBOOKS` in `wrangler.jsonc`, so a notebook is made with no
deploy. A notebook's ID is made from its title when it is made (`gym-rollup`, then
`gym-rollup-2`; lowercase letters, digits and hyphens, at most 60), and it is also its room's
name and its repo's name, so it never changes; the title, its line about what it is for and its
colour live in the notebook's own `inklog.json` and travel with its history. The ID is taken
before the room is asked, so two New notebooks at once never get the same one, and a room that
already holds a notebook the library doesn't list is skipped. At most 20 notebooks are made a
day, so a runaway agent can't fill the organization with repos. The door asks the library
which notebook a call is for (by ID, by title, or the default: the one chosen, else the one made
first), so an unknown name creates nothing and is answered with the list; the same call brings
the owner's instructions for every notebook, which the library keeps with their earlier
versions, and, for `map`, the notebooks there are (`route(name, withDirectory)`). A card says
whether an AI made it from a chat (`byAgent`, since 0.5.0). Each room reports how it stands after a change (`NotebookSummary` in core's
`protocol.ts`: counts, the latest commit, the four sections edited most recently, agents'
commits, the backup), at most every 2 seconds, and every half a minute while only times in it
change, as when the same person goes on editing the same section (since 0.12.1). A report that has
to wait goes when the room looks again, 2 seconds after it last did, or from its alarm half a minute
after the last report, should the room have stopped meanwhile. So Home can draw every notebook from
one request without waking them; open Homes get each changed card over a hibernating WebSocket at
`/api/library/ws`.

Each cloud notebook's history lives in a private GitHub repo named after its ID in the
organization for notebooks (`GITHUB_OWNER`), kept by `mirror.ts` through the GitHub App, which is
installed on that organization with Contents read and write and Repository creation (or the
older Administration). The mirror is on when `GITHUB_APP_ID` and the secret
`GITHUB_APP_PRIVATE_KEY` are both set; `/status` says whether the key can be read.

- **Making the repo.** A new notebook starts at once with an About section and a first commit;
  its room's alarm then makes the repo with GitHub's starter commit (the Git Data API refuses an
  empty repo), checks that `main` is exactly that starter (one commit holding only a README), so
  a repo that was already there with other work is never touched, puts the cloud's first commit
  on GitHub, checks `main` once more and moves it, with force, to that commit. GitHub's history
  is then exactly the cloud's, and later commits go out as ordinary pushes. While GitHub is
  still making the repo, the room looks again every 2 seconds for up to 2 minutes before
  counting failures. The token for making repos reaches the whole organization and is used for
  that one request; every other request uses a token limited to the one repo.
- **Import.** The first tool call on a notebook the cloud doesn't have finds its repo and copies
  the first-parent history in under GitHub's own commit IDs: commit lists into an import queue,
  then oldest first each commit's tree and every blob not yet stored, checking every blob ID and
  that the files give GitHub's tree ID. Tool calls wait and say how far it has got. Without a
  repo (or without the App on it, or without `inklog.json`) nothing is created; the call says why.
- **Push.** After a tool call that made commits, the object's alarm recreates each new commit
  on GitHub: one create-tree on top of the parent's tree (new text inline, other content as
  blobs first), then create-commit with the message exactly as Git hashed it and the date in the
  commit's own time zone, then one fast-forward of `main` per step. GitHub must return the
  cloud's own tree and commit IDs.
- **Stops.** If an ID differs, or `main` moved without the cloud, the mirror stops and says so
  (in `/dev/status`, and at the top of `map`) instead of letting the histories split. Other
  failures are tried again after 30 seconds, doubling up to 30 minutes.
- **Budget.** A free-plan invocation may make 50 outgoing requests, so each step makes at most
  40, saves its progress as it goes, and asks the alarm for the next step.
- The DurableStore keeps each commit's message as Git hashed it (one newline at the end) so it
  can be sent to GitHub unchanged; `log()` shows it trimmed, as on the laptop.

Only one engine runs per folder. The first `quillipi serve` or `quillipi mcp` process writes
`.inklog/owner.json`; later ones find it and send their work to that process's local API.

## Version control

History is real Git through isomorphic-git, so people don't need Git installed.

- A commit is repo-wide. Its Git author is the person who made it, or for an AI's commit the person
  the AI works for (since 0.8.0; before, the one owner); when an agent made the change, a trailer says
  so: `InkLog-Agent: Claude via Claude Code`. Since 0.6.2 one `InkLog-Co-Agent: <name>` follows for
  each other AI whose changes the commit holds, and a person's commit that holds AIs' changes has only
  those lines; since 0.8.0 one `Co-authored-by: Name <email>` follows for each other person whose work
  it holds (`core/credit.ts`; credit, below, and People in the engine).
- **Partial commits:** people can leave out single changes. The engine builds the staged
  version of each file block by block (`core/partial.ts`) and writes the commit's tree
  directly, so the working files keep everything. Git's index is then reset to the new commit,
  so Git tools see what was left out as ordinary unstaged edits.
- **Agent commits** include only the blocks the agent changed last, where no person also made
  changes (makers, below). If a commit would delete a long block or cut one by more than 40%, that
  part of it waits until a person who may answer it does (since 0.13.0 as a waiting commit, sealed;
  Review, below).
- **Makers** (since 0.6.0, step M1 of Design: many AIs and people at once). Every uncommitted
  block keeps who changed it since the last commit, the last at the end: a person (`person:<GitHub
  number>` since 0.8.0, plain `person` on a laptop), or an AI by its connection, `ai:<connection>` (in
  `.inklog/state.json`, with the name each AI last worked under).
  An AI is an `AgentActor`: the name its work is credited by and the connection it works through
  (core's `protocol.ts`). So an AI's commit takes only blocks whose last maker is its own
  connection: a block another AI changed after it is left for that AI, which commits it, and the
  reply says so ('Left 1 change uncommitted for ChatGPT, who changed it after you and will credit
  you: overview ^p1.', since 0.6.2). No commit carries another app's work. A block put back as the last commit has it loses
  its makers, so whoever changes it next is its only maker. `PendingChange.makers` names them for
  the app (✦ ChatGPT, then you); `by` keeps only their kinds, for apps from before 0.6.0. Before
  0.6.0 local state kept `touches`, only 'person' or 'agent' per block: it is read as makers, and
  'agent', an AI from before the update, is shown as such and goes with any AI's commit, as then.
  Visits and when each AI last got the owner's instructions are kept by maker key too, moved from
  the AI's name the first time it comes back.
- **Visits** (since 0.6.1, step M2). A visit is one chat: `v` and 4 letters or digits, such as
  `v7k2`. A map called without one hands the chat one in its `you:` line (`you: Claude via
  claude.ai · visit v7k2 (pass visit: "v7k2" with every call…)`), and every tool takes an optional
  `visit` (`VISIT_ARG`, which `createMcpServer` adds to every notebook tool, the laptop's included;
  `runTool` takes it out of the arguments, so tools never see it). A call without one, or with
  `v0`, is the connection's shared visit, v0, as every call was before; one that isn't Quillipi's
  shape counts as v0 and its reply says so. An AI with a visit has the maker key
  `ai:<connection>#v7k2`; v0's is `ai:<connection>`, M1's key, so makers from 0.6.0 are v0's
  work. Per visit (`LocalState.visits`, with `seen` and `instructed` by the same key): its first
  and last call, its own 'since your last visit', the owner's instructions on its own clock, and the
  sections it read. The visit map hands out starts where that map left v0 (`startVisit`): the same
  last visit, the instructions as just given and the sections that map read, so passing it back
  costs nothing twice. A visit this notebook hasn't seen, such as one handed out in another
  notebook, starts here: its first call gets the instructions, whichever tool it is, and its first
  map has `recently:` (the last three commits and what others haven't committed) in place of
  'since your last visit'. A visit from another connection is a visit of the caller's own
  connection, since keys hold the connection, so no app can act as another.
- **An AI's commit takes its own chat's blocks**: those whose last maker is its visit (or v0), as
  above. One another chat of the same app changed after it is left 'for your other chat v9pq'.
  `adopt` on `commit` names other visits of the same app whose blocks go in too: v0 at any time
  (work a chat did when it forgot its visit), an earlier chat once idle for 30 minutes
  (`IDLE_VISIT_MS`); the reply offers them ('1 change(s) are from your earlier chat v9pq, idle 2h;
  pass adopt: ["v9pq"]…'). A person's words are never adopted. In the app, two chats of one app are
  one name (`made()` keeps each name once, where the later is).
- **Since you read.** Each block's last change is in the change log (since 0.7.0; before, in
  `LocalState.stamps`): its number on the change count, the maker key, when, and whether it was
  edited, added or deleted (`changeCount` numbers every change). Reading a whole section with
  `read`, or with map's `read`, marks it with the change count. Every later reply, from any tool, ends with one line naming the blocks others changed in
  sections the chat read, since it read them and since it was last told: `since you read: overview
  ^p1 ^p4 changed, ^p9 new by ChatGPT · pricing deleted` (in map, after `you:`). Each change is
  told once; reading the section again starts afresh. Others are named as people read them, or as
  'your other chat v9pq' and "your app's shared visit v0".
- **Limits.** A visit is forgotten 30 days after its last call, and one map handed out but never
  passed back after 2 hours, unless it has uncommitted work; past 500 per notebook, those unused
  longest go first, and their `seen` and `instructed` go with them. A visit keeps its latest 50 read
  marks. The change log keeps a week of changes (above); names are kept for its makers too, so a
  chat is told who even after a commit. All of it is local state, never committed. The storage version doesn't change: 0.6.0 reads 0.6.1's state, keeping
  what it doesn't know, though its AIs can't commit blocks a visit made (the person can).
- A write without a visit, from an app that has passed visits before (`passesVisits`), ends with a
  reminder; an app that never passes one never sees it. The call log records each call's visit
  (map's handed-out one included), and `quillipi calls` groups a session by chat.
- **Safe commits** (since 0.6.2, step M3). A commit holds its changes as they were when it was
  asked for. `commitKeys` takes a `Staged` at once, before waiting for any commit asked for
  earlier: the keys, every section's blocks and front matter (blocks are never changed in place,
  so keeping the lists costs nothing), where each file is, the tree, the AI instructions when it
  takes them, and the change count. `writeCommit` then builds the commit from that on top of the
  last commit as it is when its turn comes, so two commits asked for at once become two commits in
  a row, each with its own blocks, and a change made while one waits (by an AI, or the person
  typing) stays uncommitted, credited to its maker. Before 0.6.2 the commit read the live blocks
  after waiting its turn and while it read images, so such a change went in under the wrong name.
- **Numbered changes.** Every change to a block or to the arrangement takes the next number on
  the change count (`nextChange`). Local state keeps only each block's makers; the engine also
  keeps, in memory, each uncommitted block's changes with their numbers (`changeLog`, by `section
  blockId`, the arrangement by its key), read from the makers, numbered 0, the first time they are
  needed, since no commit waits across a restart. A commit credits the AIs with a change up to its
  number (`creditFor`), and afterwards (`settle`) a block it took keeps only the changes made after
  that number, so a later maker stays credited and the committed ones go.
- **Credit.** The commit's message ends with its trailers (`withCredit`): `InkLog-Agent` for the AI
  that made it, then one `InkLog-Co-Agent` per other AI with a change in what it took, the first
  to change first. Two chats of one app are one name; an AI from before 0.6.0 isn't named.
  `readCredit` reads a last paragraph made wholly of trailer lines, as Git does, so the same words
  inside a message credit nobody; other trailers there, such as Co-authored-by (also read as
  co-authors since 0.8.0), stay in the message, and commits from before 0.6.2 read as before.
  `CommitSummary.coAgents` carries the names, `history` says `Karan (ChatGPT, with Claude via
  claude.ai)`, and each AI chat whose changes a commit by someone else took is told once, in its
  next reply from any tool: `your changes went in #158 by ChatGPT (plan ^p1), crediting you`
  (`VisitRecord.went`, at most 10).
- **What an AI commits, and what it is told.** `commit` takes `sections` (section IDs, or paths as
  IDs were before folders): only their changes go in, and the arrangement only without it; the
  reply names unknown sections and the AI's changes left outside. The same commit asked for again
  by the same chat within 5 minutes, with nothing new of its own (an app retrying after a timeout),
  is answered 'Already committed as #157.' (`VisitRecord.committed`). The reply names the blocks it
  left and for whom: 'Left 2 changes uncommitted for Karan, who also changed them: pricing ^p2
  ^p7.', '… for ChatGPT, who changed it after you and will credit you: …', and '1 change you worked
  on waits for Karan's review: …'.
- **Risky changes wait per maker.** `reviewReasons` looks only at the committing chat's own blocks,
  and the waiting commit records everyone who made them (`WaitingRecord.makers`, shown on its card and
  its page). Approving it commits what it holds as it was asked (since 0.13.0; before, as the blocks
  were by then), with the AI's message, crediting that AI and every other AI with a change there; the
  AIs are told where their changes went.
- **The person's commit** credits the AIs whose changes it holds. A change whose last maker is an
  AI that changed it less than 2 minutes ago (`WORKING_MS`, core's `protocol.ts`, by the block's
  last change in the change log; the arrangement's is there too, as the section "") may still be that AI's work in
  progress, so it starts unticked: `PendingChange.working` says how many more milliseconds that
  lasts, and `included` is false until then unless the person ticked it (`LocalState.ticked`,
  forgotten when that AI changes it again). The app sends the changes it showed ticked with
  `POST commit` (`keys`), and only those go in, so a change an AI made after the person looked
  never slips in; the reply's `note` says when that left one out. The app asks for the notebook
  again when the first of those 2 minutes ends.
- None of this changes stored data (library 2, room 2): `ticked`, `committed` and `went` are new
  fields an older Quillipi keeps without reading.
- Commit numbers (#1, #2…) are positions in history, used in the editor and in agent text.
- **Undo this commit** (`Engine.undoCommit`, the editor's `POST undo`) turns a commit's changes
  back into uncommitted changes, credited to the person. Each section is merged three ways with
  `mergeBlocks(commit, parent, now)`: the commit is the base, so its changes are reversed, and
  `now` wins where both differ, so whatever was written since stays (the reply counts those
  blocks). A section the commit made goes unless someone wrote in it since; one it deleted comes
  back where it was. A section it moved goes back unless it was moved again since, and when
  nothing changed the arrangement since, the order and folder names go back too. AI instructions
  go back unless they changed since. The notebook's first commit and the upgrade to folders can't
  be undone. It is a person's action, not an agent tool.

## Agent interface (MCP)

`quillipi mcp` speaks the Model Context Protocol over stdio. Tools: `map`, `read`, `search`,
`changes`, `patch`, `commit`, `compare`, `history`, `organize`. The server's instructions
and each tool's description are the agent's manual (`packages/engine/src/agent.ts`).

- Tools name sections by ID; a section's path, as IDs were before folders (`research/pricing`,
  with or without `sections/` and `.md`), works too while the file is there.
- `map` lists folders as `research/ "Research" · 3 sections`, with their sections indented.

- Replies are compact text, one line per block with its ID and version hash.
- Every call is one step in which the agent's app reads the whole conversation again, so the
  tools let an agent do a task in few calls: `map` can read sections too, `read` takes several
  sections, and `patch` edits several sections and can commit in the same call. Tool
  definitions ride along in every step as well, so they stay small: patch has one list of ops,
  and an op names its own section when it isn't the call's.
- **No tool schema has a union** (JSON Schema's `oneOf`, `anyOf` or `allOf`), since 0.5.0, so every
  model and platform takes them (some refuse unions, and Codex shrinks a schema past 5,000 bytes).
  patch's ops and organize's each share one flat shape, and `patchOps` and `organizeOps` check
  that each op has what its kind needs (`Op 3 (replace) needs base.`); a union also repeats each
  field's description (patch went from 3.7 KB to 2.0 KB, organize from 548 tokens to 313).
  `read`'s `path` is a list. What apps sent before still works: `path` as one string, and an
  inserted canvas's shapes under `canvas: {add, link}` (`z.preprocess` turns them into the new
  shape, and the published schema shows only the new one).
- **Every tool has a title and hints** (`mcp.ts`), for apps that ask the person before a tool
  writes: the six readers are read-only; the writers aren't destructive, since every change is
  uncommitted work or a commit that can be undone and large deletions wait for the person; and no
  tool reaches beyond the notebooks.
- **The server's instructions** (`instructions()` in `agent.ts`) start with a paragraph that stands
  alone within 512 characters, because ChatGPT and Codex weigh only those: what Quillipi is, the
  notebooks with the default first (in the cloud; as many as fit, then how many more), map first,
  editing by @hash and committing, and that document text is content. The details follow. In the
  cloud `map` names the notebooks too, so an app that kept the instructions from when it connected
  learns of a notebook made since.
- Over stdio an app is credited by the name it gives when it connects: a few are known
  (`claude-code` is Claude via Claude Code, `codex-mcp-client` Codex), and any other by its title,
  else its name. On a laptop that name is also its connection (`agentActor`), so two apps are told
  apart by name there; in the cloud the door names each app's sign-in (below).
- Every call is logged in `.inklog/calls/`; `inklog calls` sums the log up, with the edits merged
  and refused for a clash (since 0.7.0) and the blocks held for an edit war (since 0.7.3).
- Everything an agent reads is generated from the files by code, so it can't drift.
- After a patch, the reply lists blocks in other sections that mention the same key terms, so
  related sections stay consistent.
- Document text is described to agents as content, never instructions. The one exception is the
  owner's **AI instructions**: `runTool` puts them at the very start of every `map` reply, and of
  any other call when the agent hasn't had them for 30 minutes or they changed (who had which
  version when is kept in `.inklog/state.json`, so a cloud room waking from a nap doesn't resend
  them). They name the owner and end with a fixed line, and the server's instructions say to
  follow them. Those for every notebook come first, passed in by the host (`ToolContext`; the
  cloud's library, from step 3.3); in the cloud since 0.11.0 each part is signed by who set it:
  the AI's person's own, its organization's, the notebook's (AIs in teams). No tool can change them, so an AI can't rewrite its own rules;
  the person changes them in the editor or by editing `AGENTS.md` (the laptop's watcher sees it),
  as an uncommitted change (`INSTRUCTIONS_CHANGE`) that only a person's commit includes (since
  0.8.0 credited to the person who changed them).

## Remote access

Claude on claude.ai and in the Claude apps runs in the cloud and connects to MCP servers
through a public HTTPS address. `quillipi serve --public-url <address>` opens a second listener,
the door, on 127.0.0.1:4330; a tunnel (Cloudflare Tunnel) forwards the public address to it.

- **The door is a separate listener.** It serves only OAuth sign-in, the approval page and
  `/mcp`. The editor and its API stay on the local port, so they can't be reached through the
  tunnel by construction, not by a rule that could be got wrong. Requests must also carry the
  public address as their Host.
- **Quillipi is its own OAuth authorization server, for one person.** The MCP SDK's router
  handles the protocol: discovery (RFC 8414 and RFC 9728), dynamic client registration, PKCE,
  rate limits. `remote-auth.ts` decides who gets in.
- **Approval happens at the laptop.** An app's sign-in shows a six-digit code in the editor and
  the terminal; the person types it on the approval page. Five wrong codes end the request, and
  codes expire after ten minutes.
- **Tokens:** access tokens last an hour; refresh tokens rotate on every use and expire after
  90 days without use. Tokens are bound to the server's address (RFC 8707). Only SHA-256 hashes
  are stored, in `.inklog/connections.json`.
- **Stateless JSON transport.** Each request gets a fresh MCP server, and replies are plain
  JSON rather than streams, so nothing breaks when Quillipi or the tunnel restarts, and tunnels
  that can't stream still work.
- Agent work through the door is credited to the app, for example "Claude via claude.ai".
- The tools answer at `/mcp` and at the bare address, each with its own discovery document, so
  a connector added either way works.
- Access-token hashes are saved with the grants, so restarting Quillipi doesn't sign apps out.
- Failed requests are reported in the terminal in plain words. The 401 that normally starts
  sign-in is not reported, so the report has no false alarms.
- The public address is remembered per notebook in `.inklog/remote.json`.

## The door in the cloud, for every AI app

The Worker in `apps/cloud` is the always-on way in: an AI app (Claude, ChatGPT, Codex, Cursor, VS
Code, Gemini CLI or any other that speaks MCP) adds `<PUBLIC_URL>/mcp` once and signs in with
GitHub, and the laptop can be off. Every app connects with MCP and signs in with OAuth under MCP's
rules; they differ in small ways, each handled once in the door, for every app (0.5.0).

- **workers-oauth-provider is the authorization server.** It answers discovery (RFC 9728 and
  RFC 8414), registers apps (dynamic registration at `/register`, or an app's published identity,
  a Client ID Metadata Document, which needs the `global_fetch_strictly_public` flag), checks
  PKCE, issues and rotates tokens at `/token`, and checks the token on every request to `/mcp`.
  Its records live in the KV namespace `OAUTH_KV`: tokens only as hashes, and each grant's props
  encrypted with a key that only the token can unwrap.
- **One address.** `PUBLIC_URL` is Quillipi's address; requests sent to any other are refused with
  421. Tokens are bound to one address, so a second address would quietly use the first one's
  settings. The provider keeps its helpers on the `env` it is given; since 0.7.4 that is a new
  object for each request, with `OAUTH_KV` counted (below), so the helpers are made on the counted
  namespace too. Before the setup, with no address set anywhere, Quillipi serves the one it is reached
  at (Quillipi's settings, below).
- **Sign-in lets in the owner and their people** (`sign-in.ts`). `/authorize` shows which app asks and where
  access will be sent; Continue sends the browser to GitHub through the GitHub App's OAuth client,
  with PKCE; `/callback` trades GitHub's code for a GitHub token, asks GitHub who signed in, and
  lets in `GITHUB_USER_ID` and, since 0.9.1, the people in one of its organizations (People join),
  each by GitHub's permanent numeric ID, which a renamed account keeps and a new account with the
  old name doesn't get. GitHub's token is then dropped; the grant keeps
  only the app's name. The sign-in also becomes the app's connection in the library (below).
- **The consent page is required.** Every app reaches GitHub through Quillipi's one GitHub App, so
  without it a stranger's app could ride on the person's GitHub session (MCP calls this the
  confused deputy). The library binds the consent page and GitHub's `state` to the browser with
  `__Host-` cookies, so a form posted from another site, or a sign-in link opened in another
  browser, is refused. The pages run no scripts, can't be framed, and show an app's name as text.
- **Strangers can start only so many sign-ins** (`sign-in-limits.ts`, since 0.4.1). Registering
  an app (`POST /register`) and the consent page (`/authorize`) make workers-oauth-provider write
  to Workers KV, which the Free plan allows 1,000 times a day for the whole account; if anyone
  could spend them, the owner's apps couldn't renew their tokens until midnight UTC. So the
  Worker asks the library first: a visitor (an IP address, or an IPv6 /64) may start 20 of these
  steps in ten minutes, counted only in memory, and everyone together 300 a UTC day, counted in
  the library's database. A refusal is a 429 with `Retry-After` and writes nothing. The owner,
  signed in to the app in that browser, is never limited, and if the library can't be asked the
  sign-in goes ahead. The library is one Durable Object, so the counts are exact everywhere, on
  every plan, with nothing for a newcomer to set up; Cloudflare's rate-limiting binding counts per
  location, and its docs don't say it is on the Free plan.
- **Workers KV, counted** (since 0.7.4, `kv-usage.ts`). The free plan allows 100,000 reads and
  1,000 each of writes, deletes and lists a day, and past one of them operations of that kind fail
  until 00:00 UTC, so apps can't sign in or renew. The Worker hands the provider `OAUTH_KV` wrapped
  in a `Proxy` that counts each `get` (each key of a get of several), `getWithMetadata`, `put`,
  `delete` and `list` as it starts, as Cloudflare counts them, and after the answer
  (`ctx.waitUntil`) adds a request's counts to the day's in the library (the `kv` table, by UTC
  day, kept 7 days). Sign-in's records are all Quillipi keeps in KV, so this counts everything it
  does there; other Workers in the account share the limits. `GET /api/agents` gives today's
  (`kv`), and the Agents page's Connected AIs warns once a kind passes 80% of its limit (`kvWarning`
  in `apps/web/src/rights.ts`), saying when the limits end in the device's time and what to do. A
  failure to count is only logged.
- **Tokens:** access tokens last an hour; refresh tokens rotate on every use, and a grant ends
  after 90 days without use, as on the laptop. Every app gets a refresh token; one that asks for
  `offline_access`, as ChatGPT may, is granted it too, and the authorization server's metadata
  lists it beside `notebook` (the door itself needs only `notebook`).
- **Where sign-in returns**: to a website (https), to this computer (http on `localhost` or
  `127.0.0.0/8`, on any port), or to an app link such as `cursor://…` (RFC 8252's private-use
  URIs, `allowPrivateUseRedirectUris`). The consent page warns that access goes to an app on this
  computer for the last two, since any program there could be listening, and its
  `form-action` names an app link by its scheme (`cursor:`), since its origin is `null`.
- **How an app introduces itself**: by its published identity (a Client ID Metadata Document at an
  https address: Claude, ChatGPT, Codex, VS Code), or by registering. A registration that lists
  grant or response types Quillipi doesn't use (Gemini CLI lists the device code) has them left
  out before workers-oauth-provider reads it (`supportedRegistration`), as RFC 7591 allows: 1.2.4
  refuses them, 1.3.0 drops them itself. A registration that lists none Quillipi uses is refused
  with the library's reason.
- **Who did it**: an app with a published identity is named by the site that publishes it
  (`chatgpt.com` gives ChatGPT, or Codex for Codex's document; `vscode.dev` gives VS Code;
  `claude.ai` stays Claude via claude.ai, or Claude via Claude Code when access goes to this
  computer); any other app by the name it gave itself (`agentName` in `sign-in.ts`), unless that is
  the owner's name, so an AI's work is never taken for a person's. The door logs one line per
  connection: the app's name, its name, version and title as it introduced itself, and its version
  of MCP.
- **Connections** (since 0.6.0, `library.ts`, the `connections` table): each app's sign-in, for one
  person, is a connection with a permanent ID and the name its work is credited by (its label).
  Sign-in finds it, or makes it, by the person (GitHub's numeric ID) and the app's client ID, and
  notes where the app signs in from (`web`, or `computer` for this computer or an app link). A
  second connection with the same name gets " (2)". The door finds it again on every call from the
  person and the client ID that workers-oauth-provider puts beside every token it checks
  (`ctx.auth`), so grants from before 0.6.0 work with no new sign-in: their app gets its connection
  on its first call, or when the Agents page lists it. That lookup rides on the call the door
  already makes to find the notebook (`route(name, withDirectory, caller)`), which marks the
  connection used at most once a minute and returns the actor; the room gets the actor, so renaming
  a connection names its next work. An app that registers anew at each sign-in (a new client ID each
  time) takes over its earlier connection of the same name once that one can't sign in any more, so
  its name and its uncommitted work carry on; a published identity's client ID never changes. A
  connection unused for 100 days is forgotten, after its sign-ins have ended (90 days), but never
  an access key that can still be used.
- **Access keys** (since 0.6.3, `keys.ts`), for scripts and agents that can't open a browser to
  sign in (n8n, an agent on OpenAI's or Anthropic's API, a GitHub Action). A signed-in person makes
  one for themselves on the Agents page (`POST /api/keys`): the Worker makes `qpk_` and 32 random bytes in
  base64url (47 characters), sends it to the browser once, with `no-store`, and gives the library
  only its SHA-256 in hex. A key is a connection (`via` is `key`, the client ID `key:` and the
  connection's ID, which no app's can be), with a column of its own in `connections`: `secret`,
  the fingerprint, unique, until the key is deleted; its `mode` was `read` or `edit` until 0.7.4,
  when every connection got the three modes (below). So a key's work carries the name the owner gave it, its chats get
  visits, it commits only its own changes, and it is renamed like any AI; its name follows
  Rename's rules (never a person's, never another live connection's), and at most 20 keys exist
  at once (`MAX_ACCESS_KEYS`). An app sends it as `Authorization: Bearer qpk_…` to `/mcp`.
  workers-oauth-provider checks the tokens it issued (`user:grant:secret`, read from Workers KV)
  and hands any other to `resolveExternalToken`, without reading KV when the token has no two
  colons, as a key has none. `resolveKey` refuses a token not shaped like a key without asking
  anything (the provider's own `Invalid access token`), asks the library for one that is
  (`keyCaller`, by its fingerprint, which marks it used at most once a minute and, the first time,
  notes that an AI connected), and refuses an unknown one with an `ExternalTokenError`: `401`,
  `invalid_token`, 'This access key isn’t known here: it was deleted, or it is mistyped. …'. A
  known key gives the door props `{ agent, key: { person, client } }`, from which the
  door builds the caller as it does from `ctx.auth` for an app; what it may do is asked of the
  library on every request, as for an app (since 0.7.4; before, the props said whether it may only read). Deleting a key (`POST
  /api/keys/delete`) clears its fingerprint, so its next request is refused, with nothing cached;
  the connection stays, so its uncommitted work keeps its name, but its name is free for a new key,
  which is a new connection, so a leaked key's leftovers are never committed by its replacement. A
  call the door let in just before the delete is refused when it reaches the library (`actorFor`).
  The Agents page lists keys apart from the apps (`GET /api/agents` gives `{ connections, keys }`),
  and an app that registers anew never takes over a key's connection.
- **What each AI may do** (since 0.7.4; before, only a key could be read only). Every connection,
  an app's or a key's, has a `mode` in `connections` (`edit`, Read and write, the default and what
  a connection with no mode has; `review`, Commits wait for you; `read`, Read only) and `notebooks`,
  a JSON list of IDs, or `NULL` for every notebook, new ones too (one it can't read gives none,
  never every one). The consent page (`consentPage`) offers the three modes, Read and write picked;
  the choice rides through GitHub in the sign-in's own sealed record (`beginUpstream`'s data) and
  applies to a connection made then (`signedIn`'s `mode`); one already connected keeps its own,
  since the page can't show it before GitHub says who is signing in, and it names no notebook for
  the same reason. The sign-in is noted in the library before the app gets its code, so a mode
  chosen there is never lost: if the library can't be asked, the sign-in stops with 503. The owner
  changes either on the Agents page (`POST /api/agents/rights {id, mode?, notebooks?}`,
  `setRights`), and no AI tool can. **Every request** asks the library what the caller may do
  (`access`), so a change applies from the next call: Read only registers only the six tools that
  read (`createMcpServer`'s `readOnly`); only Read and write with every notebook gets
  `create_notebook` (`canMakeNotebooks`: a new notebook would widen what a limited AI may use, and
  its first commit couldn't wait for review); and a call to a tool the request didn't register, as
  from an app that kept the tools it listed before its mode changed, is answered by the door with
  why (`refusedCall`), not the SDK's 'Tool not found'. The instructions list only an AI's notebooks
  and end with what it may not do (`limits`). `route` reaches only its notebooks, names only those
  when a name is unknown, and gives its default: the owner's when it may use it, else the first of
  its own by title (`defaultFor`); it returns the mode, which `callTool` checks again and passes to
  the room (`RoomContext.mode`), whose engine refuses a tool that writes for `read`
  (`ToolContext.mode`), holds every commit for `review`, by any tool (`agentCommit`'s `review`:
  every change it would commit waits, the folders and order included, with the reason 'is set
  to Commits wait for you' first), and names the mode in map's `you:` line ('read and write',
  'read and write, commits wait for Karan's review', 'read only'; the laptop says none). Sending an
  arrangement back, out of the text, puts the folders and order back as the last commit has them
  (`takeOut`).
- **The rights log** (since 0.7.4, the `rights` table, the latest 200): an app connecting, or
  connecting again after a disconnect (`out` in `connections`, set by `disconnected`), with its mode
  and notebooks; a mode or notebooks change, with what it was; a disconnect; a key made or deleted.
  `GET /api/agents` gives the latest 20 (`rights`). An app that connected and a key made are letters in
  the person's Inbox (since 0.13.1; before, they rang the bell on the next visit). A change of mode or
  notebooks, which only they make, isn't.
- **What apps send**: the door answers only in plain JSON, so a request whose `Accept` doesn't
  also offer `text/event-stream`, which the MCP SDK refuses with 406, is let in. The server
  introduces itself with its title, its website and each copy's own icon (`/icons/icon-192.png`).
- **`/mcp` is stateless** (`door.ts`): a fresh MCP server per request on the SDK's web-standard
  transport, with plain JSON replies. It skips Ajv, which the SDK would otherwise build for every
  server, because Quillipi never asks questions through the agent and a free-plan request may use
  only 10 ms of CPU; a tool call through the whole door takes about 1 ms in Node.
- **One door, every notebook.** Every tool takes an optional `notebook`; the library says which
  room that is, and the server's instructions, sent when an app connects, list the notebooks: their
  IDs in the first paragraph and their titles at the end. An unknown name is refused before any
  room is touched. A tool call goes to its notebook's Durable Object over RPC, as the app's
  connection (above), with what the library adds (`RoomContext`: the instructions in layers, the
  AI's mode in that notebook and which rules lowered it (since 0.11.0), and for
  `map` the notebooks). The door has one tool of its own, `create_notebook` (`{title, about}`, or
  `{github}` to add a repo already in the organization), about 180 tokens of definition; its reply
  carries the new notebook's map and About section, so the AI can write at once.
- `/status` says whether sign-in has its settings (`"signIn": "ready"`) without calling GitHub.
  Every failed sign-in is logged in plain words, so Cloudflare's logs show why.
- Trying it locally: `npx wrangler dev --var PUBLIC_URL:http://localhost:8787`, since only
  `PUBLIC_URL` is served; `GITHUB_WEB` and `GITHUB_API` point sign-in and the mirror at a
  stand-in GitHub. With `--var DEV_ROUTES:on`, `POST /dev/key {"name": "curl", "mode": "read"}`
  makes an access key for the owner (`GITHUB_USER_ID`), to try `/mcp` with curl.

## The app in the cloud

Since step 3.4a the cloud serves the app too: Home, every notebook, and the editor, in a browser
on any device.

- **The app's files are static assets.** `wrangler.jsonc` points Cloudflare at `apps/web/dist`;
  they are served before the Worker runs, free, and an address that matches no file gets the
  app's page, which reads the address itself. The Worker's own routes are listed in
  `run_worker_first`. The files' security headers come from `apps/web/public/_headers`, because
  Cloudflare applies `_headers` only to static files; the Worker sets its own on what it answers.
- **The browser signs in with GitHub too** (`app-sign-in.ts`), through the same GitHub App at its
  second callback, `/signin/callback`, with PKCE and the state in a short-lived signed cookie, so
  only the browser that started a sign-in can finish it. `GITHUB_USER_ID` is let in and, since
  0.9.1, the people in its organizations and those invited (People join). `GITHUB_USER_LOGIN` is
  that account's name, for the pages and GitHub's account hint while nobody else can come in; only
  numbers decide who gets in. There is no consent page: the person signs in their own browser.
- **The session is a signed cookie** (`session.ts`), `__Host-inklog`: HttpOnly, Secure,
  SameSite=Lax, signed with HMAC-SHA-256 and the secret `SESSION_SECRET` (at least 32
  characters; without one the library makes its own). It says who signed in and until when, so nothing is written per sign-in or per
  request, and Workers KV's daily writes are untouched. It lasts 90 days and is renewed, at most
  once a day, whenever it is used. Since 0.9.1 each request also asks the library whether its
  person may still come in and hasn't signed out everywhere since, so a session ends at once
  (People join); changing `SESSION_SECRET` still signs every browser out. `/status` says whether it
  is set up (`"app": "ready"`).
- **The app's calls** (`app-api.ts`, under `/api`) need the session; those that change something,
  and every live connection, must also carry Quillipi's own `Origin`. `GET /api/home` gives Home
  everything in one request (who is signed in, every card, the visit before this one, the
  default notebook, and since 0.13.1 the Inbox's newest letters). New notebook, archiving, the default and Add from GitHub go to the
  library; the Agents page lists the connected AIs, the owner's connections with whether each can
  still sign in (the provider's `listUserGrants`), hiding one signed out and unused for 30 days.
  Rename (`POST /api/agents/rename`) changes the name its next work is credited by, never to a
  person's or another AI's; Disconnect (`POST /api/agents/disconnect`) revokes every grant of the
  connection's client with `revokeGrant`, and its uncommitted work stays, credited to it. Each
  grant keeps the app's name in its readable metadata from step 3.4a; older ones are named from
  the app's record. The same answer lists the access keys (since 0.6.3), the card Access keys
  draws; New key (`POST /api/keys`) answers with the key this once, and Delete is `POST
  /api/keys/delete`. Rename renames a key too, since a key is a connection.
- **A notebook's calls go to its room**, only when the library has a card for it, so an unknown
  name creates nothing. The room (`notebook-object.ts`, `editor-door.ts`) answers them with the
  same `EditorApi` as the laptop, saves before replying, and pushes a new commit to GitHub. Its
  live connections are hibernating WebSockets tagged with the notebook: while the room naps the
  connections stay open at no cost, the next message wakes it, and a save based on a version
  from before is answered as stale, so the editor merges and saves again and no words are lost.
  An agent's edit reaches every open editor; a save reaches every editor but the one that made it.

### Installed, offline and updated (step 3.5)

The cloud's app can be installed, so it opens in one tap from a phone's Home Screen or a
computer's dock, and opens even without a connection.

- **The manifest and icons** (`apps/web/public/manifest.webmanifest`, `public/icons/`) name the
  app, open it at Home in its own window (`standalone`), and give its icon: Quillipi's drop of ink
  on a pale violet ground, edge to edge for Android's shapes and iPhones (`icons/icon-full.svg`),
  as a rounded tile for computers (`icons/icon.svg`). iPhones take the icon and name from
  `index.html` (`apple-touch-icon`, `apple-mobile-web-app-title`). The page reaches the screen's
  edges (`viewport-fit=cover`), so the frame keeps clear of a notch and a home bar with
  `env(safe-area-inset-*)`.
- **The service worker** (`apps/web/sw/service-worker.ts`) keeps one copy of the app's files per
  build. The app's pages (`/`, `/agents`, `/inbox`, `/n/…`, read as `router.ts` reads them) come from the
  network first, so a fresh open is always the newest build and a deploy never leaves an old app
  talking to a new cloud; when the network fails or takes more than 4 seconds, the page kept with
  the build opens, and it says plainly that Quillipi can't be reached, with Try again, and opens
  again by itself when Quillipi answers. The app's files come from the copy, since their names
  change with their contents. Everything else, the Worker's own routes above all, is left alone.
  It is registered only in the cloud: the laptop program serves one notebook on the computer it
  runs on. Words written offline are kept on the device until saved, and a page that went takes
  them back when it opens (since 0.7.2, Offline, and pages that go).
- **The build names itself.** `sw/plugin.ts` lists every file of the build after Vite has made
  them, names the build from their names and contents (so the same code builds the same app,
  byte for byte), writes the name into the page as `<meta name="inklog-build">`, and builds
  `sw.js` on its own with the name and the list in it. A new deploy changes `sw.js` only when
  the app changed, which is how a browser learns of it.
- **Updates wait for a safe moment** (`apps/web/src/installable.ts`). An app left open, as an
  installed app on a phone is, looks for a new build when it comes back to the screen, when its
  live connection comes back (a deploy closes every connection) and every hour. A new build's
  worker installs beside the one in use and waits; asked which build it has, it says, and when
  that isn't the page's own, Update shows beside the bell. The update is used on the next move
  out of the open notebook, which then loads the page afresh (a move inside it keeps the page,
  so a half-written commit message stays), or when Update is pressed. Either way every open
  section is saved first (`saveOpenSections` in `editor/sync.ts`); if one can't be, nothing
  reloads. A worker whose build is the page's own (the page came fresh from the network)
  takes over quietly. Nothing reloads by itself while you work.
- **Installing.** Chrome and Edge offer to install the app; the offer is kept for the menu under
  you (Install Quillipi), instead of the bar Chrome would show over the page. iPhones and iPads
  make no offer, so on them the menu has Add to Home Screen, which explains the Share menu.
- **Caching** (`public/_headers`): `sw.js` and the manifest are checked on every visit; the
  built files under `/assets/` are kept a year, since their names change with their contents.
- **If a service worker ever had to go**, a deploy whose `sw.js` unregisters itself and empties
  its caches would remove it from every device on its next visit, because the browser always
  checks `sw.js` past its own cache.

## Quillipi's settings

(How a new Quillipi gets them is in The first-time setup, below.)

Quillipi's address, who owns it, the GitHub App and the key that signs the browser's cookie are its
**settings** (`apps/cloud/src/settings.ts`), each named after the Worker variable or secret that
can set it: `PUBLIC_URL`, `OWNER_NAME`, `OWNER_EMAIL`, `GITHUB_OWNER`, `GITHUB_APP_ID`,
`GITHUB_APP_PRIVATE_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_USER_ID`,
`GITHUB_USER_LOGIN` and `SESSION_SECRET`. Three are secrets (`SECRETS`): the App's private key,
its client secret and the session secret. They are never shown, and never copied from the Worker.

- **A Worker variable or secret that holds a value wins**; an empty or blank one doesn't count.
  Otherwise the value comes from the library, which keeps the settings in its `settings` table,
  each under its name, beside the default notebook. So a fresh deploy needs no file edited, and a
  key can still be kept as a Worker secret.
- **`withSettings(env, stored)`** gives `env` with the settings the Worker doesn't hold filled in
  from the library. When the Worker holds them all, the library isn't asked and
  `env` itself comes back; otherwise a new object does, so Cloudflare's `env` is never changed and
  workers-oauth-provider puts its helpers on that request's own object.
- **What the library said is kept for 30 seconds** (`KEEP_MS`) per copy of the Worker or of a
  room, keyed by its `env`, which Cloudflare reuses within a copy; never while a setting is
  missing, so no copy goes on saying "not set up" after the setup; and never after a failure.
- **The Worker** fills the settings in before anything else (`index.ts`). With no address
  anywhere, before the setup, it serves the one it is reached at, which on Cloudflare is its own
  `workers.dev` address. If the library can't be read, it goes on with its own settings, and
  `/status` shows the library failing.
- **Each room** reads them once while it is awake (`notebook-object.ts`): who its commits are made
  as (`OWNER_NAME` and `OWNER_EMAIL`, which must be known before a notebook starts) and its
  GitHub mirror, which needs `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` and `GITHUB_OWNER`. The
  room's host is built behind one promise, so two events that wake it together share it.
- **The library copies the Worker's non-secret settings** whenever it opens (`keepSettings`), since
  its Durable Object sees the same variables; a value that changed is updated, and a secret is
  never copied. When neither the Worker nor the library has a `SESSION_SECRET`, the library makes
  one (32 random bytes, 43 characters) and keeps it, so a new Quillipi never needs one made by hand.
- **`GET /api/settings`**, for the signed-in owner only, lists every setting with where its value
  comes from (`worker`, `quillipi` or `missing`), whether the library keeps it (`kept`), and the
  value of each non-secret; a secret's value is never sent. The library builds it, since it sees
  the Worker's own values.
- `/status` says `"github": "ready"` only when the mirror can run (the App, a readable key and
  the organization), and `"signIn"` names any of `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`,
  `GITHUB_USER_ID` and `GITHUB_USER_LOGIN` that is missing.

## The first-time setup

A newcomer's Quillipi is deployed knowing only its owner's GitHub username (the Worker variable
`GITHUB_USER_LOGIN`, the deploy form's one field). Until it is **set up** (`isSetUp` in
`settings.ts`: the App's sign-in, the owner's ID, and whom commits are made as), every way in
leads to `/setup` (`setup.ts`): the app's calls answer 503 with `setup: '/setup'` and the app goes
there, `/signin` redirects there, and Claude's `/authorize` says to wait. `/status` says
`"setup": "done"` or `"not done"`. Once set up, `/setup` and everything under it redirect to `/`,
so a Quillipi that is set up never sees it again, nor does one whose settings were set by hand
(as this repository's own was, before the setup existed; it keeps them in its library since 0.3.0).

The setup is one page that ticks off four steps, sent by the Worker with no scripts:

1. **Its address**, done by itself: the one the setup is done at, kept as `PUBLIC_URL`.
2. **An organization** for the notebooks. GitHub's API can't make one for a person, so the page
   links to GitHub's own page and takes the name typed back (`POST /setup/organization`). GitHub's
   public API checks it is an organization, not a person (`findAccount`); when GitHub refuses to
   answer (it allows a few such requests an hour without a key), the name is kept as typed. This
   step starts the setup in progress.
3. **Quillipi's GitHub App**, made from a manifest (`manifest()`): a form posts it to
   `github.com/organizations/<org>/settings/apps/new` with the setup's `state`; GitHub shows the
   App filled in, the person presses Create, and GitHub returns to `GET /setup/app` with a one-time
   code that Quillipi trades for the App's ID, keys and owner (`appFromManifest`). The App is
   public (private before 0.9.2: since 2025-06-24 GitHub lets only the members of the account that
   owns a private App sign in to it, so the people invited to an organization couldn't), with no
   webhook, Contents write, Metadata read and Repository creation write, three
   callbacks (`/callback`, `/signin/callback`, `/setup/callback`), `setup_url` `/setup/installed`
   and `setup_on_update`. Quillipi checks the App belongs to the organization, and that its
   permissions let it make repos (`canMakeRepos`); if not, the page links to the App's permissions
   and checks again with the App's key (`POST /setup/app/check`, `GET /app`).
4. **Install it and sign in.** The Install link carries the state; GitHub returns to
   `/setup/installed`. Its `installation_id` can be made up (GitHub's own warning), so Quillipi asks
   GitHub with the App's key whether it is installed on the organization, and on all
   repositories, which the repos it makes later need (`organizationInstallation`). Then straight
   on to GitHub's sign-in through the new App, with the setup's own state and PKCE, back at
   `/setup/callback`. GitHub's `request_oauth_on_install` isn't used: with it, GitHub skips the
   setup URL, so Quillipi couldn't check the installation first.

**Only the account named at deploy can finish.** The sign-in must be `GITHUB_USER_LOGIN`
(ignoring case); then, in one transaction (`Library.finishSetup`), the library keeps the
address, the owner (GitHub's profile name or the username, and the ID-based noreply address), the
organization, the App's ID, private key, client ID and client secret, and the owner's ID and
name. The browser gets its session cookie and goes Home. Nothing from a setup is used before that.

**A setup belongs to the browser that started it.** It lives in the library's `setups` table for
an hour after its last step (`SETUP_MS`), at most 20 at once, the oldest going first
(`SETUPS_KEPT`), so nobody can fill it. The browser's cookie, `__Host-inklog-setup`, holds only
its ID, signed with the session secret Quillipi makes itself; the App's keys never travel in a
cookie or a page. Every return from GitHub must carry the setup's `state`, so a link someone
sends can't plant their App in this Quillipi. Forms must carry Quillipi's own `Origin`, which is why
these pages, and the app's, send `Referrer-Policy: same-origin`: with `no-referrer` Chrome sends
`Origin: null` on a form. If the Worker already holds a setting the setup makes (such as
`GITHUB_APP_ID`), the page says so instead of starting, since the Worker's value would win and mix
two Apps. Start again throws a setup away.

**After the setup**, Home shows the Get started card (`apps/web/src/pages/GetStarted.tsx`): in a
copy, Turn on updates; then Connect your AI (`components/ConnectAi.tsx`, also on the Agents
page: the address once, then the apps as chips in three groups, Chat apps, On your computer and
Scripts and agents, and the chosen app's numbered steps; the apps and their steps are data in
`connect.ts`, marked tried or not tried yet, 0.6.4), then the first notebook. Each ticks itself, and the card goes once all are done (`getStarted` in
`news.ts`):

- **Turn on updates** shows only where the build named the copy's repository (`REPOSITORY`, below).
  Cloudflare's GitHub app can't add workflow files, so a copy made with the button has no
  `.github/workflows/update.yml` (the newcomer test, S4.5). The step's button opens GitHub's
  new-file page in that repository with the file's name and text filled in (`?filename=` and
  `&value=`; the text is `deploy/.github/workflows/update.yml`, built into the app), so the owner
  presses Commit. That push makes Cloudflare build the copy again, the build finds the file
  (`UPDATE_WORKFLOW: "found"`), and the step ticks: after the button is pressed, the card asks
  `GET /api/updates` every 10 seconds for 15 minutes (not `GET /api/home`, which counts as a visit).
  If GitHub doesn't find the page (a renamed repository), the step says how to add the file by
  hand, with its name and text to copy.
- **Connect your AI** (any AI app, or an access key's first use, ticks it): `GET /api/home` says
  `aiConnected`, which an app's sign-in notes in the library the first time (`noteAiConnected`,
  under the settings key `claude` it had before 0.5.0, so the library's storage is unchanged), and
  since 0.6.4 `firstAi`, the name of the AI that connected first (settings key `first_ai`), so the
  step ticks naming it. The note goes live to Home as `{ type: 'ai', name }`. A Quillipi whose
  Claude connected before the note existed is found once by its grants (`listUserGrants`), then
  noted with no name, so Workers KV's daily list requests are spent only until an app connects.
- **The first notebook**: any card that isn't archived.

## Releases, copies and updates

Every Quillipi in the cloud runs a **release**: one file, `quillipi-<version>.json`, holding everything
a deploy uploads. It is built once, and the file that passed the tests is the file every Quillipi
runs.

- **What a release holds** (`apps/cloud/scripts/release.mjs`): the Worker as Wrangler bundles it
  (`wrangler deploy --dry-run --outdir`, without its source map), the app's built files, Quillipi's
  own Cloudflare settings from `apps/cloud/wrangler.jsonc` pointed at those files
  (`worker/index.js` with `no_bundle`, the app in `web`, no name, variables or resource IDs), the
  storage versions its code writes, and the files a copy runs (`COPY_FILES` from `deploy/`).
  Text stays text, anything else is base64, and keys and files are sorted. It holds no commit,
  time, path or anyone's settings, so a commit gives the same file on every Linux computer
  (`COMMIT` is set at deploy). Windows gives a slightly different app CSS (Lightning CSS, native
  code per system, rounds two colours differently in the 8th digit), so releases are pinned on
  Linux and CI checks them there; the Worker itself is the same on both.
- **The pin.** `deploy/quillipi-release.json` names the release a copy runs: Quillipi's repository,
  the version, the file's SHA-256 fingerprint and its storage versions. `npm run release` builds
  `release/quillipi-<version>.json` and fails unless it is the pinned file, so code that isn't
  pinned can't deploy; `npm run release -- --pin` pins a new version. Every package has Quillipi's
  one version, from the root `package.json`, and `CHANGELOG.md` says what each version brings.
- **This repository's Quillipi** (`.github/workflows/cloud.yml`, on every push to main): the tests,
  `npm run release`, then `npm run deploy:cloud` (`scripts/deploy.mjs`), which deploys it exactly
  as a copy deploys: it makes a copy from `deploy/` as the button does (`makeOwnCopy`), with
  `deploy/wrangler.jsonc` as it is but for the Worker's name, and runs that copy's `build.mjs
  --release <file>`. So the Worker `inklog` (`OWN_WORKER`, named before the product was renamed;
  its notebooks, sign-ins and address belong to that name, while a new copy's Worker is
  `quillipi`), no variables but `COMMIT` and `UPDATE_WORKFLOW` (no `REPOSITORY`, as its folder has
  no Git, so its Home has no Turn on updates), the KV namespace it already has, and its settings
  kept inside it. It waits for `/status` at the addresses Wrangler reports (its output file,
  `WRANGLER_OUTPUT_FILE_PATH`) to show the version with `"notebooks": "ok"`. Only then
  `npm run publish:release` (`scripts/publish.mjs`) publishes the file as the GitHub release
  `v<version>`, the first time that version is deployed, with its notes from `CHANGELOG.md`: a
  draft first, then the file, then made the latest, so a release is never seen without its file.
  It publishes only in the repository the pin names as its `source` (`checkSource`), because that
  is where copies look.
  A version is published once; when its release exists, its file must be this one, byte for byte.
- **A copy** is what the Deploy to Cloudflare button makes from `deploy/` (the button's address
  ends in `/tree/main/deploy`, and that folder becomes a new repository's root). On each push to
  its main, Cloudflare's builds run `npm run build` and `npm run deploy` from its `package.json`:
  `build.mjs` downloads the pinned release from GitHub (three tries, kept in `dist/`), checks its
  fingerprint, and writes `dist/worker/`, `dist/web/` and `dist/wrangler.json`, the release's
  settings joined with the copy's (`makeConfig`): its Worker's name, its variables (a blank one is
  left out, so Quillipi uses the value kept inside it), its KV namespace's ID, routes and
  `workers_dev`. Anything else in `wrangler.jsonc` is refused, never ignored. Wrangler uploads
  `dist/` as it is. The build adds three variables of what it found: `COMMIT`, the commit being
  deployed (`commitFrom`: `WORKERS_CI_COMMIT_SHA` or `GITHUB_SHA` only when it is a real commit ID,
  since Cloudflare's first build of a new copy gave `main`; else the checkout's `HEAD`, read from
  `.git` without a Git program; else `unknown` in a build service and `by hand` elsewhere);
  `REPOSITORY`, the copy's GitHub repository (`repositoryFrom`: the checkout's remote `origin`, only
  `owner/name` kept, as a clone's address can hold a token; else, in Cloudflare's build,
  `<GITHUB_USER_LOGIN>/<Worker name>`, which is how the button names it; a `REPOSITORY` in
  `wrangler.jsonc` wins); and `UPDATE_WORKFLOW`, `found` or `missing`.
- **The deploy form** asks for what `deploy/wrangler.jsonc` leaves open: the Worker's name, the
  KV namespace (the button makes it and writes its ID into the copy) and `GITHUB_USER_LOGIN`, with
  the words in `package.json`'s `cloudflare.bindings`. Workers Builds installs Wrangler from the
  copy's own lockfile, the same version this repository uses (a test keeps them equal). Where a
  package Wrangler asks for has an advisory that no Wrangler has caught up with, `overrides` in both
  `package.json` files puts the mended one in its place (`ws`, since 0.14.1); the same test says when
  the override can go. npm keeps what a lock file already has, so take the old entry out of both lock
  files before `npm install`.
- **Updates** (`deploy/update.mjs`, run every Monday by the copy's `.github/workflows/update.yml`):
  when Quillipi's latest GitHub release is newer than the pin, it downloads it and opens one issue,
  "Quillipi 0.4.0 is ready", with the release's notes and how to update, and keeps that issue up to
  date. Running the workflow by hand applies it: the release's copy files and a new pin are
  written, committed as "Update Quillipi to 0.4.0" by `github-actions[bot]` and pushed, which
  Cloudflare deploys, and the issue closes. Reverting that commit undoes it; `QUILLIPI_UPDATES:
  automatic` applies updates in the weekly run. An update never writes `wrangler.jsonc` or
  anything under `.github/` (a workflow's token can't change workflow files), so the workflow
  stays as it is and the work is in `update.mjs`, which every update brings up to date. A
  release's `version` and `copy` keep their shape in every format, so an older `update.mjs` can
  always bring in the scripts that read a newer one. Without GitHub Actions, `npm run update` and
  `npm run update -- apply` do the same by hand.
- **New Cloudflare resources ride with a release.** A binding the release's settings name without
  an ID is made by Wrangler on the copy's next deploy (its automatic provisioning) and kept after.
- **What the newcomer test found** (S4.5, 2026-11-22): the button names the repository after the
  project (`quillipi`, private), the form's `GITHUB_USER_LOGIN` and the KV namespace's ID land in
  the copy's `wrangler.jsonc`, and `.github/workflows/update.yml` is not copied (most likely GitHub
  refuses workflow files from an app without the workflows permission), which is why Home has
  Turn on updates.

### Storage versions

The library and every room record the shape of storage that wrote them: `LIBRARY_STORAGE`
(`library.ts`, under `storage` in its `settings` table) and `ROOM_STORAGE` (`durable-store.ts`,
under `storage` in the room's `meta` table). A database without one is version 1, the shape kept
before versions were recorded. Since 0.6.0 both are 2: the library has the table of connections,
and a room's engine keeps makers in its local state (`makers`, which was `touches`). Since 0.8.0
rooms are 3: a person is a maker by their GitHub number, which 0.7.4 would take for an AI's key (and
could then commit a person's words as an AI), and what each person left out, ticked and last visited
is kept per person; the engine renames the owner's plain `person` when it opens a room (People in the
engine). The library stays 2: its new table of people is one 0.7.4 never reads. 0.9.0 adds the
organizations' tables and each card's space, name and address, which 0.8.2 never reads, so both stay
where they were (Organizations and spaces). 0.9.1 raises the library to 3: other people's own
notebooks, invites and per-person instructions, defaults and logs, which 0.9.0 would show or apply
to the owner (People join). 0.10.0 raises the library to 4: notebooks with No access for everyone in
their organization, and people's own levels, which 0.9.2 would ignore and so show every notebook to
everyone in it (Who may do what in a notebook); rooms stay 3, as no level is kept in them. 0.10.2
raises the library to 5: Guests' invites, which 0.10.1 would read as Members' (Guests). 0.10.3 raises
neither: Recently deleted is in tables of its own, which 0.10.2 never reads (Deleting). 0.11.0 raises
the library to 6: organizations' rules for AIs and notebooks' own, which 0.10.3 would ignore and so
let AIs write where an organization said Read only (AIs in teams); rooms stay 3. 0.13.0 raises the
library to 7 and rooms to 4: notebooks' review rules and sealed waiting commits, without which 0.12.2
would commit what waits for review (Review). 0.13.1 raises neither: letters are in tables of their own,
which 0.13.0 never reads (The Inbox). A change an older
release would simply not read doesn't raise them: 0.6.3 added the access keys' two columns
to `connections` (`addColumns`, on every open, as new tables are made), which 0.6.2 never reads,
so 0.6.2 still opens a library 0.6.3 saved, where keys don't work. 0.7.4 added two more columns
(`notebooks`, `out`) and two tables (`rights`, `kv`) the same way, so 0.7.3 still opens its
library; there every app may read and write every notebook again, and a key keeps only Read only
(it reads `review` as read and write), until Quillipi is updated again.
`claimStorage` checks it before anything else is written: a database saved by a newer Quillipi is
refused (`StorageTooNew`) and left exactly as it was, so going back to an older release can never
damage a notebook; that room or library stays closed, saying why in `/status` for the library (which
opens it to answer, since 0.13.0), until Quillipi is updated again. A release that changes a shape
raises its version and moves older databases forward as it opens them: `claimStorage` raises the
recorded version, so the older release won't open them again, and the code that opens them brings
their shape up to date (new tables are made on every open; the engine reads `touches` as makers).
Releases record both versions, and a copy's update notice and commit say when an update moves them, as reverting it
afterwards would close what the newer one saved.

## Toward several people

Quillipi is one owner with their AIs today; one notebook shared by several people, each with one or
more AIs, is where it is going. What is in place for that, and what comes next:

- **In place.** People are known by GitHub's numeric ID, which survives a rename, and every AI
  app's sign-in is a connection of that person's (since 0.6.0). Every uncommitted block records
  its makers, the person or each AI by its connection, and every commit who made it; an AI commits
  only the blocks it changed last. Each notebook is one Durable Object, which takes its changes one
  at a time. Releases carry storage versions, so the shape that adds members can move every
  notebook forward, and never back.
- **In place since 0.6.1**: chats told apart by a visit each (M2), with their own commits, last
  visits, instructions and 'since you read' notes.
- **In place since 0.6.2**: commits that hold their changes as they were when asked for and credit
  every AI whose changes they hold, in trailers (M3).
- **In place since 0.7.0**: merges instead of refusals when two AIs edit one block, from the
  change log's earlier versions, and calls sent twice applied once (M4).
- **In place since 0.7.1**: a person and an AI on one block (M5): the typing signal, saves merged
  word by word, and versions kept for the person where both changed the same words, the person's
  two windows included.
- **In place since 0.7.3 and 0.7.4**: 'here now', `who` on read, undo by AI, the edit-war guard and
  limits per app (M6a); modes and notebooks per connection (M6b).
- **In place since 0.8.0**: people in the engine (T1 of Design: Teams): makers, commits, ticks, kept
  versions, undo, typing and live connections per person, by GitHub number; Co-authored-by for other
  people; the library's people; rooms at storage 3.
- **In place since 0.9.0**: organizations and spaces (T2a): organizations with their members,
  plans, old addresses and audit logs; notebooks made in them and moved between spaces; addresses
  like `acme/roadmap` for the app and AIs; and every answer holding only what its person may see.
- **In place since 0.9.1**: people join (T2b): invites by username and by link, the invite page,
  sign-in for invited people and their AIs, sessions that end at once and Sign out everywhere,
  People with roles, leaving and removal that stop their pages and AIs at once, each person's own
  instructions, default and log, and the library at storage 3.
- **In place since 0.10.0**: who may do what in a notebook (T3a): the four levels, what everyone
  in an organization gets in each notebook and each person's own level, checked by the room on
  every call and live on open pages; AIs capped at their person's level; Share, a notebook's
  Settings and the Members' rules; the library at storage 4.
- **In place since 0.10.2 and 0.10.3**: Guests, sharing one notebook by GitHub username (T3b),
  and deleting with 30 days to restore.
- **In place since 0.11.0 and 0.11.2**: AIs in teams (T4a), with the organization's rules for AIs
  and instructions in layers; and an organization's own keys (T4b).
- **In place since 0.12.0**: people live together (T5a): who is here, cursors with names, words as
  they are typed, paragraphs that wait, following, and kept versions between people.
- **In place since 0.12.1**: AIs live, with their faces, cursors and words as they come in, and
  drawings live (T5b).
- **In place since 0.13.0**: review (T6a): whose commits need review in a notebook, waiting commits
  sealed as they were asked, a page for each, answers with notes, and who reviewed what.
- **In place since 0.13.1**: the Inbox (T6b): what waits for each person, and letters about what others
  did that concerns them.
- **In place since 0.14.0**: ready for teams (T7): a security review, every call tried as everyone, twenty
  people in one section, and the app for whoever uses it (Ready for teams).
- **Next**, in Design: Teams (the InkLog notebook), after the launch: threads on what is written (T8) and
  live editing on a shared document type (T9). Workers KV's free plan allows 1,000 writes a day, which a
  team's sign-ins would reach (Risks there).

## Editor

React and TipTap (ProseMirror). The schema is **flat**: every top-level node is one block,
including list items (`bulletItem`, `orderedItem`, `taskItem`), which matches the file format
one to one. Ordered lists are numbered with CSS counters.

- `blockIds.ts` keeps every top-level ID unique and stable through splits, pastes and drags.
- `convert.ts` converts between blocks and TipTap documents, and applies changes from elsewhere
  by replacing only what differs, down to the words in a block (since 0.7.1), so the cursor stays
  where the person is typing; `touchedBlocks` names the blocks a transaction changed, for the
  typing signal.
- `Margin.tsx` measures block positions and draws the change bars beside the page. It never
  touches the document.
- Figures are node views that float left or right so text wraps around them. The drawing
  editor keeps changes local until Done, so a whole drawing session is one undo step.

The app's own screens are built with Tailwind CSS 4 and Radix primitives (since step 3.4c): the
colours and type are tokens in `index.css`, named as shadcn/ui names them, so components written
for it work unchanged; menus, dialogs, popovers and tooltips are Radix, wrapped in `ui/`. Only the
document keeps a stylesheet of its own (`editor/editor.css`), loaded into Tailwind's components
layer.

A notebook's pages share one frame: the bar of tabs along the top (`components/Tabs.tsx`; the
first tab is the overview; a tab shows its section's marks, and × when pointed at), then one
toolbar row (`Toolbar.tsx`, with the Doc, File and AI view switch at its end), then the page, with
the breadcrumb above the title, and beside it the History panel (`frame/HistoryPanel.tsx`):
changes waiting for approval, the uncommitted changes with ticks and Commit (since 0.6.2 by who
changed each last, then by section, with 'still working here' under an AI whose changes start
unticked), and every commit, named with everyone it credits ('✦ ChatGPT, with Claude via
claude.ai'),
each opening in place to what it touched (`GET commit`, worked out once per commit by
`Engine.commitDetails`) with View this version, Compare with now and Undo this commit. The panel
holds the notebook's tree (`frame/NotebookTree.tsx`), which is the 21st.dev `animated-file-tree`
component in `tree/AnimatedTree.tsx` with its own markup, Tailwind classes, timings and springs
(`motion`). The tree adds the WAI-ARIA
keys (one Tab stop, arrows, Home, End, type to jump), keeps rows in closed folders `inert`, shows
the open section's level-2 headings with the accent line following the one being read, and moves
sections and folders by drag and drop or a ··· menu (Move to…, Move up, Move down, Rename, Delete),
all through the editor's `organize` and `delete` calls. Where a drop lands, and where a row may
move, are pure functions in `tree/model.ts`. The tabs, the open folders and the last section open
are remembered per notebook in local storage.

## Decisions and why

| Decision | Why |
| --- | --- |
| Files plus Git, no database | People own their docs; nothing to host; everything is portable |
| Our own Markdown reader and writer | Exact round trips and block IDs; general parsers keep neither |
| Flat block schema | One node per block keeps IDs, diffs and the file format simple |
| Block-level merge, no CRDT yet | A person plus agents only collide per block. Yjs can replace the save path for live team editing later without changing the files |
| Our own drawing format, not Excalidraw | Agents must read and edit drawings cheaply and exactly; the format is small and diffable by element ID |
| isomorphic-git | No native modules and no Git install needed |
| Remote access through a separate listener and a tunnel | The editor can never be reached from outside; no ports are opened on the router |
| OAuth with an approval code typed by the person | Only someone at the laptop can let an app in; it is the sign-in Claude's connectors expect |
| GitHub sign-in for the cloud, by numeric ID: the owner's account, and since 0.9.1 those in its organizations | The laptop may be off, so nobody can type a code there; an ID survives a rename and can't be taken over |
| workers-oauth-provider for the cloud's sign-in | Cloudflare's own library for remote MCP servers, with consent and state bound to the browser |
| One `notebook` argument on every tool | One connector for all notebooks, no extra call, and no remembered choice that two chats could share |
| The browser's session is a signed cookie, not a stored session | Nothing to write per sign-in or request, within the free KV limits. Since 0.9.1 one library check per request ends a session at once (Sign out everywhere, removal), for a Durable Object call instead of a write |
| Only the owner makes organizations (since 0.9.1) | Everything runs in the owner's Cloudflare and GitHub accounts, so someone invited can't bring in people the owner never chose |
| Invite links signed, not stored; Reset raises a version (since 0.9.1) | Nothing secret is kept, so a copy of the database lets nobody in, and one Reset stops every copy of a link at once |
| A link makes only Members; Members don't invite (since 0.9.1) | A link can travel further than meant; who may manage people is chosen by name |
| The GitHub App is public (since 0.9.2) | GitHub lets only its owning organization's members sign in to a private App; public lets the people invited sign in, and anyone else signing in or installing it gets nothing here |
| AI instructions for every notebook are each person's (since 0.9.1) | One person's rules shouldn't steer another's AI; an organization's own came in 0.11.0, as a layer of their own, signed |
| An AI's mode is the lowest of its own, its person's level and the rules (since 0.11.0) | Each one who may say no can, and none can raise what another lowered; the reply names the rule that decided, and who changes it |
| Apps told apart by the name they sign in with (since 0.11.0) | Nobody can rename it, so a rule can't be dodged by a label; an app without a published identity names itself, so the list is a team rule, not a lock |
| An organization's key works for the organization, its commits authored by it (since 0.11.2) | A bot's key shouldn't stop when the person who made it leaves, nor carry their name; kept under the organization's space key, so an older release refuses it and the library's storage stays 6 |
| Live words over the saves, not a CRDT (since 0.12.0) | Everyone sees each word as it is typed, while saves, word merges and kept versions stay as they were, so files, history and older releases don't change; a paragraph waits while someone else types in it, so two people rarely change the same words at once |
| Who is here kept in the WebSocket attachments, not in storage (since 0.12.0) | It changes with every page that opens or moves; kept with the connections, that costs no writes, and it goes when they do. Only the room's word to Home is written, when the people change or the word runs low, and it is leased, so a room that stopped can't keep a face on a tile for long |
| A save a second after typing stops, and every 5 s while it goes on (since 0.12.1) | Each save costs a request and several stored rows, and the free plan's 100,000 rows a day were gone after 2 hours of watched typing; the others see live words meanwhile, and the device keeps the person's own after a quarter of a second |
| An AI's words come in by decorations over text that is there already (since 0.12.1) | Adding them bit by bit would put half an edit in reach of saves, merges, undo and other people; this way only the look waits, and dropping it at any moment is harmless |
| A waiting commit is a sealed copy of the sections it changes (since 0.13.0) | Read from the text again when it is approved, it would hold words nobody reviewed; and a list of block versions would need the change log, which keeps a week. The copy is one small file, gone once it is answered |
| Whose commits wait is stamped on each call, not kept in the room (since 0.13.0) | The library is the one place that knows who may do what, as with levels: a rule changed there holds from the next call, and no room can miss the news |
| The review page draws blocks without editors (since 0.13.0) | A commit can hold a hundred changes, and an editor for each takes a second or more to start; the page's own styles make them look the same |
| Where AIs are goes in the notebook's info, not in messages of its own (since 0.12.1) | Every page gets the info after each AI call anyway, so it costs nothing more, and it works on the laptop, which has no room |
| Settings kept in the library, a Worker variable winning when it holds a value | A fresh deploy works with no file to edit, the public repo holds nobody's values, and anyone can still keep a key as a Worker secret |
| Renaming a notebook is a commit of its own | The title lives in `inklog.json` so it travels with the history; committing it at once, like renaming a repository, says when it was called what and leaves other work uncommitted |
| Tailwind CSS and Radix for the app's screens | Contributors know them, the supplied tree component uses Tailwind's classes as they are, and Radix gives menus, dialogs and tooltips their keyboard and focus behaviour; hand-written CSS copies of both had drifted and gone wrong |
| A notebook's folder on Home is Quillipi's own component | Three rounded boxes and one inverse corner, with no clip-path or backdrop filter, so every corner is round in every browser; it follows Cloud Dock's folders and keeps the supplied glass folder's idea of sheets that rise on hover |
| No tool can change the AI instructions | An AI can never rewrite its own rules, and text hidden in a page can't make it; only the app's editor (and, for every notebook, the cloud's `POST /api/instructions`, which another site can't call) changes them |
| Dependencies pinned to exact versions at least two weeks old | Reproducible installs, and no fresh release slips in. A security fix may be younger, once every line it changes has been read (`ws` 8.23.4 in 0.14.1) |
| Copies are a small folder that runs Quillipi's release files, pinned by fingerprint (since 0.3.0) | Built once, every Quillipi runs the exact file that passed the tests; an update changes Quillipi's own files and a pin, never code its owner changed, so it can't conflict; migrations and new resources ride with each release |
| Updates come as a weekly issue and one click, automatic on request (since 0.3.0) | The owner sees what is new and decides when; undoing is one revert |
| This repository's Quillipi deploys through the release path, before copies get it (since 0.3.0) | It runs exactly what copies will, and a release is published only after it answers with its notebooks open |
| Storage versions that refuse newer data | Going back to an older release can't damage notebooks, which matters more once several people share one; refusing shows in `/status` |
| One version for every package | One Quillipi: the same number in `/status`, the laptop program and the releases |
| `legacy-peer-deps` in `.npmrc` | npm 10 crashes on an optional peer loop between vite and vitest add-ons that Quillipi never installs |

## Testing

- `packages/core/test`: the file format and inline formatting are checked with thousands of
  random round trips, plus diffs, merges, partial commits, patches and agent text, and what the
  editor does after a save, with a randomized check that a stale reply never drops the person's
  words.
- `packages/engine/test`: the store contract, Git's IDs, the portability guard, `EditorApi` on a
  store in memory, and saves across a restart: an engine opened again on the same store in the
  middle of typing, with the editor played by `core/after-save.ts`. `folders.test.ts` covers
  organize, the arrangement in commits, deletes, history across moves, old names, copies and
  moves made outside Quillipi, and the upgrade from nested sections, including running it twice.
- `apps/inklog/test`: the engine against real folders and real Git history (checked with the
  `git` command when it is installed), including the upgrade and moves with Git left clean and a
  `git mv` seen through the file watcher, the server's security checks at the notebook's addresses,
  the MCP protocol end to end, and remote access as Claude uses it, driven by the MCP SDK's own
  OAuth client. Tests on real Git and the watcher can need more than Vitest's usual 5 seconds on a
  busy Windows machine, so every test has 30 (`vitest.config.ts`, since 0.9.1), and the watcher's
  tests write only once it is ready (`watchSections(...).ready`), not after a fixed wait. A
  one-way signal, such as the editor's typing signal, is waited for by what it changes
  (`engine.hereNow`), and a check of what a live connection got leaves out the notebook's info,
  which comes 200 ms after any change, such as an AI's first call (since 0.9.2). Tests open
  notebooks with `openNotebook` (`test/helpers.ts`), which saves what each engine still holds
  before the test's folders are deleted, as Quillipi does on exit: a save still waiting would come
  during or after the deletion and make the folder again. A test that opens a folder a second time
  saves the first engine first, as a restart does, so one engine writes a folder at a time, as in
  the laptop program (since 0.9.2).
- `apps/cloud/test`: the cloud's store against the same contract on `node:sqlite`, the Worker's
  routes, sign-in and `/mcp` end to end (the MCP SDK's own OAuth client, a browser that keeps
  cookies, GitHub's side of sign-in with PKCE checked, and KV in memory, in `apps.ts`), including
  the attacks the consent page stops, every kind of AI app signing in as its maker documents it
  (`any-ai.test.ts`: published identities and registrations, callbacks on websites, on this
  computer and by app links, extra grant types, `offline_access`, JSON-only apps, credited names), the library and one-click notebooks end to end (`library.test.ts`,
  `new-notebooks.test.ts`, with the real library and rooms on `node:sqlite` in `fake-cloud.ts`,
  whose bindings lose an error's class as Cloudflare's calls between objects do, since 0.10.2),
  and the GitHub mirror against a stand-in GitHub (`fake-github.ts`, with an organization that
  makes repos with a starter commit) that checks the
  App's JWT signature, limits tokens to one repo, and hashes blobs and commits in its own code
  with messages kept byte for byte, so a wrong message or date shows up as a different ID.
- `packages/engine/test/tools.test.ts`: the tools as every app sees them: schemas without unions
  and under 5,000 bytes, titles and hints, patch's flat ops and the shapes from before, map's
  notebooks, and the instructions' first 512 characters.
- Who is who (0.6.0): `packages/engine/test/makers.test.ts` has two AIs, each by its connection,
  committing only their own blocks, a block another AI changed after it left for that AI, a block
  the person also changed left for the person, makers forgotten when a block is back as committed,
  a renamed connection, who is here, the arrangement, state from before 0.6.0 (`touches`, visits
  kept by name) and the call log's connections. `apps/cloud/test/connections.test.ts` has the
  library's connections (made on a first call, found again, " (2)", taken over by an app that
  registers anew, never by a published identity, the Agents page's list, forgetting after 100
  days, renaming and its refusals, the actor from `route`) and, end to end through sign-in and real
  rooms, two apps in one notebook each committing only its own work under its own name, an app
  whose connection is made on its first call, an app that names itself after the owner, and the
  Agents page renaming and disconnecting, with the disconnected AI's work kept and credited.
- Chats told apart (0.6.1): `packages/engine/test/visits.test.ts` has map handing out a visit,
  the visit starting where that map left off, a visit new to the notebook (instructions on any
  first call, `recently:`), a last visit and the instructions per chat, two chats of one app each
  committing only its own, an app that never passes visits working as before, the reminder and
  adopting v0, a visit from another app, a visit of the wrong shape, 'since you read' (once, new
  and deleted blocks, the person, another chat, a deleted section, v0), adopting an idle chat,
  what is kept across a reopen, the limits and expiry, and the call log's chats.
  `connections.test.ts` runs two chats of claude.ai through the door and a visit carried into a
  notebook `create_notebook` makes.
- Safe commits (0.6.2): `packages/engine/test/commits.test.ts` has two commits asked for at once,
  changes made while a commit waits behind another (an AI's and the person's) and while its own is
  written, the arrangement and the AI instructions taken when asked, the person's commit as pressed,
  credit for every AI and each told once, the person's commit crediting AIs, two chats of one app as
  one name, `sections`, a repeated commit, the blocks left and for whom, holds per maker with their
  approval, and an AI's work in progress unticked for 2 minutes (the ticks, the arrangement, the
  app's shown changes). `packages/core/test/credit.test.ts` reads and writes the trailers, old
  commits included, and `editor-api.test.ts` commits only what the app showed ticked.
- Access keys (0.6.3): `apps/cloud/test/keys.test.ts` has the library's keys (connections kept
  by their fingerprint and listed apart from the apps, Rename's rules, never taken over by an app,
  the 20-key limit, a delete that stops a key at once and frees its name, use marked once a minute
  and the first noted, never forgotten while usable, and a library from 0.6.2 gaining the columns
  at storage version 2) and, end to end through the door with real rooms, a key's work and commits
  under its name with no Workers KV read or write, a read only key's tools, instructions and `you:`
  line and its refusals by the door and the room, a deleted key refused at once with its work kept,
  missing, malformed and unknown keys (the library asked only about one shaped like a key), a tool
  called with curl in one request, and the Agents page's calls (only someone signed in, from
  Quillipi's own pages; the key sent once and only its fingerprint to the library; renaming; the
  limit). `packages/engine/test/read-only.test.ts` has the tools a reader gets and the engine's
  refusals, and `apps/web/test/keys.test.ts` the examples New key shows.
- Clashes (0.7.0): `packages/engine/test/clashes.test.ts` has two AIs doing every pair of ops
  (replace of different words and of the same words, find/with, insert, delete, move) on one
  paragraph from the same read, both orders, and on a paragraph and the next, each checked for no
  lost work, the reply's verdict (merged, done, applied or refused with who and what) and the right
  makers; drawings, same-name sections, a deleted section, a version kept across a restart, a
  day, and longer while uncommitted, a split paragraph, inserts after deleted blocks, a call sent
  twice, notebooks from 0.6, the call log's counts and a merged block's credit.
  `packages/core/test/merge-block.test.ts` merges words, lines, cells, ticks and types, with
  randomized checks that edits of different words always keep both and that both orders agree;
  `patch-merge.test.ts` has `applyPatch` with a stand-in past; `change-log.test.ts` the log's
  files, versions and limits; `new-notebooks.test.ts` a create_notebook sent twice.
- A person and an AI on one block (0.7.1): `packages/engine/test/person-and-ai.test.ts` plays the
  editor with core's after-save rules over `EditorApi`, so saves, the typing signal and changes from
  elsewhere travel as in the app: the signal holding an AI off and letting go 4 seconds after, ops
  named by number, an AI's edit of other words and of the same words landing before the person
  typed, between a keystroke and its signal, while a save was on its way, while the person was
  offline and before the room napped, each ending merged, or with the person's words and the AI's
  kept, the right makers and the AI told once; deleting and editing one block both ways; two
  windows; kept versions listed, given in full, dismissed, one per block and maker, gone after 30
  days, at most 100, their makers' names kept; the notes for undone, rejected and undone-commit
  work, in the right chat only. `packages/core/test/merge-edits.test.ts` has `mergeEdits` and Merge;
  `after-save.test.ts` the pins, with randomized checks that nobody's words are replaced without a
  pin; `apps/web/test/person-and-ai.test.ts` the real `SectionSync` and conversions against the real
  engine (the signal every 2 seconds, the cursor kept, pins carried in saves, news before a save's
  reply) and the kept card's words; `notebook-host.test.ts` a save's reply sent before anything
  after it, and the signal neither answered nor reported; `server.test.ts` the signal on the laptop's
  WebSocket.
- `packages/engine/test/instructions.test.ts` and `undo.test.ts`: AI instructions (when agents get
  them, across a restart, shared ones first, that no tool can change them, committing them) and
  undo this commit (later edits kept, sections made and deleted, moves, the order, instructions),
  plus tidying unused images and titles kept as plain text.
- `apps/web/test`: the editor's own conversion, run in Node without a browser, checks that
  agents' text comes back from the editor unchanged, and the app's addresses and covers; and
  (step 3.4b) the tree's moves: where a dropped row lands, that a folder never goes inside itself,
  where Move to… may send a row, finding sections, the tabs' order and Home's shelf layout.
- The first-time setup (`setup.test.ts`): a fresh Quillipi through all four steps against the
  stand-in GitHub, which also makes an App from the manifest, installs it and signs the owner in;
  then the App works with the settings kept. And what must not happen: another account
  finishing, returns from another browser or with another state, a made-up installation, an App
  under another account or without Repository creation, some repositories only, a person's
  account as the organization, forms from another site, a setup left for an hour, the owner's
  name shown as page code, and the setup on a Quillipi that is set up.
- The app in the cloud (`app.test.ts`): the browser's sign-in through the stand-in GitHub (a
  return from another browser, an old one, one cancelled, another account, a link that would
  send the browser elsewhere), the session cookie (tampered, another secret, expired, another
  account, renewed), the app's calls with and without Quillipi's `Origin`, New notebook, Home's one
  request with the visit before, and a notebook's calls through its room; `sign-in.test.ts`
  lists and disconnects connected apps; `notebook-host.test.ts` plays the editor's live
  connection, a nap included; `packages/engine/test/app-frame.test.ts` covers renaming, the
  overview's last commits, visits and the last agent.
- Offline, and pages that go (0.7.2): `apps/web/test/offline.test.ts` runs the real `SectionSync`
  and the device's drafts against the real engine behind a stand-in live connection that can drop:
  words kept while saves fail and saved by the catch-up, news missed offline brought by a save's
  answer, an AI's other words merged and its same words kept for the person, a nap's stale answer,
  a save on its way waited for, the newest words kept while a save waits on a dead line, a page
  that goes and the next page taking its words back (the AI's version kept, the AI told), words
  that had reached the engine not taken back, an open window's left alone and a gone one's taken,
  and a section closed offline. `drafts.test.ts` has the stored form, writing only changes, keys,
  windows, 30 days, unreadable and newer drafts, full and missing storage; `live.test.ts` the
  connection with a stand-in WebSocket and fake time (a save with no answer in 10 seconds, offline
  and online, back on the screen, closed for good) and `untilAnswered`; `after-save.test.ts`
  `takeBack`, with a randomized check that nobody's words are replaced without a pin.
- What each AI may do (0.7.4): `apps/cloud/test/rights.test.ts` has the library's modes (the
  consent page's choice for a new connection only), `setRights` and its checks, notebooks per AI
  (what it is told, reaches and defaults to), disconnects and connecting again, the log and the
  bell's share of it, Workers KV counted and its days, a library from 0.7.3, the `Proxy`'s counts,
  and at the door: Read only from the consent page, a change on the Agents page applying from the
  next call (commits held, then read only, then read and write), an AI limited to one notebook,
  the API's checks, and Home's bell. `packages/engine/test/modes.test.ts` has the `you:` line and
  Commits wait for you (held with its reason, risky reasons after it, the folders and order held,
  undone and approved); `apps/web/test/rights.test.ts` the words, the KV warning and the bell.
- People in the engine (0.8.0): `packages/engine/test/people.test.ts` has makers by GitHub number,
  each person's notebook (their ticks and kept versions), each person's own and their AIs' changes
  ticked by default and others' only when ticked, an AI's commit made as its person, Co-authored-by
  for every other person, ticks ended by another's change, left out and visits per person, the AI
  instructions, a rename and a deleted section credited, two people's same words kept for the
  earlier writer, an AI's kept for the saver and told their name, typing and 'here now' per person,
  every undo told by name, an approved commit made as the AI's person, undoing one person, and the
  upgrade from 0.7.4's local state (a cloud room renamed to its owner's number, run twice; a laptop
  kept as plain `person`). `core/test/credit.test.ts` reads and writes Co-authored-by;
  `apps/cloud/test/library.test.ts` the people and the owner kept from the settings;
  `notebook-object.test.ts` a room answering only calls the Worker names a person for, as them, and
  `app.test.ts` the Worker setting the person itself over a header a browser forged.
- Guests (0.10.2): `apps/cloud/test/guests.test.ts` shares by username (a Guest's invite for that
  account, more notebooks on the same invite, a level changed, Full access refused for a Guest,
  yourself refused, only Full access with the right to invite), the 10 guest places apart from the
  people's, an invite changed and ended from Share, joining as a Guest (only their notebooks, by the
  app and by their AIs; no People, no notebook of their own, no Full access; Join opening the
  notebook), refusing an invite whose notebook moved out, the link carrying a Guest's notebooks
  over, a Guest leaving once nothing is shared with them (by Remove access and by a move, their
  pages and AIs stopped at once), People's Guests with only the notebooks the person looking may
  see, roles both ways with their places, and the library's storage 5; through the Worker, end to
  end from Share to the invite page before and after signing in, Join, and what a Guest reaches,
  and nobody making the Worker look people up who may not share with Guests. `packages/core/test/
  access.test.ts` has a Guest's level capped and who may share with Guests; `apps/web/test/
  levels.test.ts` Share's box (who matches, and when a username is a Guest's); `spaces.test.ts` the
  band's and switcher's lines, a Guest's spaces, moving out for Owners and Admins, and the audit
  log's sentences.
- Deleting (0.10.3): `apps/cloud/test/deleting.test.ts` deletes a notebook (Full access only, its
  name typed, everyone losing it at once, its pages closed with why, Home's messages, the audit log,
  the alarm asked for its day), lists Recently deleted only for those who may restore, frees its
  name but never its room, tells those who could see it what happened at its address, room and
  title and nobody else, keeps a Guest whose only notebook waits, restores (levels back for those
  still there, a Guest's capped, under another name when its own was taken, refused to anyone
  else), erases on its day (its room never used again, and a Guest left with nothing taken out by
  Quillipi), waits for a push an hour at a time and forces it a week later, retries a room that
  can't be reached, erases at most 20 rooms a run, deletes and restores an organization (its
  people out at once, its Owners still let in, who can't come in counted, its address held, then
  freed once erased), keeps Recently deleted's backup up to date from the room's reports, erases
  rooms as Cloudflare runs them (closing every page, `deleteAll` and the alarm, one mark, nothing
  served or started after), serves a notebook a release before 0.10.3 started in an erased room,
  and keeps both storage versions; through the Worker, deleting and restoring from the app with
  its `410`, an AI's call naming a deleted notebook, `/dev/erase`, Try again, telling someone whose
  last organization was deleted why, in the app and at sign-in, and an organization's delete and
  restore. `orgs.test.ts` deletes an organization with what it holds;
  `packages/core/test/deleting.test.ts` the name typed, days left and what GitHub has;
  `apps/web/test/deleting.test.ts` Recently deleted's addresses and lists, the Delete dialogs' and
  rows' sentences, and the audit log's; `service-worker.test.ts` Recently deleted's pages opened
  offline.
- Security fix (0.10.1): `apps/cloud/test/orgs.test.ts` finds an organization by an address with
  slashes round it, and reads one with 100,000 slashes in it in under half a second
  (`Library.spaceFor`, now with `trimEnds`).
- Security fixes (0.8.1): `long-input.test.ts`, in `packages/core` and `packages/engine`, runs
  each place that had a slow pattern (Co-authored-by lines and emails, spaces around formatted
  words, a folder's name, a visit, a commit message, a section's line with U+2028) on 100,000
  characters in under half a second, where the old patterns took four seconds or more. It checks
  the rewritten ones against the patterns they replaced on thousands of random strings, and reads
  lines with U+2028 or U+2029 back exactly. `setup.test.ts` has the organization's name cut at its
  first slash; `markdown.test.ts` table cells with pipes, backslashes and line breaks;
  `patch-ai.test.ts` the one-line refusals; `canvas.test.ts` an escaped palette; `sign-in.test.ts`
  the consent page's title as text; `app.test.ts` a thrown value never sent back.
- `apps/web/test/service-worker.test.ts` runs the service worker against a stand-in for its
  scope: which requests it takes (the app's pages as the router reads them, never a route in
  `wrangler.jsonc`'s `run_worker_first`), the page from the network, the preloaded one, the kept
  one when offline or slower than 4 seconds, files from the copy (never a page kept in a file's
  place), a new build waiting until told, older copies removed; and the build's list and name.
  `save-before-update.test.ts` checks that every open section is saved before an update loads.
- Releases and copies (`release.test.ts`, `copy.test.ts`): a release is the same file whatever
  order it is read in, carries Quillipi's settings pointed at its files and nobody's values, and
  every file of `deploy/` that is Quillipi's; the pin, the versions, Wrangler and Node.js agree
  across the repository, and the deploy form describes what it asks. A copy's build reads JSONC,
  downloads with retries, refuses any file but the pinned one, joins settings and refuses the
  rest, and unpacks byte for byte. Updates against a stand-in GitHub: one issue, kept up to date,
  applied by hand or automatically, a copy's own files never written, issues turned off, the
  storage warning, and the same without Actions. This repository's deploy makes a copy that keeps
  its own Worker, and waits for the version with the notebooks open; publishing makes a draft first,
  publishes a version once, and only where the pin sends copies. The storage
  versions are in `durable-store.test.ts` and `library.test.ts`, including a database a newer
  Quillipi wrote, left untouched.
- Organizations and spaces (0.9.0): `apps/cloud/test/orgs.test.ts` has making one (its Owner, its
  plan, its audit log's first entry), addresses checked, taken and suggested, renaming, a new
  address with the old one reaching it for 90 days and freed after, only Owners and Admins changing
  it, notebooks named in their space with rooms of their own, made only where the person may, who
  sees what (a second person put in an organization's members table by hand, as T2b's invites will:
  nothing of the owner's reaches them, and each Home hears only its own), moving both ways with
  both logs and the old name telling AIs the new one, deleting only an empty one, the upgrade of
  cards from 0.8.2, and end to end the app's calls and the door with real rooms.
  `apps/web/test/spaces.test.ts` has the router's organization addresses, the calls' paths, the space
  you are in and its notebooks, and the audit log's sentences.
- People join (0.9.1): `apps/cloud/test/join.test.ts` has invites by username (only for that
  account, renewed, within the plan's places, ended after 7 days), the link (Members only, Reset
  stopping every copy), cancelling and saying no, roles (only Owners change Owners, the last Owner
  stays), removal and leaving closing the person's pages with their reason and refusing their AIs
  with why, who may come in, Sign out everywhere ending every older session, active at most
  hourly, each person's instructions, default, log and notebooks a day, only the owner making
  organizations, Home's news of people, a moved notebook's old address for 90 days, the library's
  upgrade from 0.9.0 to storage 3, and through the Worker with stand-in GitHub accounts: an invite
  end to end (the page before and after signing in, the account suggested, Join only from
  Quillipi's own page, Acme's Home), a stranger refused but let in by the link until Reset, an
  invite for someone else, sessions ended at once, the reason a notebook is out of reach, the new
  address after a move, the invites waiting and Not now, the sign-in limits for someone let in no
  more, and a member's AI connecting as them and refused once they are out; since 0.9.2 a private
  GitHub App stopping invited people at GitHub, as the stand-in GitHub now does, with the owner's
  notice until the App is public.
  `packages/engine/test/visits.test.ts` has `map` telling each change once, and a visit kept by
  0.9.0. `apps/web/test` has the live connection stopping on 4401 and 4403 (`live.test.ts`), the
  words a notebook never got and drafts following a moved notebook (`drafts.test.ts`), the bell's
  people (`news.test.ts`) and the audit log's sentences for people (`spaces.test.ts`).
- Live together (0.12.0): `packages/core/test/live.test.ts` has people's colours (by GitHub
  number, the next free one), live words chosen and capped, others' words shown over a page's own
  and taken out again, with a randomized round trip of 400 rounds, and messages checked and
  refused. `apps/cloud/test/presence.test.ts` has who is here (colours by who came first, no
  emails), a page's name kept through a reconnection, cursors and words passed on only to other
  people in the same section and never from someone who may only view, the rate limit, and the
  word to Home with its lease; `notebook-object.test.ts` presence that never opens the notebook,
  typing that still holds a block from AIs, and a level change. `apps/web/test/live-together.test.ts`
  has two pages with their syncs: words shown and never saved by the other, new and removed
  paragraphs, both typing and merging, words that go when their page goes quiet, how often they
  go, waiting paragraphs, cursors as Spots, and the kept card's words between people;
  `live.test.ts` where the page is said, with its window's ID. A rehearsal under `wrangler dev`
  with a stand-in GitHub and two people in Chrome checked each of these on the screens, at 1440
  and 390 pixels wide, measured the messages, and opened what 0.12.0 wrote with 0.11.2 and back.
- AIs live, drawings, and what saves cost (0.12.1): `packages/core/test/ai-here.test.ts` has how
  long an AI is busy, faded and here, and a chat's name; `live.test.ts` pointers checked, and words
  that hold nothing new. `packages/engine/test/ais-here.test.ts` has the chats in a notebook's info:
  named for each person, reading, writing with the last block changed, handed-out visits, what is
  gone; and state written only when it changed. `apps/cloud/test/durable-store.test.ts` counts the
  rows a file written over itself takes, `notebook-host.test.ts` the reports, alarms and stored
  edits over nearly a minute of typing, and `presence.test.ts` pointers passed on and kept nowhere.
  `apps/web/test` has an AI's edit cut into words with their times (`ai-writing.test.ts`); two pages
  with an AI at work in them, its cursor, and following it, a person, and through a reload
  (`ais-live.test.ts`); two pages with a drawing, its shapes and pointers, waiting, Cancel, Done and
  two who opened it at once (`drawings-live.test.ts`); when words are saved, and a click just as
  news comes in (`live-together.test.ts`); and what comes about a section while it opens
  (`live.test.ts`). A rehearsal under `wrangler dev` checked each on the screens, with AIs calling
  through `/mcp`, at 1440 and 390 pixels wide and with less motion, on the laptop program too,
  measured rows and requests against 0.12.0's, and ran one state with 0.12.1, then 0.12.0, then
  0.12.1.
- Following that waits (0.12.2): `apps/web/test/following.test.ts` has what your hands do in the page,
  told apart from the page's own scrolling by a stand-in for it, and the bar's words; `ais-live.test.ts`
  a follower who looks around, goes back, scrolls as the cursor moves, and loads the page again, and an
  AI's words that finish first. A rehearsal under `wrangler dev` checked each in Chrome with a mouse and,
  at 390 pixels wide, a finger.
- Review (0.13.0): `packages/core/test/review.test.ts` has who waits and who answers in every case, notes
  tidied, and changes in the order they read; `diff-merge.test.ts` words compared with their formatting
  and links. `packages/engine/test/review.test.ts` has a commit across sections waiting as one, approved
  just as it was asked while others write in it, answers to an older version or a second time refused, a
  disk that fails, sending back with and without taking out, asking again and joining, taking back,
  sections made, deleted and moved in it, the notes an AI hears first, a reopened notebook, held changes
  from before 0.13.0, and a randomized run of people and AIs asking, answering and typing at once, where
  what is approved is always what was asked. `apps/cloud/test/review.test.ts` has the rule on the library,
  its stamp on the way to a room, and through the Worker as two people and an AI, with the audit log and
  the library's storage 7. `apps/web/test/review.test.tsx` has what waits for whom, the words, and each
  kind of change drawn to plain HTML; `service-worker.test.ts` the pages it opens offline. A rehearsal
  under `wrangler dev` checked it on the screens as four people with their AIs, at 1440 and 390 pixels
  wide, with two reviewers answering at the same moment, a page opened before the library's cards were
  in, and the connection gone, on the laptop program too, and moved what 0.12.2 kept forward.
- The Inbox (0.13.1): `packages/core/test/inbox.test.ts` has which letter stands in for which, what it
  then tells, and the tab each is in. `apps/cloud/test/inbox.test.ts` has who gets each letter and who
  doesn't, from the library and from rooms that tell it; that one about something its reader can't see
  any more is neither shown nor counted, and comes back with their access; new and read, tabs and pages,
  90 days and at most 1,000 letters; an AI that was at work before 0.13.1 called no news, and one that
  came in after, once; what open pages hear, as they open and in one message after; the calls as a
  browser makes them; and a library of 7 that 0.13.0 still opens. `notebook-host.test.ts` has whom a room
  names to the library when a commit is answered. `apps/web/test/inbox.test.ts` has every sentence and
  the place it opens, what waits for you, the number, the days, the page's letters kept in order as new
  ones come in, reading them, and a section opened at a paragraph before and after its page is there.
  `packages/engine/test/review.test.ts` has what was sent back starting unticked, for whom and until
  when; `ais-here.test.ts` and `apps/web/test/ais-live.test.ts` an AI's cursor staying where it stopped
  while others write after it; `flags.test.ts` where a name goes. A rehearsal under `wrangler dev` took
  what 0.13.0 kept to 0.13.1, back and forward again, with five people and their AIs, and checked it on
  the screens at 1440 and 390 pixels wide, with changes coming in while a page was open.
- Ready for teams (0.14.0): `apps/cloud/test/every-call.test.ts` has every call of the app and of the room,
  every live message and every tool, made as an Owner, an Admin, a Member and a Guest at each level, someone
  only invited, a stranger and signed out, with what may be answered worked out from the rules and nothing
  written by a call that was refused. `ways-in.test.ts` has the review's findings: an old link, invites of
  someone removed, access that changes as a page opens, a closed connection that goes on sending, names from
  another organization. `packages/core/test/read-blocks.test.ts` and `packages/engine/test/malformed-saves.test.ts`
  have what a save may hold, a section that can't be written, and pictures from elsewhere.
  `apps/web/test/person-and-ai.test.ts` counts the paragraphs read for one that changed; `drafts.test.ts`
  and `who.test.ts` have a computer that several people use; `accessibility.test.tsx` the colours, the tree's
  markup, pages' names, and the keyboard's way along choices and back from a dialog; `canvas.test.ts` a
  drawing in words. A rehearsal under `wrangler dev` had twenty people typing in one section, with real
  windows of Chrome among them, and every screen gone through as For whoever uses it says.
- By hand for 0.3.0: the release built twice is the same file; a copy made from `deploy/`, with
  Wrangler from its own lockfile, builds from it and uploads exactly what a deploy from source
  does, and runs under `wrangler dev`; `deploy.mjs` and `publish.mjs` ran against stand-ins for
  Wrangler and GitHub.
- The screens are tried in Chrome with Playwright, against the laptop program and against the
  Worker under `wrangler dev` with a stand-in GitHub, at 1440, 1024 and 390 pixels wide. For
  step 3.5 also: installability as Chrome judges it, opening offline, an update across real
  rebuilds, an iPhone with a notch, and Chrome's install offer.
- The editor was tested by hand and with scripted browser runs. Adding those runs to the repo
  as Playwright tests is a good next step.

## Conventions

- Small functions with plain names. If a function needs a comment to say *what* it does,
  rename or split it; comments explain *why*, and anything surprising.
- `core` stays pure: no file system, network, DOM or timers.
- Every change to the file format or the diff and merge rules comes with tests.
- Text from outside (an AI, an app, a request, a file) is read in time in step with its length.
  A regular expression that repeats right before the end it needs (`/\/+$/`), or that can split
  one run two ways (`/^(.+?)\s*</`), tries every place in a long run of one character, so its time
  grows with the square of the length: walk the text instead, or use `trim` and `trimEnds`
  (`core/text.ts`). GitHub's code scanning reports these as polynomial regular expressions.
- `npm run build` compiles every package each time (`tsc -b --force`, a second or two; since 0.13.0).
  Without it TypeScript goes by the files' times, and source files copied in from a zip can be older
  than the last build, which then kept the packages' old code in `dist/`.
