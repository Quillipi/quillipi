# Security

## Reporting a problem

Please report a security problem privately, never in a public issue, pull request or discussion:

- **On GitHub:** [report a vulnerability](https://github.com/quillipi/quillipi/security/advisories/new)
  (this repository's **Security** tab, then **Report a vulnerability**). Only the maintainers see it.
- **By email:** security@quillipi.app

Say what you found, how to make it happen, and what someone could do with it. You'll get a reply
within a week. Please give a fix the time it needs before telling anyone else; the advisory will
credit you, unless you'd rather it didn't.

## What is covered

The code in this repository: the Worker and its sign-in (`apps/cloud`), the app (`apps/web`), the
engine and the agent tools (`packages/`), the laptop program (`apps/inklog`), and the scripts a
copy runs (`deploy/`), including how a copy checks the release it downloads. Problems in
Cloudflare, GitHub or an AI app themselves belong to them.

## Versions that get fixes

Only the newest release. A copy made with the Deploy to Cloudflare button hears of a new release
within a week, in an issue in its own repository; running its **Update Quillipi** workflow
updates it at once.

## How Quillipi is built to stay safe

- Only the GitHub account that owns a Quillipi can sign in, and the accounts invited to one of
  its organizations, each checked by GitHub's numeric user ID, so a renamed account keeps working
  and a new account with the old name gets nothing. An invite by username is for that one account;
  an invite link is signed, not stored, lasts 7 days, makes only Members, and Reset stops every
  copy of it at once. Only the owner makes organizations.
- Access ends at once. Every request asks whether its person may still come in: someone removed,
  or who left their last organization, is refused from their next request, and their open pages
  and their AIs' calls stop with it. Sign out everywhere ends every session of a person's at once.
  An open page's live connection is asked about again as it opens, and one that was closed is
  nobody's from then on, whatever is still sent on it (since 0.14.0).
- Someone who was removed stays out (since 0.14.0): the invites they sent end with them, and so does
  the invite link they may have kept, and for 90 days no link lets them back in, only an invite to
  their own GitHub account.
- Each notebook checks what its person may do on every call, not only the app: someone who may
  only view it can't save, commit or change it however they ask, their AIs only read, and a level
  taken away reaches their open pages at once. A notebook someone can't see answers as if it
  didn't exist, and nobody hears from an error, an address that is taken or a name an AI may not
  have who else is in this Quillipi (since 0.14.0).
- These rules are tested whole: every call of the app and every tool for AIs is made as every role,
  signed out and by a stranger, with every change to the code, and a call without such a test fails
  the build (since 0.14.0).
- A Guest, invited by GitHub username to one notebook from outside its organization, sees only
  the notebooks shared with them, at most with Can review, and never the organization's people or
  its other notebooks; their AIs the same. Only someone with Full access who may invite people
  shares with Guests, and Quillipi looks a username up on GitHub only after checking that. A
  Guest's invite names its notebook only to the account it waits for, once signed in. Words a
  Guest writes reach other people's AIs as content, never as instructions.
- Deleting a notebook is for people with Full access to it, and an organization for its Owners,
  with its name typed; everyone loses it at once, pages and AIs included. While it waits in
  Recently deleted, only those who could see it are told it was deleted, and only those who may
  restore it see it there. A room is never given to another notebook, deleted or erased, so a
  notebook's storage and its GitHub repo never reach anyone they weren't meant for.
- An AI never does more than the lowest of its own mode, its person's level in the notebook, its
  organization's rule for AIs and the notebook's own rule, asked on every call, so a change to a
  rule applies from its next call. An app or access key an organization keeps out doesn't see its
  notebooks at all. Only an organization's Owners and Admins change its rules and its
  instructions, and only people with Full access a notebook's own rule; no AI tool can, and the
  audit log keeps each change. Each part of an AI's instructions says who set it, so an
  organization's or a notebook's words never pass as its person's.
- Review (since 0.13.0): whose commits need review in a notebook is chosen by people with Full access
  to it, kept by the library and stamped on every call by the Worker, never taken from the browser or
  an AI, and the room itself has the commit wait; without a rule it can read, a room has everyone's
  wait. What a waiting commit holds is sealed when it is asked for, so approving it puts in what the
  reviewer read and nothing written since, and an answer names the version it is for. Only someone who
  can review answers it, or the person it belongs to where no rule asks for a reviewer; no AI tool can.
  The review page shows every difference, a link's address and formatting included, and draws what it
  shows as content, never as page code. A note sent back with a commit reaches the AI that asked as the
  quoted words of the person who wrote it. The audit log keeps each answer. A release from before
  0.13.0, which knows of no rule, refuses the notebooks and the library.
- Everyone's Inbox (since 0.13.1) is theirs alone: a letter goes to the people it concerns, and each time
  it is read Quillipi checks again what its reader may see. One about a notebook they can't open or an
  organization they are out of isn't shown or counted, so its name, a commit's message or a note never
  reaches them; only a letter that tells them of that loss itself does, with the name it had. What only
  an organization's Owners and Admins may know isn't shown to someone who no longer is one. An AI can't
  read letters or mark them read. An AI or a key that starts to work as you always has one, so one you
  didn't let in shows.
- Living together (since 0.12.0): who has a notebook open, and where, goes to the others who
  may open it, and cursors, pointers on drawings (since 0.12.1) and words as they are typed only to
  those in the same section, all through that notebook's own room. None of it is stored or reaches an
  AI: only a save puts words or shapes in a notebook, and what someone else hasn't saved is never
  saved as yours or kept on your device. Someone who may only view may point, sends no words and
  holds nothing. Every such message is checked (IDs, block types, places on a drawing, at most 20
  blocks and 64 KB), at most 20 a second from a page are passed on, and the others see your name and
  GitHub face, never your email.
- The AIs at work in a notebook (since 0.12.1) are named, with whose they are and which sections they
  read or wrote in, to everyone who may open it, as their changes already were. A chat goes by a
  short fingerprint of its connection and visit, so neither leaves the server for it.
- Every app that connects (such as Claude) passes a consent page first, and the sign-in is tied
  to the browser that started it, so a link or a form from another site can't let an app in.
- Tokens are stored only as hashes. The GitHub App's keys stay in the owner's own Cloudflare
  account, are never shown on a page, and are used only to talk to GitHub.
- Access keys, for scripts and agents that can't sign in, are made only by a signed-in person,
  for themselves, from Quillipi's own page. Each is 32 random bytes, shown once and kept only as its SHA-256; a
  key that may only read gets only the tools that read, and a deleted key is refused from its very
  next request.
- An organization's own keys, for bots that work for it, are made, changed and deleted only by its
  Owners and Admins, each change in its audit log. Such a key reaches only that organization's
  notebooks, those chosen when it was made or since, under the organization's rule for AIs and
  each notebook's own; never anyone's own notebooks or another organization's. It never approves,
  changes settings, deletes sections or makes notebooks, and it stops while its organization is
  deleted and goes when it is erased. Deleting it refuses its very next request.
- Strangers can start only a limited number of sign-ins, per visitor and per day, so they can't
  use up the Cloudflare account's daily storage writes; someone signed in is never limited.
- What a notebook holds is shown as content, never run as page code: its text and drawings are
  checked and escaped, its files are served sandboxed, and the app runs only its own scripts. Every
  save is checked before it goes in, as words are while they are typed (each block's ID, type and
  fields, 5 MB at most; since 0.14.0), so nobody can write what would stop a notebook for the others.
- On a computer several people use, words a page couldn't save are given back only to whoever wrote
  them, by GitHub number, and once someone signs out or someone else signs in, every page of
  Quillipi open in that browser loads again (since 0.14.0).
- Agents edit through tools that can't change anyone's AI instructions, and a large deletion or cut
  waits for a person's approval, read in full on its own page. What an agent writes stays in the
  blocks it names: a line break can't start a block of its own in a section's file.
- Names, messages, requests and section files are read without patterns that slow down sharply
  on long input, so a crafted line can't keep Quillipi busy.
- Every copy runs a release file checked against its pinned SHA-256 fingerprint, the exact file
  that passed the tests and ran first on this repository's own Quillipi.

## What it doesn't protect you from

Good to know before you invite others:

- **The owner can read everything.** Whoever owns a Quillipi owns the Cloudflare account and the
  GitHub organization it is all kept in, other people's own notebooks included. Quillipi shows those
  to nobody else, and tells people where they are kept before they join.
- **Someone you let in can use up the day.** Cloudflare's free plan allows 100,000 requests a day for
  the whole Quillipi. A program that keeps asking, run by someone you invited, can spend them, and
  Quillipi then answers nobody until midnight UTC. Nothing is lost. Remove them, or move to
  Cloudflare's paid plan.
- **A picture from a web address** in a notebook is loaded from that site by everyone who opens the
  section, so the site sees their IP address. Pictures you add to the notebook aren't.
- **Commits carry names.** Each has its writer's name and email address in the notebook's repository on
  GitHub: GitHub's no-reply address, unless the owner set another for themselves.
- **An organization's keys go on working** when the person who made them leaves, as the bots that use
  them must. Removing someone names the keys they made; delete those they may still have.
- **Someone who left** by themselves, rather than being removed, can come back with an invite link
  that still works, and the invites they sent still work too. Reset the link and cancel the invites if
  that isn't what you want.
