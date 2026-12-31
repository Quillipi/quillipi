# Quillipi

**Project memory that you, your team and your AIs write together, with every change in Git.**

[Website](https://quillipi.app) · [Deploy your own](#your-own-quillipi-in-about-5-minutes) · [How it works](docs/ARCHITECTURE.md)

Every new chat, the AI has forgotten your project. A handoff file goes stale, and when the AI
updates it, it quietly rewrites things and you can't see what changed. In a team it is worse: every
person's AI has a file of its own. Quillipi keeps your project's notes as notebooks that you, the
people you work with and AI agents such as Claude write together:

| How it works | What you get |
| --- | --- |
| A permanent ID for every paragraph | The AI edits one paragraph instead of rewriting the whole doc |
| Git history | Every AI change is a commit you can see and undo |
| MCP tools | The AI reads the project at the start of every chat, with no pasting |
| People and AI on the same notebook | You and your AI keep one source of truth |
| Roles, review and an audit log | Your team shares it, each person with their own AI, and you say who may do what |

Notebooks are plain Markdown files with Git history, kept in your own Cloudflare account and your
own GitHub, so you can take them anywhere. Quillipi's code is public, and it runs on Cloudflare's
free plan.

**For you alone it is free.** Teams is free during early access, and later $29 a month per team; teams
that join now keep that price for life, and nothing is charged without asking. Can't afford it?
[Email me](mailto:hello@quillipi.app?subject=Quillipi%20Teams).

## Your own Quillipi, in about 5 minutes

**New to Cloudflare or GitHub?** Follow the [setup guide](https://quillipi.app/start): it shows
every screen, makes the free accounts with you, and ticks each step off. If you have both accounts:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/quillipi/quillipi/tree/main/deploy)

1. Press **Deploy to Cloudflare** and sign in to Cloudflare and GitHub. Choose a name (it becomes
   your Quillipi's address) and enter your GitHub username. Cloudflare makes a small repository in
   your GitHub account, with your settings and the Quillipi release it runs, and deploys it.
2. Open its address, `https://<name>.<your subdomain>.workers.dev`. One page takes you through four
   steps in about 3 minutes, with nothing to copy and no file to edit: a GitHub organization for
   your notebooks (GitHub makes one for free), Quillipi's GitHub App there (GitHub hands Quillipi
   its keys itself), installing it, and signing in. Only the GitHub account you entered can
   finish it.
3. Home's Get started turns on updates (one button opens GitHub with the update check filled in,
   and you press Commit; Cloudflare can't add that file for you), then shows how to connect
   Claude, then make your first notebook.

Each notebook gets a private repo in that organization, with the same commit IDs as Quillipi, so
its whole history is on GitHub too. Your copy runs Quillipi's tested releases: once a week it
opens an issue in its repository when a new one is out, and running its **Update Quillipi**
workflow updates it in one commit (reverting that commit undoes it). Its own README explains the
rest.

## Connect Claude

Claude connects once, at your Quillipi's address followed by `/mcp`, and signs in with GitHub;
only the GitHub account that owns your Quillipi is let in, and the people in its organizations,
each as themselves.

- **claude.ai and the Claude apps:** in Claude, open **Settings → Plugins → Browse plugins**, press
  **Add**, then **Add custom connector** (or **Settings → Connectors → Add custom connector**, where
  Claude still shows Connectors), name it Quillipi and paste `https://<your address>/mcp`, then
  **Add**, **Connect** and **Continue with GitHub**. The phone app and Claude Desktop use the same
  connector, through your Claude account.
- **Claude Code:**

  ```sh
  claude mcp add --transport http --scope user quillipi https://<your address>/mcp
  ```

  Then run `/mcp` in Claude Code, choose quillipi and **Authenticate**.
- **Any other AI app** (ChatGPT, Codex, Cursor, VS Code and more) uses the same address: the
  Agents page's **Connect your AI** gives each app's steps, with your address filled in.

Then ask Claude to make a notebook ("make a Quillipi notebook for my gym idea") and it is ready at
once, with a permanent ID made from its title, such as `gym-idea`. Quillipi makes its private
GitHub repo by itself.

The same address opens the app in a browser, on the laptop or the phone: Home with every notebook,
New notebook, each notebook's overview, the editor and the History panel, your Inbox, and Agents,
where you see the AI apps connected, each by its name, choose what each may do, rename or disconnect
one, and make access keys (below). Install it as an app so it opens in one
tap, even without a connection: on Android and computers (Chrome, Edge), the menu under your
picture has **Install Quillipi**; on an iPhone or iPad, tap Share, then **Add to Home Screen**.
After an update it is the new version the next time you open it or leave a notebook; Update,
beside the bell, does it at once. What you typed is saved first.

## Your team

On your Home, press **Your notebooks**, the one with two small arrows, then **Make an
organization**, and **Invite** people from its Home or its **Settings → People**: by GitHub
username, or with its invite link, which makes Members. Each invite lasts 7 days, and Quillipi sends
no email, so send them the link. A GitHub account is all they need: they sign in with it, see the
organization's notebooks, have notebooks of their own that Quillipi shows to nobody else, and
connect their own AIs with **Connect your AI**, which work as them. Everything is kept in your
Cloudflare and GitHub accounts, where you could read it, and Quillipi tells people so before they
join. You choose each person's role. Removing someone stops them and their AIs at once, and ends the
invites they sent. Early access covers 10 people in each organization, and 10 Guests.

**Share**, at the top of every notebook (on a phone, in the list the open section's name opens), says
who can see it and what each may do: **Can view**, **Can edit** (their own work), **Can review**
(anyone's work) or **Full access** (also its settings and who can see it). Everyone in the
organization gets what the notebook gives them, and you can give someone more, or keep a notebook to
its Owners and Admins and the people you add. Their AIs never do more than they may, and a change
reaches their open pages and AIs at once. In the organization's **Settings → Notebooks** you choose
what new notebooks give everyone, and whether Members make notebooks; in **People**, whether they
invite people too.

**Review**: in a notebook's **Settings → Review** you choose whose commits need review: nobody's, AIs',
or everyone's who can edit but not review. Such a commit waits, exactly as it was asked for, and
someone who can review it reads every change on a page of its own, then approves it or sends it back
with a note, which its writer sees in History and an AI reads in its next reply. The Inbox, Home's
**Needs review** and the notebook's History lead there. Whoever asked can take it back, or ask again
with newer words. An approved commit stays its writer's and says who reviewed it, on GitHub too.

**Your Inbox**, under the bell and on a page of its own: on top what waits for you, commits to review
and invites, until someone answers it; under it what people did that concerns you, such as approving
your commit or sending it back, changing what you may do, or saving over your words, which are kept
for you. If you run an organization, also who joined or left, and which AIs started working in it. It
is live on every device, keeps 90 days, and shows nobody anything about a notebook they can't open.

**Guests**: type someone's GitHub username in a notebook's **Share** to share it with them from
outside your organization. They join as a Guest who sees only the notebooks shared with them, at
most with **Can review**, and so do their AIs; they don't see your organization's people or other
notebooks, and have no notebooks of their own here. Send them the invite's link from Share; it
works only for their GitHub account, for 7 days. **Settings → People** lists them with their
notebooks.

**AIs in a team**: everyone's AIs work as their person, and go by their name with it, such as
"Codex (Ravi Rao)", so two people's Claudes are never mixed up. In the organization's
**Settings → AIs** its Owners and Admins choose what AIs may do in its notebooks (**Read and
write**, **Commits wait for review** or **Read only**), which AI apps may come in, and whether
people's access keys may; it lists every AI at work there with its person. A notebook's own
**Settings → AIs** can be stricter still, for a sensitive one. **Settings → Instructions** holds
the organization's instructions for every notebook in it, which every AI there gets after its
person's own and before the notebook's. **Agents** shows your AIs as they work in the space you're
in. For bots that work for the organization rather than a person, such as n8n or CI, its Owners
and Admins make **Acme's keys** on that same Settings → AIs page: each reaches only the
organization's notebooks they choose, keeps working when whoever made it leaves, and its work goes
as "n8n (Acme)", with its commits authored by the organization.

**Together, live**: in an organization's notebook, the faces of the people who have it open are
in the tab bar and beside their sections on the tree, and Home's tiles show them too. In the
section you are in, you see each person's cursor with their name, what they select, and their
words as they type them, before their save. A paragraph someone is typing in waits for you, and
says so if you try, until 3 seconds after they stop; if you were typing there too, your saves
merge word by word. On a drawing you see each person's pointer, and while someone has it open its
shapes move as they move them, and it waits for you too. **Follow** on a face takes your view where
they go. Scroll them out of sight, or click or write in the page, and it waits for you: a bar says
where they are, and **Back** takes you there. Someone who may only view is shown, and holds nothing.
It was tried with twenty people writing in one section at once: a word was on the others' pages after
about a fifth of a second, and none was lost.

**AIs live**: an AI at work in a notebook has a face too, in orange, in the tab bar and on the tree
beside each section it is reading or writing in, in your own notebooks and on a laptop as well. In
the section you have open, its words come in one after another behind its cursor, and glow for a few
seconds; the text itself is there from the start. **Follow** takes your view along with it.

What this costs on Cloudflare's free plan, which allows 100,000 requests and 100,000 rows written to
its storage a day: a minute of ordinary typing with someone watching is about 180 requests and 50
rows, so about 9 hours of it a day at worst, everyone's typing taken together. Alone, only your saves
go. A pointer over a drawing sends about 400 messages a minute while it moves with someone there. None
of what is live is stored. Past the free plan's day, Cloudflare refuses more until midnight UTC, and
your words wait on your device; for a team that writes all day, its paid plan, from $5 a month, has no
such daily limit.

**Deleting**: a notebook's Settings, its overview's ··· and its card's ··· on Home have
**Delete…**, for people with Full access; an organization's Settings has **Delete this
organization**, for its Owners. Type its name to confirm. Everyone loses it at once, and it waits
30 days in **Recently deleted**, under Archived in the side panel, where those who may restore it
as it was. Then Quillipi erases its copy here; its history stays in its GitHub repo, which
Quillipi never deletes. A notebook whose backup to GitHub stopped is erased all the same, so its
dialog warns you first: try its backup again in **Settings → Backup** before you delete it.

## Access keys, for scripts and agents

Some AIs can't open a browser to sign in: an agent built on OpenAI's or Anthropic's API, n8n, a
GitHub Action. Give them an access key instead. In your Quillipi, open **Agents**, then **New key**:
name it, since its changes and commits carry that name, and choose what it may do (**Read and
write**, **Commits wait for you** or **Read only**, as for any AI). The key is shown once, with these examples filled in; Quillipi keeps only its fingerprint.
**Delete**, in the key's ··· menu, stops it at once. A key on Agents is yours: it works as you, and
stops if you leave. For a bot that works for an organization, make one of its own keys instead, in
its **Settings → AIs** (Owners and Admins); it is sent the same way.

Send the key in a header to your Quillipi's address followed by `/mcp`:

- **curl**, which asks for the map of your default notebook (with an organization's key, one of
  the organization's notebooks it may use, since it has no default of its own):

  ```sh
  curl https://<your address>/mcp -H "Authorization: Bearer qpk_…" -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"map","arguments":{}}}'
  ```

- **OpenAI's Responses API**: put this in `tools`:

  ```json
  {
    "type": "mcp",
    "server_label": "quillipi",
    "server_url": "https://<your address>/mcp",
    "headers": { "Authorization": "Bearer qpk_…" },
    "require_approval": "never"
  }
  ```

- **Anthropic's Messages API**, with the header `anthropic-beta: mcp-client-2025-11-20`: put these
  in the body:

  ```json
  "mcp_servers": [{ "type": "url", "url": "https://<your address>/mcp", "name": "quillipi", "authorization_token": "qpk_…" }],
  "tools": [{ "type": "mcp_toolset", "mcp_server_name": "quillipi" }]
  ```

- **n8n**: give your AI Agent an **MCP Client Tool**, with your Quillipi's `/mcp` address as its
  endpoint, **HTTP Streamable** as its transport, and **Bearer Auth** with the key as its token.

Any other app that lets you add a header to an MCP server can use a key the same way. A key that
may only read gets only the tools that read. Keep a key as you would a password: in your tool's
credentials or an environment variable, never in a notebook or a chat.

## Using Quillipi

- **The margin** shows a bar beside each block changed since the last commit: green for added,
  blue for edited, dashed amber for moved, a red marker where something was removed. ✦ marks a
  change made by an AI agent, and the change says which one, such as ✦ ChatGPT. Click a bar to see
  the change, revert it, or leave it out of your next commit.
- **History** (the clock at the top right, or Ctrl+Enter) opens the History panel beside the
  page. **Now** lists the uncommitted changes under who made them, you and each AI, then by
  section; untick someone, a section or a single change to leave it out, write a message and
  press Commit, which takes exactly what is ticked. An AI's changes from the last 2 minutes start
  unticked, marked "still working here", so its half-done work isn't committed by accident; after
  30 quiet minutes the AI is marked "chat idle". Pressing a change shows it in the text. An AI's
  row has a ··· menu with **Undo its changes**: a card first says, paragraph by paragraph, what goes
  back, and where you or another AI wrote in a paragraph too, only that AI's own words come out.
- **The history** under it shows every commit, newest first: a dot for yours, an orange diamond for
  an AI's, hollow until GitHub has it, and who made it, with every other AI whose changes it holds
  ("✦ ChatGPT, with Claude"), and a green tick when someone reviewed it. Click one to see who made
  and reviewed it and what it touched, view that version, compare it with now, or **undo that
  commit**, which turns its changes back into uncommitted changes for you to look over and commit.
- **File** shows the section exactly as stored on disk. **AI view** shows exactly what an agent
  reads.
- **Offline:** what you write without a connection is kept on your device and saved the moment
  Quillipi can be reached, merged with whatever changed meanwhile. If the page closes first, as a
  phone's does when it frees an app left in the background, your words come back the next time
  you open that section, and a line says so.
- **Agent safety:** if an agent's commit would delete a long paragraph or cut one by more than 40%,
  it waits for you at the top of the History panel, which opens it on a page with every change, to
  approve or send back. Agents leave alone any paragraph you are typing in, and for a few seconds
  after. If an AI's edit of your paragraph still gets in (you were offline, or it came a moment
  before you started), your save merges it word by word; where you both changed the same words,
  yours stay and the AI's version is kept for you, under a paperclip in the margin, to use, merge in
  or dismiss, and the AI is told. Two of your windows meet the same way. Each AI commits only the
  changes it made last, as they were when it asked: another AI's unfinished work, and anything
  changed while a commit waits its turn, stays uncommitted under its maker's name, and a paragraph
  you changed too waits for you. A commit credits every AI whose changes it holds, in
  `InkLog-Co-Agent` lines that GitHub shows too. Two chats of one app are told apart too: each chat
  gets its own visit from `map` and commits only its own work, and an AI is told when others changed
  a section it read, or committed its changes. When two AIs edit one paragraph at once, edits to
  different words are merged; edits to the same words are refused with who changed them, what they
  changed and the text now, so the second AI redoes only that edit. A call an app sends twice, such
  as after a timeout, is applied once.
- **Many AIs at once:** each AI sees who else is at work and where (`here now:` in `map`), which
  blocks are uncommitted and who made them (in `read`, and with `who: true` who last committed each
  block), and what changed since its last visit by who made it (`changes`). When two AIs keep
  undoing each other's change to a paragraph, it is held for AIs for 10 minutes, with a ⏸ beside it
  and a note in the bell; you can still edit it. One AI app may make at most 60 writing calls a
  minute and change 2,000 blocks an hour in a notebook, so a runaway agent can't flood it.
- **What each AI may do:** every AI app and access key has a mode, **Read and write** (the default),
  **Commits wait for you** (it edits, and every commit it makes waits for your review, as one commit
  on a page of its own) or **Read only** (it gets only the tools that read), and the notebooks it
  may use: all of them, new ones too, or only those you tick, the only ones it is told of. You
  choose the mode when an app connects, and both on the Agents page, from the chip on its row; it
  applies from the AI's next call, and no AI tool can change it. The Agents page lists every change,
  and your Inbox says when an AI connects or a key is made. On Cloudflare's free plan, Connected AIs
  warns when your AIs' sign-ins near the day's Workers KV limits.
- **AI instructions:** press AI instructions on a notebook's overview and write how AIs should
  work there, such as "Write completely and correctly. Say what you didn't check." Every agent
  gets them at the top of `map`, the first call of every chat, and again after 30 minutes. No
  agent tool can change them, and a change you make is an uncommitted change like any other.
  They are kept under `## Instructions` in the notebook's `AGENTS.md`. The Agents page also holds
  instructions for every notebook, which an AI gets first.
- **Without a mouse, or with a screen reader:** everything works from the keyboard. **Skip to the page**
  is the first stop on every page; the arrow keys go along tabs, choices and the tree, where Shift+F10
  opens a row's menu; in a drawing, Tab goes from shape to shape, the arrow keys move one, with Shift
  they resize it, and Enter names it. A screen reader hears each page and editor by its name, a drawing in
  words, and who comes in. Quillipi is built to WCAG 2.1 AA, and every screen was checked with axe-core
  and by hand, but not yet by someone who uses a screen reader every day: if something is in your way,
  please [tell me](https://github.com/quillipi/quillipi/issues).

| Shortcut | Does |
| --- | --- |
| Ctrl+B, Ctrl+I, Ctrl+E | Bold, italic, code |
| Ctrl+Shift+H, Ctrl+Shift+S | Highlight, strikethrough |
| Ctrl+Alt+1, 2, 3 / Ctrl+Alt+0 | Title, heading, subheading / normal text |
| Ctrl+Shift+8, 7, 9 | Bulleted list, numbered list, checklist |
| Alt+Up, Alt+Down | Move the block up or down |
| Alt+Shift+[, Alt+Shift+] | Move the open section's tab left or right |
| `- `, `1. `, `[ ] `, `> `, `# ` at the start of a line | Start a list, checklist, quote or heading |
| Ctrl+Enter | Open History at the commit message; press it again there to commit |

On a Mac, use Cmd instead of Ctrl.

## Your files

A notebook is an ordinary Git repository. Its files keep Quillipi's code name, InkLog:

```
gym-idea/
  sections/about.md           one Markdown file per section; a block ID ends each block
  sections/product/sound.md   a folder; sections keep their IDs when they move between folders
  canvas/k3m9pq2a.json        each drawing, with an .svg next to it that GitHub shows
  assets/9f2c41d0….png        images, named by their content
  inklog.json                 the notebook's name, its folders and the order
  AGENTS.md                   how agents should work in this folder, and your AI instructions
  .gitattributes              keeps Unix line endings on every computer
  .inklog/                    local state that is never committed
```

Each section file starts with its permanent ID, such as `id: sound`, which lets it move between
folders without breaking anything. If you edit or move the files yourself, keep that line.

## On your laptop instead

Quillipi also runs as a program on your own computer, for one notebook kept in a folder there.
Claude Desktop and Claude Code reach it directly; claude.ai and the phone need it to be on and
reachable through a tunnel, which the cloud version above doesn't.

You need **Node.js 22.13 or newer** (`node --version`). Git is optional: Quillipi has Git built in.
In a terminal in this repository's folder:

```sh
npm install
npm run build
npm run quillipi -- init "C:\Users\you\Documents\gym-idea"
npm run quillipi -- serve "C:\Users\you\Documents\gym-idea"
```

`init` starts an empty notebook; `npm run quillipi -- import <folder of .md files> <notebook>`
brings Markdown you already have instead, giving every paragraph an ID. `serve` opens the editor
in your browser at `http://localhost:4321/n/<id>`; keep the terminal open while you work, and
Ctrl+C stops it.

**Claude Desktop:** in **Settings → Developer → Edit Config**, add Quillipi under `mcpServers`
with your own paths, then quit Claude Desktop completely (from the system tray) and open it again:

```json
{
  "mcpServers": {
    "quillipi": {
      "command": "node",
      "args": ["C:\\Users\\you\\code\\quillipi\\apps\\inklog\\dist\\cli.js", "mcp", "C:\\Users\\you\\Documents\\gym-idea"]
    }
  }
}
```

**Claude Code:**

```sh
claude mcp add --transport stdio quillipi -- node "C:\Users\you\code\quillipi\apps\inklog\dist\cli.js" mcp "C:\Users\you\Documents\gym-idea"
```

**claude.ai through a tunnel:** start a Cloudflare quick tunnel to Quillipi's remote port with
`cloudflared tunnel --protocol http2 --url http://127.0.0.1:4330` (`--protocol http2` matters on
Windows), start Quillipi with the address it prints
(`npm run quillipi -- serve "<notebook>" --public-url https://<the address>`), and add
`https://<the address>/mcp` as a custom connector in Claude. Claude opens an approval page; type
the six-digit code the editor and the terminal show. Only sign-in and the agent tools can be
reached through the tunnel; the editor stays private to your computer. A quick tunnel's address
changes every time it starts; a named tunnel on a domain you own keeps it, and Quillipi remembers
the address for the notebook (`--public-url off` forgets it).

## Developing Quillipi

```sh
npm test            # unit and integration tests
npm run typecheck   # strict TypeScript across all packages
npm run build       # everything, into each package's dist/
npm run dev:web     # the editor with live reload; needs `quillipi serve` on port 4321 running
npm run release     # the cloud's release file, checked against deploy/quillipi-release.json
```

A change to what the cloud runs gets a new version: raise `version` in every `package.json`
(they share one), add its notes to `CHANGELOG.md`, run `npm run build`, then
`npm run release -- --pin` on Linux (Windows builds the app's CSS slightly differently; there,
push and take the fingerprint GitHub Actions prints). A push to main then tests it, deploys this
repository's own Quillipi from the release, and publishes the release for copies.

The code is in five packages, and `deploy/` holds what a copy of Quillipi is made from. Package
and folder names keep the code name, InkLog:

```
packages/core     block model, file format, diffs, merges, AI text. Pure TypeScript, no I/O.
packages/engine   the engine, the agent tools, the editor's calls and the stores; runs anywhere
                  JavaScript runs, so the laptop and the cloud share it
apps/inklog       the program for a laptop: CLI, Git, local server, MCP server, remote access
apps/web          the app and the editor: React and TipTap, and the service worker that lets
                  the cloud's app be installed and open offline (apps/web/sw)
apps/cloud        Quillipi in your own Cloudflare account: a Worker and one Durable Object per notebook
deploy            what the Deploy to Cloudflare button copies: settings, the pinned release, scripts
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before making larger changes; it explains how
changes flow and why things are built the way they are.

## Security

Please report a security problem privately, as [SECURITY.md](SECURITY.md) explains, not in a
public issue.

## Contributing

Improvements are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how, including the
contributor agreement you sign once.

## License

Source-available under the [PolyForm Shield License 1.0.0](LICENSE).
