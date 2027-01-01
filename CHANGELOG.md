# Changelog

What is new in each version of Quillipi, called InkLog until 0.4.0. Each version's notes are its
release notes on GitHub, and a Quillipi made with the Deploy to Cloudflare button shows them in
the issue that says it is ready.

## 0.14.1 (2026-12-31)

A security update of `ws`, the package that carries live connections on a computer, for every alert
Dependabot raised on 0.14.0. A Quillipi on Cloudflare doesn't use it: there Cloudflare carries them.
Nothing to set up, and storage stays as it was.

- `ws` 8.23.4, for four advisories with which bad messages could stop a program or keep it busy. The
  program for your own computer uses it, and so does Wrangler, which builds and deploys Quillipi; no
  Wrangler asks for the mended version yet, so Quillipi puts it in its place.
- On your own computer, a save over 5 MB is refused in words, as it is on Cloudflare since 0.14.0. It
  stopped the program, and so did bytes that aren't a message.

## 0.14.0 (2026-12-30)

**Ready for teams** (Teams, step T7): a security review, every call tried as every role and as a
stranger, twenty people writing in one section at once, and an accessibility check, with what each of
them found put right. Nothing to set up, and storage stays as it was, so going back to 0.13.1 still works.

- **Someone you remove stays out.** With them end the invites they sent and the organization's invite
  link, which they may have kept, and for 90 days no new link lets them back in: only an invite to their
  GitHub username does. The dialog says so before you press Remove, and names the keys they made for the
  organization, which go on working until you delete them. Making an Admin a Member ends the invites they
  sent to Admins.
- **Who is here stays between those who work together.** In a Quillipi with more than one organization, a
  refusal, an address that is taken or a name an AI may not have could tell you that someone is in another
  one. Now they tell of nobody you can't see.
- **What is taken away is gone at once, always.** A page that opened in the very moment its person's access
  changed could keep the access it opened with until it loaded again. Every live connection now asks again
  as it opens, and one that was closed is nobody's.
- **Every save is checked before it goes in**, as words are while they are typed. One made to break things,
  or pasted from a page that imitates Quillipi's own, could stop a notebook from saving for everyone in it.
  A section over 5 MB is refused in plain words.
- **On a computer that several people use**, words a page couldn't save come back only for whoever wrote
  them. When someone signs out, or someone else signs in, Quillipi's other tabs in that browser load again;
  before, they went on as the person who had left.
- **Who could read your own notebooks is said plainly.** In someone else's Quillipi, notebooks of your own
  are shown to nobody else, but everything is kept in that person's Cloudflare and GitHub accounts, and
  they can read it there. The page of an invite says so, as do your own empty Home there and Share.
- **Connecting your AI to a team's notebooks takes one press.** The Agents page of an organization shows
  the steps as long as you have no AI connected; before, it sent you on to the page of your own notebooks.
  The pages you have open notice at once when it has connected.
- **The audit log shows all of its 90 days**, 200 entries at a time, with **Show older**. It showed the
  newest 200, and kept 5,000; it keeps 100,000.
- **Twenty people in one section** write at the same time, each word on the others' pages about a fifth of a
  second later and none of them lost. With that many, a page hardly kept up: its own code took 88 % of the
  time, since it read the whole section again for every word that came in. Now it reads only the paragraph
  that changed, and takes 31 %.
- **Easier to read.** The faintest grey words, 3 to 1 against the page, are now 4.5 to 1, as WCAG asks. So
  are the green, red and blue of changes, and an organization's colour is darkened behind its initials where
  white couldn't be read on it. The edge of a box to type in shows clearly.
- **Everything works from the keyboard**, drawings too: Tab goes from shape to shape, the arrow keys move
  one, with Shift they resize it, Enter names it or, with the Arrow tool, joins it to another, and Delete
  removes it. Every page begins with **Skip to the page**. In a row of tabs or choices the arrow keys go
  along, and Alt+Shift+[ and ] move the open section among the others. When a dialog closes, the keyboard is
  back where it was.
- **A screen reader hears what the page shows**: each page by its name, an editor and each box in a checklist
  by theirs, a drawing in words, who opened the notebook and who left it, when an AI changed the section you
  are in, and when Quillipi can't be reached and is back. The browser's tab says which page it is, too:
  "Q1 plan · Roadmap · Quillipi", so pages open side by side can be told apart. The colours to choose from
  have names, where a screen reader read out "#2f5bd3".
- **On a phone or tablet** every button answers a finger on 44 pixels, however small it is drawn.
- **Fixed**:
  - An image in a section that comes from a web address no longer stops the notebook's commits.
  - A section that couldn't be written to disk no longer keeps the others from being saved.
  - A double click on a shape in a drawing names it. In Chrome it did nothing.
  - Once your commit is answered, History no longer says that it waits.
  - The bell's hint no longer lies over the open Inbox, nor comes back when you close it.
  - On a phone's Home, "Backed up to GitHub" is no longer cut, and on Agents "Connected 28d ago" no longer
    runs into the button beside it.
  - People says **Here now** of someone who has Quillipi open, where it could say "Active 24m ago".
  - The page of a deleted organization has the bar on top with the bell, as every page has.
  - The ten colours stand in one row when you make an organization, where the last one stood alone under them.
  - On a notebook's overview, a folder's "2 items · 2 uncommitted" is no longer cut, and a long commit message
    has the room it was meant to have. A screen reader hears the right name for each column on a phone.
  - Letters that reach below the line, such as the g of "Writing", are no longer cut in the side panel, nor is
    "This section" above the history.

## 0.13.1 (2026-12-27)

**The Inbox** (Teams, step T6b): what concerns you, in one place. On top lies what waits for you, and
under it what people did. Nothing to set up, and 0.13.0 still opens what this version keeps.

- **The bell opens your Inbox** (Karan's choice): what waits for you, then what is new, then what AIs did
  since your last visit. Its number is what waits and what is new together. On a phone it comes up from
  the bottom.
- **What waits for you stays until someone answers it**: commits to review, the longest waiting first,
  and invites. Mark all read leaves it there, and once another reviewer has answered a commit it is gone
  from your list too.
- **What people did that concerns you**: your commit, or your AI's, was approved, or sent back with a
  note; someone saved over your words, which opens at the paragraph where yours are kept; your role, or
  what you may do in a notebook, changed; something you could see was deleted or came back; an AI
  connected to your account. If you run an organization: who joined, left or said no, which AIs started
  working in it, and the keys made for it.
- **A page of its own** at `/inbox`, with All, Reviews, Invites and AIs, day by day, for 90 days. It is
  live: what you read on the phone is read on the laptop.
- **It stays quiet.** Edits and commits aren't in it, and what changed again before you looked is told
  once, as it is now, or not at all when it is back as it was.
- **Nobody hears of what they may not see.** Something about a notebook you can't open any more isn't
  shown or counted, and comes back if your access does.
- In History, **a change you sent back starts unticked**, so your own next commit doesn't put in the words
  you just refused. Its writer's next commit asks for it again, as before.
- An AI's cursor stays where the AI stopped. Words someone adds after it no longer look like the AI's.
- The name on a cursor no longer covers the words around it.
- Uncommitted changes are one number everywhere, on Home, in the notebook and in History. What waits for
  review is counted by itself, and a section with nothing else changed says "Waits for review", where
  Home said "Committed".
- People show with their GitHub picture in History, on review pages and in Needs review, where some were
  only a letter.
- Someone who has an organization open as it is deleted, or opens its link after, reads that it was
  deleted, by whom, and until when its Owners can restore it. It said "Nothing is here".
- Opening a paragraph in a section that wasn't open yet now goes to it and marks it, as from History.
- The audit log no longer ends a quoted note with two full stops.
- hono 4.13.26, which fixes a low-severity problem in its AWS Lambda adapters. Quillipi doesn't use them.

## 0.13.0 (2026-12-25)

**Review** (Teams, step T6a): a notebook can say whose commits need review. Such a commit waits,
exactly as it was asked for, until someone who can review it reads every change on one page and
approves it, or sends it back with a note. Nothing to set up. Once 0.13.0 has opened your Quillipi, an
older version won't open it, since it would let commits in unreviewed: storage goes to version 7 for
the library and 4 for each notebook.

- **Whose commits need review** is a notebook's to say, in its new **Settings → Review**: nobody's, as
  until now, AIs', or everyone's who can edit but not review. People with Full access choose, in an
  organization's notebooks, and it holds from the next commit. People who can review never wait; their
  AIs still do. Where AIs' commits need review, a person's commit that takes in an AI's work waits too,
  since it would otherwise be a way around.
- **A page for each commit that waits** (Karan's choice), with a link of its own: who asks, the
  message, and every change in one scroll. A few changed words show in place, the old struck through
  beside the new; a paragraph written anew shows as it was and as it would be; tables, drawings,
  pictures and code show as they look. A link's new address shows beside it, and a cut is named: "It
  cuts a paragraph from 60 to 20 words." The card in History, the bell and Home all open the page, and
  from there you go on to the next that waits for you.
- **Approve puts in exactly what you read.** Words anyone writes in the same paragraphs meanwhile stay
  uncommitted, and if the commit was asked again with newer words, the page shows them before you can
  approve them. Before, words typed after you looked went in too, and a second click could approve the
  next commit in the list.
- **Send back, with a note** (Karan's choice): the words stay in the notebook, uncommitted, and the note
  says what should change. Its writer sees it at the top of History and in the bell. An AI reads it
  first thing in its next reply: 'Karan Bhutak sent back your commit "Set the Team price": "Use rupees,
  not dollars."' A tick also takes the changes out of the text; paragraphs that changed again since stay.
- **Ask for review**: where your commit would wait, the button says so before you press it, and why.
  Yours waits in History, where you can take it back, or ask again once you changed its paragraphs. An
  AI that commits again about the same paragraphs adds to its waiting commit. Other work goes on: only
  the paragraphs in a waiting commit wait.
- **One commit waits as one.** An AI's commit across three sections was three waiting changes, and three
  commits once you approved them. Now it is one. AIs set to **Commits wait for you**, and an AI's big
  cuts, wait the same way and open the same page.
- **Who made and reviewed a commit** shows in History by name: a green tick on its row, and "Reviewed
  by" when you open it, with everyone whose work it holds. The commit carries a `Reviewed-by` line, so
  GitHub has it too, and stays its writer's.
- **What waits for you** is all the bell, Home's tiles and its **Needs review** count, so a commit only
  someone else can answer doesn't ring for you. Needs review lists the commits, longest waiting first.
- An organization's **audit log** keeps each change of the rule, and each commit someone approved or sent
  back, with the note.
- A notebook's Settings, and a commit to review, now open offline in the installed app, as its other
  pages do. When Quillipi can't be reached, a page says so in plain words, no longer "Failed to fetch".
- On a phone, the bar shows the open section's name again when others are in the notebook. Share made
  way for it: it is at the end of the list that name opens.
- An AI can make the very same change again once you took it out. Within 5 minutes its call was taken for
  a retry and answered "✓ edited", though nothing changed.
- `/status` says when an older Quillipi was put back over a library a newer one saved; it said "ok".
- For whoever builds Quillipi from its code: `npm run build` compiles every package each time, so files
  copied in from a zip are never left out for being older than the last build.

## 0.12.2 (2026-12-24)

**Following waits for you** (Teams, from the live check of step T5b): while you follow a person or an
AI, moving in the page yourself no longer ends it. Nothing to set up, and storage stays as it was, so
going back to 0.12.1 still works.

- **Look around while you follow** (Karan's choice): a small scroll that keeps their cursor in sight
  changes nothing. Scroll it out of sight, click or write in the page, or open another section, and
  following waits: your view stays where you put it, and the bar says where they are, "Looking around ·
  Claude is writing in Pricing", with **Back to Claude** and **Stop**. If they go to another section
  meanwhile, you stay, and Back takes you there. Only Stop, or leaving the notebook, ends it. If your
  page loads again while you look around, you still do. Before, any scroll, click or key ended it.
- **An AI's words come in at a pace you can follow** (Karan's choice): a sentence in about a second,
  and a whole edit in 3 seconds at most; before, in 1.6. Typing there still shows it all at once.
- **Following an AI lets its words finish** coming in before your view goes along to the next section
  it works in, and the view is never moved while you scroll.

## 0.12.1 (2026-12-24)

**AIs live, and drawings** (Teams, step T5b): you see the AIs at work in a notebook as you see its
people: their faces, where each one is reading or writing, and their words as they come in, behind
a cursor with their name. On a drawing, everyone's pointers show, and its shapes move as someone
moves them. AIs are seen this way in your own notebooks and on a laptop too. Saving costs far less
of Cloudflare's free plan than before. Nothing to set up, and storage stays at version 6 for the
library and 3 for each notebook, so going back to 0.12.0 still works; there, AIs are a pill in the
bar again.

- **AIs beside people** (Karan's choice): an AI at work here has an orange face in the tab bar,
  after the people's, and a small one on the tree where it is. On the tree it shows on every section
  the AI is reading, pulsing for half a minute, and then on the last one. Its face says what it is
  doing, "Reading Pricing and Research · 20 s ago", with **Follow** and **Go to**. It fades when the
  AI has made no call for a minute and goes after five. Someone else's AI has its person's name with
  it, "Claude (Priya Shah)". The "Claude here" pill is gone.
- **An AI's words come in as it writes** (Karan's choice: word by word): in the section you have
  open, its new words come in one after another behind an orange cursor with its name, and each
  glows orange and fades in 4 seconds. A whole edit takes 1.6 seconds at most, however long. In a
  table only the words that changed do this; a drawing, an image, or a paragraph that only moved
  glows as a whole. The text itself is on the page from the start, and only how it looks waits:
  typing in a paragraph shows it whole at once, and one you have unsaved words in never does this.
  The cursor then stays where the AI last wrote, for as long as it works in that
  section. If your device asks for less motion, the words are there at once and only glow.
- **Following an AI** works as following a person does: your view goes to the section it reads or
  writes in, and along with its words. It stops when you move yourself, or once the AI has been
  quiet for 5 minutes.
- **Drawings live** (Karan's choice: pointers on drawings only): each person's pointer on a drawing
  shows as an arrow in their colour with their name, in the page and in the drawing editor. While
  someone has a drawing open, its shapes move on your page as they move them; nothing is saved
  until they press **Done**, and **Cancel** puts it back as it was for everyone.
- **A drawing someone has open waits for you**, as a paragraph does: "Priya is editing this drawing.
  It’s yours 3 s after they stop." Before, you could open it too, and pressing Done while they still
  had it open lost your changes without a word. If two people open one at the same moment, neither
  is refused: the later Done stays in the page, and the other drawing is kept for its person.
- **Saving costs far less.** Your words are saved a second after you stop typing, and every 5
  seconds while you type on; before, at every pause of a quarter of a second. A room now writes only
  what changed, over what was there, and tells Home at most twice a minute while all that changes is
  when a section was last edited. A minute of ordinary typing with someone watching wrote 788 rows
  to Cloudflare's storage and made 325 requests; now it is 50 rows and 183 requests. The free plan
  allows 100,000 of each a day, so what ran out after about 2 hours of such typing a day now lasts
  about 9 hours at worst. Twelve calls by an AI write 53 rows, not 131. Meanwhile your words are on
  your device a quarter of a second after each pause, as before; "Saving…" shows until Quillipi has
  them; and a commit saves what you typed in the last second first.
- **Live words go every 300 ms**, not 150 (Karan's choice), which the others see a tenth of a second
  later on average. A cursor that moves without typing still goes every 150 ms, and so does a pointer
  over a drawing: about 400 messages a minute while it moves, or drags a shape, with someone else in
  the section, and none otherwise.
- **Fixed**:
  - Following someone goes on when your own page loads again, and starting to follow takes you to
    their cursor at once, not when it next moves.
  - The cursors already in a section show when you open it. They could come before the page was
    ready, and then show only once their people moved; a change saved in that same moment could be
    missing from your page until the next one.
  - A click or an arrow key in the very moment someone's words or cursor came in could be undone, with
    your cursor back where it was. It now stays where you put it.
  - A name flag near the right edge stays inside the page, which no longer scrolls sideways.
  - The tag on a paragraph that waits for you sits between it and the one before, and covers no words.
  - A small drawing beside the text that someone else has chosen or has open is outlined itself;
    before, a line crossed the page above it. The tools of one on the right end inside the page.
- **Going back to 0.12.0** keeps everything.

## 0.12.0 (2026-12-20)

**People live together** (Teams, step T5a): in an organization's notebook, everyone sees who else
has it open and where, their cursors with their names, and their words as they type them, before
any save. A paragraph someone is typing in waits for you until they stop, and you can follow
someone through the notebook. Nothing to set up, and storage stays at version 6 for the library
and 3 for each notebook, so going back to 0.11.2 still works; there, nobody sees anyone.

- **Who is here**: the faces of the people who have the notebook open, in the tab bar, each in a
  ring of their colour and faded while their page is behind other windows, and on the tree, beside
  the section each has open. A face says where they are, with **Follow** and **Go to** their
  section; on a phone, one face and "+2" list everyone. Home's tiles show who has each notebook
  open now. Your own other windows are left out, and someone who may only view says **Can only
  view**. Each person keeps one of 8 colours, by their GitHub account, and someone else gets the
  next free one when two would match; none is the AIs' orange or Quillipi's violet.
- **Cursors with names**: in the section you are in, each person's cursor is a line in their
  colour with their name above it, which stays for as long as their cursor is there, so a pause
  doesn't hide where they were typing (Karan's choice). What they select shows in their colour,
  and a drawing, table or image they have chosen is framed in it.
- **Words as they type them**: what someone types shows on the others' pages as they type, before
  their save, which then brings the same words. Words someone else hasn't saved are never saved as
  yours or kept on your device, and they go if no word or save comes from them for 5 seconds.
- **A paragraph waits for you** while someone types in it: an outline in their colour with "Priya
  is typing" at its top right. What you type there is refused, and the tag says "Priya is typing
  here. It’s yours 3 s after they stop." It is yours again 3 seconds after they stop and their
  save has come. If you were typing in it too, it waits for neither of you, and your saves merge
  word by word, as before. Someone who may only view holds nothing.
- **Following**: **Follow** takes your view where they go, their section as they open it and their
  cursor kept in sight, under a bar in their colour, "Following Priya Shah · in Pricing", with
  **Stop** (Karan's choice). It stops when you scroll, click or type yourself, go somewhere else,
  or press Stop, and says so. If their page loads again, or its connection comes back within 10
  seconds, you go on following them; if they leave the notebook, it stops and says so. Screen
  readers hear who comes, who goes and who opens the section you are in.
- **When two people change the same words**, the version kept for you names the other person:
  "Your version, kept for you", "Ravi Rao’s edit replaced it just now", with **Use yours**, and the
  bell says "Your version is kept for you in Pricing". If you deleted something they were
  changing, it says they were editing it, and that their edit kept it.
- **What it costs on the free plan**, measured in a rehearsal: while someone watches you type, each
  key you press sends one message, at most about 7 a second, besides the typing signal every 2 s
  and the save (about 320 a minute of steady typing); alone, only those two, as before. Cloudflare's
  free plan counts WebSocket messages toward its 100,000 Durable Object requests a day: at one
  request each, that is about 5 hours of watched typing a day across the whole Quillipi; Cloudflare
  bills 20 messages as one request, which would make it about 100 hours. Cursors go only while
  someone else is in the section, nothing of this is stored, and messages to the pages are free.
- **On a laptop** nothing changes: Quillipi there is for one person.
- **Going back to 0.11.2** keeps everything; there, nobody sees who else is here, and other people's
  words come with their saves, as before.

## 0.11.2 (2026-12-19)

**Organization keys** (Teams, step T4b): an organization's Owners and Admins make access keys of
its own, for bots that work for it, such as n8n or CI, rather than for a person. Such a key keeps
working when whoever made it leaves, and its work goes as the organization's. Nothing to set up,
and storage stays at version 6 for the library and 3 for each notebook, so going back to 0.11.1
still works; there, organization keys are refused.

- **Acme's keys**, a card of their own in an organization's **Settings → AIs**, for its Owners
  and Admins: **New key** asks for its name, what it may do (**Read and write**, **Commits wait
  for review** or **Read only**) and its notebooks, all of the organization's, new ones too, or
  only those ticked; it reaches none until they choose. The key is shown once, with examples, and
  only its fingerprint is kept, as for a person's key; its curl example maps one of the notebooks it
  may use, since it has no default of its own. Each row says who made it and when, its
  notebooks and when it was last used, with **What it may do…**, **Rename…** and **Delete…**, which
  stops it at once. At most 20 per organization. **AIs in Acme** lists them too, "for Acme".
- **It works for the organization.** It reaches only that organization's notebooks, those closed
  to Members too, and never anyone's own notebooks or another organization's; a notebook moved out
  leaves its reach at once. It may do the lowest of its own mode, the organization's rule for AIs
  and each notebook's own rule. The switch for people's access keys and the list of apps that may
  come in don't cover it, since Owners and Admins made it themselves.
- **Its work goes as the organization's**: "n8n (Acme)" in History, the margin, the tabs, the
  tree, Home and the bell, for everyone, and "Acme's n8n" to other AIs. Its own
  `you:` line says "n8n for Acme". Its commits are authored by the organization, with an email at
  this Quillipi's own address that receives no mail, so GitHub links them to nobody; when a person
  commits its changes, the organization is a co-author.
- **With no person of its own**, its held commits wait for anyone who can review them there, and
  undoing its changes needs Can review. It gets the organization's instructions and each notebook's
  own, with no person's part. It makes no notebooks: a new notebook needs a person to set it up
  and share it.
- **When the organization is deleted** its keys stop, and whatever uses one is told who deleted it
  and until when it can be restored; restored, they work again; once it is erased, they go.
- **The audit log** keeps each key made, renamed, changed (its mode or its notebooks) and deleted,
  with who did it. An entry that a later release wrote reads as a plain sentence, rather than
  "undefined", after going back to this one.
- **Going back to 0.11.1** keeps everything, and an organization key there is refused, as if the
  person it worked for had left; 0.11.1 shows it nowhere, and its audit log can't word the entries
  for organization keys.

## 0.11.1 (2026-12-19)

**A security fix for developers.** Vite, which builds the app and serves it while Quillipi is
worked on (`npm run dev:web`), moves from 8.3.4 to 8.4.4. Vite 8.3.0 to 8.3.6 let anyone who could
reach a development server opened to the network (`vite --host`) run code on that computer
(GHSA-p4f5-76q4-ffq7, critical). A Quillipi in the cloud never runs Vite's server, only the app it
builds, so no copy was exposed. Nothing to set up, and nothing else changes; storage stays at
version 6 for the library and 3 for each notebook, so going back to 0.11.0 still works.

## 0.11.0 (2026-12-18)

**AIs in teams** (Teams, step T4a): in an organization, every AI goes with the person it works
for, the organization chooses what AIs may do in its notebooks and which may come in, a notebook
can be stricter still, and an AI's instructions come in layers, each signed by who set it.
Nothing to set up. The library moves to storage version 6, so going back to 0.10.3 leaves
Quillipi closed, saying why, until you deploy 0.11.0 again; nothing is lost.

- **Each AI with its person.** To anyone but its own person, an AI goes by its name and its
  person's: "Codex (Ravi Rao)" in History, the margin, the tabs, the tree, Home, the bell and the
  audit log, and "Ravi Rao's Codex" to other AIs. Your own AIs keep their plain names, so a
  Quillipi of one person looks as before. Two people's AIs of one name are two rows in History,
  and **Undo <AI>'s changes…** takes out only that person's.
- **What an AI is told.** map's `you:` line says whom it works for and why it may do less here,
  such as "read and write, commits wait for review (Acme’s rule for AIs)", and `here now:` names
  other people's AIs with their person. Every refusal says which rule refused it and who can
  change that.
- **An organization's Settings → AIs**, changed by its Owners and Admins: what AIs may do in its
  notebooks (**Read and write**, **Commits wait for review** or **Read only**); which AI apps may
  come in (every app, or only those ticked, by the name each signs in with); and whether people's
  access keys may. It lists everyone's AIs that can work there, with their person, what each may
  do there and when it was last used. Members see the rules, read-only. A change applies from
  each AI's very next call.
- **Commits wait for review** holds every AI commit in History, as **Commits wait for you** does,
  for the AI's own person to approve with Can edit, or for anyone who can review.
- **A notebook's own rule for AIs**, in its **Settings → AIs**, for people with Full access:
  **Commits wait for review**, or **Read only**, as for a sensitive notebook. It only lowers what
  its organization allows, never raises it. Your own notebooks have it too.
- **Instructions in layers.** An organization has instructions for every notebook in it, in its
  **Settings → Instructions**, which its Owners and Admins write and everyone in it reads. In an
  organization's notebook an AI gets three parts, each signed: its person's own, then the
  organization's, then the notebook's; where they differ, the later ones win. Before, every AI
  there was told they came from the Quillipi's owner; now each part says who set it, and the
  app's preview shows exactly what an AI working for you gets.
- **Agents by space.** In an organization, **Agents** shows your AIs as they work there: each with
  its own mode, the organization's notebooks it may use and what it may do in them, or why it
  can't come in; then the organization's rules for AIs and its instructions, read-only. The space
  chip on its band switches it and stays on Agents. In Your notebooks the page is as before.
- **The audit log** keeps each change to the rules for AIs, to a notebook's own rule, and to the
  organization's instructions.
- **Making notebooks.** An AI makes a notebook in an organization only while its rule is **Read
  and write**, since a new notebook's first commit couldn't wait for review; it is told so.
- **Going back to 0.10.3** leaves Quillipi closed, saying the library was saved by a newer
  Quillipi (storage version 6), until you deploy 0.11.0 again; nothing is changed or lost. 0.10.3
  knows no rules for AIs, so it would let AIs write where an organization said Read only.

## 0.10.3 (2026-12-16)

**Deleting** (Teams, step T3c): delete a notebook, or a whole organization, with its name typed,
and it waits 30 days in **Recently deleted**, where it can be restored as it was. Then Quillipi
erases its copy here; its history stays in its GitHub repo, which Quillipi never deletes.
Nothing to set up. Storage stays at version 5 for the library and 3 for each notebook.

- **Deleting a notebook** is for people with Full access to it: Delete… in its card's ··· on
  Home, in its overview's ···, or at the end of its Settings → General. One dialog says who loses
  it now, where it waits and who can restore it, what stays on GitHub, and how many uncommitted
  changes go with it; type its name to confirm. Everyone who could see it loses it at once: it
  goes from their Home, every page open in it closes saying who deleted it, and their AIs are told
  what happened and until when; opening it later says the same, by whom and until when. Its name
  in its space is free again at once.
- **Deleting an organization** is for its Owners, now whatever it holds (before, only an empty
  one could go, at once and for good). Its notebooks, people, invites, rules and audit log wait
  with it, and its address is kept for it. Everyone in it loses it at once; someone in no other
  organization here can't come in until it is restored, and the dialog counts them; the app, and
  signing in again, tell them what happened and until when. Its Owners still can come in, to
  restore it.
- **Recently deleted** sits under Archived in the side panel while it holds anything you may
  restore, and opens each space's page: an organization's lists its deleted notebooks for people
  with Full access, and yours lists your own and the organizations you deleted as their Owner.
  Each row says who deleted it and when, how many days are left, and how its backup to GitHub
  stands (an organization's, which of its notebooks aren't backed up), with **Restore**. A notebook comes back with its words, history, AI instructions and
  who could see it; under another name if a notebook took its own meanwhile, which Restore says.
  An organization comes back with its notebooks, its people in their roles, and its invites that
  haven't ended.
- **Undo.** After you delete something, Home says it waits in Recently deleted, with Undo, which
  restores it and opens it again.
- **Not backed up?** A notebook whose backup to GitHub stopped, or never ran, has no history
  anywhere else, so its dialog and its row warn in red that after 30 days nothing of it is left.
  Its Settings → Backup now has **Try again** for a backup that stopped or keeps failing.
- **Erasing.** After 30 days, Quillipi erases each notebook's room once GitHub has every commit;
  a push still on its way is waited for, an hour at a time, up to 7 more days. An erased room is
  never given to another notebook, and its GitHub repo is never deleted: to bring its history
  back, rename the repo on GitHub and add it by its new name. The organization's audit log says
  what Quillipi erased, and whether GitHub had all of it.
- **Going back to 0.10.2** is safe: what is deleted stays out of sight, and what waits in
  Recently deleted keeps until you deploy 0.10.3 again, though 0.10.2 can't restore or erase it,
  and its audit log shows deleting's entries without their words. A notebook made under 0.10.2 in
  a room 0.10.3 had erased keeps working once you are back on 0.10.3; its backup stops, since the
  repo of that name holds the older notebook, and says so.
- **Under `wrangler dev`**, `POST /dev/erase {"days": 31}` erases as if that many days had passed,
  to try Recently deleted without waiting a month.

## 0.10.2 (2026-12-16)

**Guests** (Teams, step T3b): share a notebook with someone from outside your organization by
their GitHub username, and they join as a Guest who sees only the notebooks shared with them.
Nothing to set up. The library moves to storage version 5, so going back to 0.10.1 leaves
Quillipi closed, saying why, until you deploy 0.10.2 again; nothing is lost.

- **Share by GitHub username.** Share's box takes a name from your organization or any GitHub
  username. A username outside it becomes "Invite @sana-k as a Guest": they get an invite for that
  notebook, at the level you choose, which waits 7 days for that GitHub account alone. Quillipi
  sends no email, so Share shows the invite with Copy link, and Cancel. Sharing more notebooks
  with them before they join adds those to the same invite; once they have joined, sharing is at
  once. Owners and Admins share with Guests, and Members with Full access to a notebook while
  "Members invite people too" is on.
- **What a Guest sees.** Only the notebooks shared with them, each at their own level, at most
  Can review: Full access, which changes who can see a notebook and its settings, stays with the
  organization's own people. A Guest sees the people in those notebooks' Share, but not People,
  Settings, other notebooks or New notebook, and has no notebooks of their own here. Opening
  Quillipi takes them to the organization's Home, which says they are a Guest and how many
  notebooks are shared with them, with Leave in its ··· menu. Their AIs see the same, capped by
  their level.
- **The invite page** for a Guest names the notebook and their level only to the GitHub account
  it waits for, once signed in; before that, a forwarded link says only who invited whom to what
  organization. Join opens the notebook.
- **Places.** During early access an organization has room for 10 Guests, their invites
  included, apart from its 10 people. A Guest's invite no longer takes one of the people's
  places, and Plan shows how many Guests there are.
- **A Guest with no notebook left leaves.** When the last notebook shared with a Guest is taken
  back, or moves out of the organization, they are no longer in it: their open pages close, saying
  why, and their AIs are refused at their next call. The audit log says who left them so.
- **People** lists Guests in a card of their own, each with the notebooks shared with them that
  you can see. Owners and Admins can make a Guest a Member, while there is room, or a Member a
  Guest, who keeps only the notebooks shared with them by name, at most Can review. Waiting lists
  Guests' invites with their notebooks.
- **Moving a notebook out of an organization** is now for its Owners and Admins. Since 0.10.0 a
  Member with Full access to an organization's notebook could move it into their own notebooks,
  where nobody else in the organization could see it.
- **Fixed, from 0.10.0's live check:** when a notebook closes on you, the side panel lists the
  notebooks of its space instead of nothing, and the page leads to its organization's Home while
  you are still in it, rather than to your own.
- **Fixed: an AI refused at the door hears why.** Since 0.9.1, an AI whose person is no longer
  in this Quillipi, as a Guest is once the last notebook shared with them is taken back, was to be
  told so at its next call (`401`, `invalid_token`, with the reason). On Cloudflare it got an error
  instead: the refusal lost its kind on its way from the library to the Worker, so the door took
  it for a crash. It was refused all the same; only the reason was lost. The library now answers
  the door's question with the refusal itself, and the tests' stand-in for Cloudflare loses an
  error's kind as Cloudflare does, so they would have caught it. Found in this release's rehearsal.
- **Screen readers** hear each invite's Copy link and Cancel named for its person, as "Copy
  @sana-k's invite link", in Share, in People's Waiting and in Invite's list, where several sit
  together.

## 0.10.1 (2026-12-15)

**A security fix.** Since 0.9.1, an AI making a notebook in an organization (`create_notebook`
with `in`) had the organization's address read with a pattern whose time grew with the square of
a long run of slashes in it, so a very long one could keep Quillipi busy for seconds. The address
is now read in one pass, as everything else has been since 0.8.1, and finds the organization
exactly as before. GitHub's code scanning reported it as a polynomial regular expression.
Nothing to set up, and nothing else changes; storage stays at version 4 for the library and 3 for
each notebook.

## 0.10.0 (2026-12-14)

**Who may do what in each notebook** (Teams, step T3a): everyone who can see a notebook has a
level there, Can view, Can edit, Can review or Full access, and the notebook itself checks it on
every call, for people and for their AIs. Nothing to set up: every notebook in an organization
starts as before, with everyone in it able to edit. The library moves to storage version 4, so
going back to 0.9.2 leaves Quillipi closed, saying why, until you deploy 0.10.0 again; nothing is
lost.

- **The four levels.** Can view reads a notebook and its history. Can edit also writes, and
  commits their own work and work they wrote with others. Can review also commits, approves or
  undoes anyone's work. Full access also changes its title, line, colour and AI instructions, who
  can see it, and moves or archives it. Owners and Admins have Full access to every notebook in
  their organization, and your own notebooks are yours alone, as before.
- **Share**, a button at the top of every notebook (a sheet from the bottom on a phone), says who
  can see it and at what level. Someone with Full access chooses what everyone in the
  organization gets there (Can edit, Can view or No access), adds people from it with a level of
  their own, changes that level or removes it. No access keeps a notebook to the organization's
  Owners and Admins and the people added; nobody else sees even its name. Copy link copies its
  address. A notebook of your own says only you can see it, and offers Move to….
- **Only what you may use.** Someone who can only view a notebook reads it live, as it is written,
  with a calm line above the page saying who can give them edit access; New, dragging, the commit
  box and everything else that would change it are gone. With Can edit, History's Now ticks only
  your work and work you had a hand in; anyone else's waits for someone who can review. Other
  people go by their names in History and the margin, after you and before the AIs.
- **At once.** A level changed, a role changed, a notebook moved, or someone leaving reaches their
  open pages within seconds: they turn read-only or editable, or close saying why. A save refused
  because a level dropped keeps the words on the device, with Copy, and they go in if edit access
  comes back.
- **AIs never do more than their person.** An AI whose person can only view a notebook only reads
  it; its replies say so, and who can change that. Its person's level is checked on every call.
- **Settings for each notebook**, in its ··· menu, for people with Full access: General (title,
  line and colour, saved as one commit; Move to…; Archive), Access (as Share), AI instructions
  and Backup. Anyone else can read the AI instructions. View on GitHub is for the owner of this
  Quillipi, whose GitHub organization holds the repos.
- **An organization's rules**, in its Settings → Notebooks: what new notebooks give everyone,
  whether Members make notebooks (on, as before), and every notebook in it with who can see it,
  each with its Share. In People, whether Members invite people too (off, as before): they invite
  by username, as Members, and see and cancel their own invites. A Member who makes a notebook,
  or moves one in, gets Full access to it.
- **The audit log** says who changed what everyone gets in a notebook or someone's own level,
  who changed the rules, and who archived a notebook or brought it back.
- **Fixed:** moving a notebook out of an organization closes, at once, the pages of the people
  who can't see it any more (since 0.9.1 they stayed open until reloaded), and a notebook that
  closes on someone leaves nothing of it in the side panel. History's links to GitHub use the
  notebook's repo, which an organization's notebook names by its room, not its address. Your face
  in History is your own GitHub picture, and on a notebook's overview each commit shows its own
  author's face. A live connection that drops without a word, such as a phone losing its network,
  no longer logs an error in the notebook's room or the library.
- **Upgrade: the library moves to storage version 4**, the notebooks stay at 3. Every notebook
  keeps what it gave before: everyone in its organization can edit it. Going back to 0.9.2
  afterwards, the app and AIs answer that the library was saved by a newer Quillipi (storage
  version 4; 0.9.2 reads up to 3) and change nothing, until you update again.

## 0.9.2 (2026-12-13)

Fixes from 0.9.1's live check, with a second GitHub account. Nothing to set up, and no storage
change: going back to 0.9.1 works.

- **Invited people can sign in.** Since June 2025 GitHub lets only the members of the
  organization that owns a private GitHub App sign in to it, and Quillipi made its App private,
  so the people you invited got GitHub's 404. New Quillipis make their App public. If yours was
  set up before, People and the Invite dialog tell you, with a link to the App's Advanced
  settings, where **Make public** fixes it; the notice goes once GitHub says it is public. Public
  lets any GitHub account sign in to the App or install it, which gives them nothing here:
  Quillipi still lets in only you and the people you invite.
- **Copy link copies only the link**, ready to paste in an address bar or a message; Copy all
  still gives a line for each person.
- **A username shows once** for someone with no name on GitHub.
- **Someone out of every organization is offered Sign out**, not a Home they can't open.
- **The laptop program** gives every save a temporary file of its own, so two saves of one file at
  once can't fail one of them with `ENOENT`, even from two engines on one folder, as a test on
  Windows found. A save that fails removes its temporary file, which Git would otherwise show as a
  new file. `quillipi import` finishes saving before it returns.
- **Tests on Windows:** the typing test waits until the notebook has heard the signal, and leaves
  out the notebook's info, which can arrive at any time, so it passes on a slow machine. Every
  laptop test saves the notebooks it opened before their folders are deleted, as Quillipi does on
  exit, so no save comes during or after the deletion and no `inklog-test-…` folder is left in the
  computer's temporary folder.

## 0.9.1 (2026-12-12)

**People join** (Teams, step T2b): invite people to an organization, by their GitHub username or
with a link, and they sign in with their own GitHub account, see its notebooks and connect their
own AIs. Nothing to set up. The library moves to storage version 3, so going back to 0.9.0 leaves
Quillipi closed, saying why, until you deploy 0.9.1 again; nothing is lost.

- **Invite**, on an organization's Home or in Settings → People: type GitHub usernames, choose
  Member or Admin, and Invite. Each invite is for that one GitHub account and lasts 7 days; Copy
  link gives the link to send them, since Quillipi sends no email. Below, the organization's
  **invite link** lets anyone who has it join as a Member, for 7 days; Reset stops every copy of
  it at once, and whoever joined with it stays. During early access an organization holds 10
  people, counting those invited.
- **The invite page** says who invited you, to which organization, as what, and for which GitHub
  account, and nothing of its notebooks. Continue with GitHub suggests that account; then Join, or
  Not now. It also says that your own notebooks there stay yours, and whose Cloudflare and GitHub
  keep everything. Someone invited who opens the Quillipi's address is sent to their invites.
- **After joining** you are on the organization's Home, with Connect your AI on top. You get its
  notebooks and your own space for notebooks of yours, which nobody else sees; your AIs connect as
  you, and their changes and commits carry your name.
- **People**, a tab in the organization's Settings, lists who is in it, their role and when they
  were last here, the invite link, and the invites still waiting (Copy link, Cancel). Owners and
  Admins change roles and remove people; only an Owner changes who the Owners are, and the last
  Owner stays one. Anyone can Leave. The band on its Home shows their faces. Guests come later,
  with sharing single notebooks.
- **Removal and leaving take effect at once.** The person's pages in the organization's notebooks
  close within seconds, saying why, and offer to copy any words not saved yet; their AIs are
  refused at their next call and told why. Out of every organization, they can't come in at all
  until invited again.
- **Sign out everywhere**, in the menu under your picture, signs out every browser and installed
  app signed in as you, at once. Your AIs stay connected; disconnect one on the Agents page.
- **Each person's own.** Your instructions for AIs, your default notebook, the Agents page and its
  log, your access keys and the notebooks you make (20 a day, and 100 a day for everyone) are
  yours alone. Owners and Admins hear on Home's bell who joined or left, and the audit log lists
  every invite, join, removal and role change. Only you, the Quillipi's owner, make
  organizations, and an organization with people in it can't be deleted yet.
- **A moved notebook keeps its old address for 90 days** (from T2a's live check): an AI or a link
  that uses `acme/roadmap` after the notebook moved still reaches it, and the app moves to its new
  address, taking along any words your device kept under the old one; a notebook made with that
  address takes it from then on.
- **`map` tells each change once.** Its "since your last visit" told work still uncommitted again
  on every map until someone committed it; now a chat hears of a change once, and again only when
  it changes again (from T2a's live check).
- **Tests on Windows:** every test may take 30 seconds instead of 5, and the file watcher's tests
  wait until it is ready, so Git-heavy tests pass on a busy Windows machine.
- **Upgrade: the library moves to storage version 3**, the notebooks stay at 3. When it first
  opens, your instructions, default notebook, last visit and the Agents page's log become yours by
  your GitHub account, and you stay signed in. Going back to 0.9.0 afterwards, the app and AIs
  answer that the library was saved by a newer Quillipi (storage version 3; 0.9.0 reads up to 2)
  and change nothing, until you update again.

## 0.9.0 (2026-12-12)

**Organizations**, the first part of Teams (step T2a): spaces of their own for a team's notebooks,
each with its Home, its settings and its plan. For now only you can sign in, so every organization
holds just you; inviting people comes next (T2b). Nothing to set up, and the storage versions stay
the same, so going back to 0.8.2 still opens everything.

- **The space switcher.** The space you are in sits at the top of the rail: your own notebooks, or
  an organization. Pressed, it lists your spaces with your role in each, and Make an organization.
  Home, the panel and New notebook follow the space you are in; on a phone the space's name on
  Home's band opens the same list as a sheet.
- **Make an organization**, in two short steps: its name, its address (`acme`, made from the name
  until you change it, and checked as you type) and its colour; then the Teams plan: $29 a month
  per team, free during early access, kept for life by the teams that join now, with nothing
  charged without asking; up to 10 members and 10 guests. Start free makes it, with you as its
  Owner, and opens its Home.
- **An organization's Home** is your Home in its colour: a band in its colour with its plan and who
  is in it, its notebooks as folders, New notebook to make one there, and Settings. Its Settings
  have General (its name, address and colour, and deleting it once it holds no notebooks), Plan,
  and the Audit log: who made it, renamed it, changed its address or colour, made a notebook in it
  or moved one in or out, for 90 days, which nobody can edit.
- **Notebooks in organizations.** A notebook in Acme is at `/o/acme/n/roadmap` in the app, and is
  `acme/roadmap` for AIs. Its GitHub repo gets a permanent name when it is made, `acme-roadmap`,
  which never changes. Your notebooks stay as they were: `/n/inklog`, and `inklog` for AIs.
- **Move to…** on a notebook's menu, on Home or its overview, moves it into an organization or back.
  Only where it lives changes: its history, its repo and what your AIs may do with it stay. An AI
  that uses its old name still reaches it, and is told its new name first; old links still open it.
- **For AIs.** `create_notebook` takes `in`, an organization's address, to make the notebook there;
  `map` and the instructions name organizations' notebooks by their addresses. An AI reaches only
  the notebooks its person may see, ready for the people T2b brings.
- **An organization's address** can change; its old one keeps reaching it, for links and AIs, for 90
  days, and nobody else can take it until then.
- **Each person sees only their own.** Every answer the app, the door and Home's live connection give
  holds only the notebooks the person may see: their own and their organizations'. Another person's
  notebook answers as one that doesn't exist. With one person nothing is hidden; this is what lets
  T2b open the door to others.
- **Going back to 0.8.2** still opens everything: organizations' notebooks show as yours, by their
  repo names, and AIs reach them that way.

## 0.8.2 (2026-12-11)

The last code scanning alert after 0.8.1. Nothing to set up, no setting or notebook changes, and
the storage versions stay the same.

- **A drawing's labels get only checked numbers.** Each shape's label was drawn from a copy of the
  shape with its checked position laid over it (`{ ...element, x, y, w, h }`), and code scanning
  followed the shape's own values through that copy into the drawing (alert #19). Those values
  were always replaced, so nothing could get through; now the label gets the label, the kind and
  the checked frame alone. Every drawing comes out exactly as before, checked on 2,000 random
  canvases.

## 0.8.1 (2026-12-11)

Security fixes for every alert GitHub's code scanning and Dependabot raised on 0.8.0. Nothing to
set up, no setting or notebook changes, and the storage versions stay the same, so going back to
0.8.0 still works.

- **Long text can't keep Quillipi busy.** Six places read text with a pattern that, on a long run
  of one character in the wrong place, took time growing with the square of its length: a
  commit's `Co-authored-by` lines and the emails written into them, a folder's name, the visit an
  AI passes back, a commit message's blank lines, and spaces around formatted words. 100,000
  characters took about four seconds, and a megabyte would take minutes; on the laptop, where one
  engine answers everyone, one such call could stop Quillipi answering anyone. Each now reads the
  text once, in a moment, and reads everything else exactly as before, which the tests check
  against the old patterns on thousands of random strings. Looking for more of the same found
  two that code scanning hadn't: the organization's name typed in the setup, and a section's
  line holding U+2028 or U+2029 (separators some apps paste for a new line), before which a long
  run of spaces took seconds to read. Such a line is now also read as its block, a heading or a
  list item, as GitHub reads it, where before it came back as a plain paragraph.
- **What an AI writes stays in the blocks it names.** A section's file keeps a table's row, a code
  block's language and every text on one line, and reads a lone carriage return (`\r`) as a line
  break too. An AI could put a line break in a table cell or a language, or a `\r` in any text,
  and when the section was next read from its file, what followed became other blocks: a heading
  that took a paragraph's ID, or the rest of a section folded into a code block, past the review
  a large deletion waits for. Now `patch` refuses these, as it already refused new lines in text
  (`✗ ^d4k2m8p1: table cells are one line`), and a line break in a table cell is written as a
  space, whatever sent it. Code scanning had flagged the cells' escaping for backslashes, which
  need none: a cell reads back exactly, `\|` included, and a test shows it.
- **A drawing's colours are escaped too.** The palette a canvas is drawn with was written into the
  drawing as given. It only ever came from Quillipi itself; now it is escaped like everything
  else drawn, so no colour could become markup.
- **Each page escapes its own title.** The setup, sign-in and consent pages took the tags out of
  the tab's title with a pattern that a `<` with no `>` after it could get past. Every title,
  such as the name an app gives itself on the consent page, was already escaped before it got
  there, so nothing could; now each page escapes its title itself, for the tab and the heading.
- **A failed call says what went wrong, and nothing more.** When something the app asks for
  fails, its answer is the error's message, as before; anything else thrown is answered with
  "Quillipi couldn’t do that. Try again." instead of its own text, which could have held a stack
  trace.
- **Dependencies updated**: `ws` 8.23.2, for the laptop program's live connections (a peer could
  use up its memory with automatic pong replies); `cross-spawn` 7.1.2 inside the MCP SDK (three
  command-injection advisories on Windows; Quillipi never starts a program with it); and
  Wrangler 4.172.1, whose local runtime had the same `ws` advisory. `npm audit` finds nothing,
  here or in a copy.

## 0.8.0 (2026-12-11)

**People in the engine**: every change, commit, kept version and undo now belongs to a person, by
their GitHub account, or to an AI working for one. This is what Teams is built on; with one person,
you, nothing on screen changes.

- **Each person's own changes.** Every uncommitted block records the people who changed it, by their
  GitHub account's number, and each AI by its connection, with the person it works for. Your commit
  takes your own changes and your AIs' by default, as before, while a change someone else made,
  alone or with you, starts unticked until you tick it. What each person leaves out, ticks and last
  saw is kept for them alone, and someone else changing a change you ticked unticks it again.
- **Commits name their people.** A commit is made as the person who committed, and an AI's commit,
  or one held for review and then approved, as the person the AI works for. Every other person whose
  work it holds gets a `Co-authored-by: Name <email>` line after the InkLog-Agent lines, which GitHub
  shows as a co-author, and History says `Karan with Priya (ChatGPT)`. An AI still commits only the
  blocks no person also changed, and its reply names the people it left them for.
- **Kept versions and undo per person.** Where two people's saves change the same words, the
  earlier writer's version is kept for them; an AI's is kept, as before, for the person whose save
  replaced it, and the AI is told who. Every undo, approval and rejection is the person's who did
  it, and the AIs whose work it took out are told their name. An AI is told who is typing in a
  block (`Priya is typing in it now`), and `here now` lists each person typing.
- **Each live connection knows its person.** Quillipi tells a notebook who is signed in on every
  call, saying so itself whatever the browser sends, and a notebook answers nothing that doesn't
  say. An editor left open from before the update reconnects on its own.
- **Upgrade: every notebook moves to storage version 3** (the library stays at 2). When a notebook
  first opens, your changes and choices in it become yours by your GitHub account, uncommitted work
  included. Going back to 0.7.4 afterwards leaves your notebooks closed, saying why, until you update
  again; nothing is lost. Nothing to set up. The laptop program is unchanged for you: its one person
  is the folder's Git settings, as before.

## 0.7.4 (2026-12-10)

**What each AI may do, and where**: every AI app and access key has a mode and the notebooks it may
use, which only you choose, and every change to them is listed.

- **Three modes.** **Read and write**, as every AI could until now; **Commits wait for you**: it
  edits, and every commit it makes (with `commit`, or `commit` on `patch` or `organize`), the
  folders and order included, waits for your review in History, "It is set to Commits wait for
  you", with Approve and commit or Undo; and **Read only**: it gets only the six tools that read, and
  anything else is refused with why: `✗ ChatGPT may only read here, so it can’t use patch. Only
  people change what an AI may do, on the Agents page.` Access keys get the same three in place of
  Read and write or Read only.
- **Notebooks per AI.** All notebooks, new ones too, or only the ones you tick. An AI is told of
  its notebooks alone, in its instructions and in `map`, reaches no other (`✗ ChatGPT may use only
  these notebooks: kimet-docs. …`), and its default is yours when it may use it, else the first of
  its own. Only an AI that may read and write every notebook can make one.
- **On the Agents page**, each AI's row has a chip with its mode and, under its name, its
  notebooks. The chip, or **What it may do…** in its ··· menu, opens one dialog for both. It
  applies from the AI's next call, since Quillipi asks on every request. Some apps, such as
  claude.ai, keep the tools they listed first: after switching an AI from Read only, if it still
  can't write, remove the connector in that app, add it again and start a new chat. The dialog
  says so.
- **When an app connects**, the page it shows has the three modes, with Read and write picked. It
  names no notebook, since it is shown before GitHub says it is you; choose them on the Agents
  page. An app connected before keeps what you chose for it.
- **Every change is listed**, in a new card at the end of the Agents page, **Changes to what AIs
  may do**: an AI connecting (or again after you disconnected it), a mode or notebooks change with
  what it was, a disconnect, a key made or deleted. The bell rings when an AI connects or a key is
  made; your own changes don't ring it. No AI tool can change any of this.
- **Each AI's mode in its `you:` line**: `you: ChatGPT · visit v7k2 · read only`.
- **Workers KV, counted.** Quillipi counts its own Workers KV operations each day, and **Connected
  AIs** warns once one kind passes 80% of what Cloudflare's free plan allows a day (1,000 writes,
  deletes or lists, 100,000 reads), saying when the limits end and what to do.
- **Also:** if Quillipi's library can't be asked when an app signs in, the sign-in now stops with
  "Quillipi couldn’t note this app" rather than going ahead, so a mode you chose there is never
  lost. A change held for review to the folders and order says so in History, and Undo puts them
  back as last committed.
- Nothing to set up, and the storage versions don't change. Going back to 0.7.3 still works, but
  there every app may read and write every notebook again, and a key keeps only Read only, until
  you update.

## 0.7.3 (2026-12-09)

**Who's here, who wrote what, and undo one AI**: with several AIs in one notebook, each sees who
else is at work and where, and you can take one AI's work back out in one go.

- **Here now.** map's header says who else is at work, the latest first: `here now: Karan typing in
  start-here (just now) · ChatGPT in plan (1m ago)`. That is other chats that called in the last 5
  minutes, with the section their last call named, and you while you typed in the last 5 minutes. A
  patch's reply ends with the same line for the sections it edited, so an AI can work elsewhere
  while another writes there.
- **Who changed what.** read ends each section with its uncommitted blocks and who made them:
  `uncommitted: ^p1 edited by ChatGPT 1m ago, you before · ^p9 new by Karan just now`. With `who:
  true` it also says who last committed each block, grouped by commit, like `git blame`:
  `committed: #158 by ChatGPT 2h ago: ^p1 ^p4 · #120 by Karan 3d ago: ^p2`. changes groups what
  changed by who made it, others first and the chat itself last, as "you".
- **Undo one AI.** In History's Now, an AI's row has a ··· menu with **Undo ChatGPT's changes…**. It
  opens a card that says, paragraph by paragraph, what goes back: a paragraph only it changed goes
  back as committed; where another AI or you wrote in it too, only its own words come out (where
  that merges cleanly; else the card says why it stays); a paragraph another AI added and it
  deleted comes back. Then Keep or Undo, and the AI is told in its next reply. Changes held for your
  review keep their own Undo.
- **Edit wars.** When two AIs keep putting a paragraph back to what it was before the other's
  change, the second time within 10 minutes the paragraph is held for every AI for 10 minutes: `✗
  ^p1: held for AIs for 9 more minutes, since Claude and ChatGPT kept undoing each other in it`. You
  can still edit it. The bell rings ("Claude and ChatGPT keep undoing each other in a paragraph of
  Plan. AIs can’t change it until 14:32; you still can."), on Home too, a ⏸ beside the paragraph
  says the same on pointing, both AIs are told, and `quillipi calls` counts it.
- **Limits.** One AI app may make 60 writing calls a minute and change 2,000 blocks an hour in one
  notebook, all its chats together; past that, a call is refused, saying when to try again. Reading
  is never limited. They are kept with the notebook's local state, so a cloud room's nap doesn't
  reset them.
- **Also:** "chat idle · 2h" under an AI in Now once its chats have been quiet for 30 minutes, in
  place of "still working here". Deleting a section or a folder warns first when AIs have
  uncommitted work there, which deleting would lose. An AI is told in its next reply when someone
  else moved a section it had moved, and where it is now.
- read takes one new argument, `who`. claude.ai keeps the tools it read first, even in new chats:
  to get it there, remove the connector, add it again and start a new chat. Without that, nothing
  else changes.
- Nothing to set up, and the storage versions don't change: 0.7.2 keeps the new records as they
  are, so going back still works.

## 0.7.2 (2026-12-08)

**Words you write offline are never lost**, even when the page closes before they are saved.

- **Kept on this device.** What you write is also kept in the browser's own storage until
  Quillipi has it. If the page goes first, as it does on a phone when Android frees an app left in
  the background, the next time you open that section your words come back and are saved, with a
  line saying so: "Your unsaved words were kept on this device, and they're back." They are merged
  with whatever changed meanwhile, as in 0.7.1: where an AI changed the same words, yours stay and
  its version is kept for you under a paperclip. Before, unsaved words lived only in the page, and
  in the 0.7.1 live check a phone lost every offline edit this way. Each window keeps its own
  copy and takes over the copies of windows that are gone (closed, or thrown away by the phone);
  a copy is kept 30 days at most.
- **Saved the moment the connection is back.** When the live connection comes back, each open
  section saves at once over it, even with nothing new: a save names the version it started from,
  so Quillipi answers with everything that changed meanwhile. Before, the editor first fetched the
  section, and when a network change broke that fetch nothing tried again, so your words waited
  until the connection dropped once more; and a copy fetched that way could arrive after a newer
  save.
- **A connection that stopped answering is replaced.** A save with no answer in 10 seconds, or
  the device saying it went offline, drops the connection and opens a new one at once, and when
  the device is back online it connects without waiting. Coming back to the app after 5 seconds
  away checks that it is still in step. Before, after a network change the page could say Saved
  for a minute, then Saving… into a dead connection.
- **Calls a network change breaks are tried again**, after half a second, then twice as long
  each time, up to every 8 seconds: the notebook's info after reconnecting, opening a section,
  the last commit the margin compares with, the History panel's changes, and a kept version's
  card and its buttons, which could wait on Opening….
- Nothing to set up, no reconnecting, and only the app changes: the storage versions don't, so
  going back to 0.7.1 still works.

## 0.7.1 (2026-12-07)

**You and an AI on one paragraph**: nothing you or an AI writes is lost when you both edit the
same paragraph.

- **AIs wait while you type.** While you type in a paragraph, the editor tells Quillipi every two
  seconds, and AIs leave that paragraph alone until four seconds after you stop: `✗ ^p1: Karan is
  typing in it now, so nothing changed. Try again in a few seconds, or edit other blocks.` Before,
  they were held off only for four seconds after a save, so an AI could change the paragraph while
  you were still typing in it. A drawing open in the drawing editor is held the same way. Adding a
  paragraph after yours still works.
- **Your save merges word by word.** If an AI's edit of your paragraph gets in anyway (you were
  offline, it came a moment before you started typing, Quillipi's room had napped), your save keeps
  both: Claude's "solo founders" and your "quick" end up in one sentence, shown at once, with your
  cursor where it was. Before, your save took the whole paragraph, and the AI's edit was lost
  without a trace.
- **Where you both changed the same words, yours stay, and the AI's are kept for you.** A
  paperclip in the margin, beside the paragraph, opens a card with the difference (red yours,
  green the AI's) and **Use Claude's**, **Merge** (its other changes in, your words where you both
  changed them) or **Dismiss**. Use and Merge are your own edits, so Ctrl+Z undoes them. If you
  deleted a paragraph an AI had just changed, it stays deleted and its version is kept, with **Put
  it back**; if an AI deleted a paragraph you were editing, it stays, with **Delete it**. Up to 100
  versions are kept, each for 30 days, and the bell rings for them, on Home too.
- **The AI is told**, once, in its chat's next reply: `Karan's edit replaced yours in plan ^p1; your
  version is kept for Karan.` It is also told when you undo its uncommitted changes, reject its
  changes held for review, or undo its commit.
- **Two of your windows** work the same way: the later save wins the same words, and the earlier
  version is kept for you.
- The editor shows changes from elsewhere by replacing only the words that differ, so your cursor
  stays put, and in the cloud a save's answer always reaches the editor before news of anything
  that happened after it.
- Nothing to set up, no reconnecting, and the storage versions don't change: 0.7.0 keeps the new
  records as they are, so going back still works.

## 0.7.0 (2026-12-07)

**Clashes**: when two AIs edit one paragraph at once, both edits are kept, unless they changed
the same words.

- **Edits from an older version are merged.** Before, an AI's edit was refused whole when someone
  had changed the paragraph since it read it, even if they touched other words, and it had to read
  and send everything again. Now Quillipi keeps the paragraph's recent versions and merges the two
  edits against the one the AI read: word by word in text, line by line in code, cell by cell in
  tables, a task's tick apart from its words, and on drawings each AI's new shapes and arrows. The
  reply says so, with the text now: `✓ edited ^p1, merged with the change by ChatGPT (just now)`.
- **Only the same words clash**, and the reply says who changed them, when, what they took out
  and put in, and the text now: `✗ ^p1: ChatGPT changed the same words 3m ago: "fast" → "quick"`.
  When a call fails, only its failed ops are listed, by number, with `Nothing was applied. The
  other 3 ops were fine: send the call again with op 2 redone.` Before, a failed call still showed
  the ops that would have worked as done.
- **The same change counts as done** (`✓ ^p1 already says that`), and so does deleting a
  paragraph someone already deleted. A `find`/`with` still applies when its words are in the text
  now exactly once.
- **Deleted paragraphs.** An insert after one goes after the nearest paragraph before it that is
  still there, and says who deleted it. An edit of one says who deleted it and where to insert the
  text again, and a patch for a deleted section says who deleted it.
- **A call sent twice is applied once.** When an app retries a patch or organize after a timeout
  within 5 minutes, the second gets the first's reply instead of adding everything again; a
  create_notebook sent twice makes one notebook.
- **One section, not two.** An AI making a section whose title another section in that folder has
  is told to write in that one, with who made it, instead of making "pricing-2".
- An insert says when another AI's new paragraph now comes right after it. A clash with a paragraph
  someone split shows both parts.
- **The change log**, in `.inklog/log/`, one small file per section, keeps a week of who changed
  which paragraph and when, and each earlier version for a day, or for as long as it isn't
  committed. It replaces the record 'since you read' used, and takes it in when a notebook opens.
- **Moves are credited right.** An AI's move could show as yours, when the order against the last
  commit put the change on another paragraph than the one it moved, so the AI's commit left it.
- `quillipi calls` counts the edits merged with others' changes and refused for a clash, per
  session and in total, so how often AIs meet can be measured.
- Nothing to set up, and the storage versions don't change: 0.6.4 never reads the change log, so
  it can still open everything 0.7.0 saved.

## 0.6.4 (2026-12-07)

**Connect your AI**: the steps for every AI app, in one place, where Connect Claude was.

- **Pick your app, see its steps.** On the Agents page and in Home's Get started, your Quillipi's
  address is shown once, then the apps in three groups: **Chat apps** (Claude, ChatGPT, another
  chat app), **On your computer** (Claude Code, Codex, Cursor, VS Code, another tool) and
  **Scripts and agents** (an access key). The one you pick shows two or three numbered steps with
  the address and commands filled in, ready to copy; Cursor has a one-click **Add to Cursor**; an
  access key's first step opens **New key**.
- **Tried, or not yet.** Claude, Claude Code, ChatGPT, Codex and access keys are marked **Tried
  with Quillipi**, with the steps as they were tried. Cursor, VS Code and the other apps say **Not
  tried yet**: their steps follow their makers' docs. Whether it works or not, write to
  hello@quillipi.app.
- **What was learned trying them** is in the notes: ChatGPT's plugin, added once in the desktop
  app, works in Chat and Work, on chatgpt.com and on the phone, and OpenAI's plan rules; Codex in a
  terminal and in an editor shares the desktop app's server; Claude Code and Codex should be asked
  for their own **quillipi** server by name, so their work carries their own name.
- **After a Quillipi update that changes its tools,** remove the connector in claude.ai, add it
  again and start a new chat: claude.ai keeps the tools it read first, even in new chats.
- On the Agents page, the apps already connected have a tick.
- Get started's step is **Connect your AI**, and it ticks naming the AI that connected first, such
  as "ChatGPT is connected"; an access key ticks it when it is first used. Words that named only
  Claude (the Agents page's header, the default notebook's card, the rail's card) now say any AI.
- The library keeps the first AI's name in its settings table (`first_ai`), which 0.6.3 never
  reads, so storage stays at version 2 and 0.6.3 can still open everything 0.6.4 saved.
- **The laptop program**: two saves of one file at the same moment, such as a commit and a flush
  both saving `.inklog/state.json`, could fail one of them with `ENOENT`, since they shared one
  temporary file. Saves to one file now go one after another, and the last one stays.

## 0.6.3 (2026-12-02)

**Access keys**: a script or an agent that can't sign in, such as n8n, an agent built on OpenAI's
or Anthropic's API, or a GitHub Action, can now use your notebooks with a key.

- **New key, on the Agents page.** Give it a name and choose **Read and write** or **Read only**.
  The key, `qpk_` and 43 characters, is shown once, with examples for curl, n8n, OpenAI's
  Responses API and Claude's Messages API that have it and your address filled in. Quillipi keeps
  only its fingerprint (its SHA-256), never the key.
- **Send it as a header**, `Authorization: Bearer qpk_…`, to `<your Quillipi>/mcp`, the address
  every app uses. Any app that lets you add a header to an MCP server can use a key.
- **A key works as a connected AI** under the name you gave it: History, the margin and its
  commits name it (`InkLog-Agent: n8n`), its chats get visits of their own, and it commits only its
  own changes. Rename it from its ··· menu, as any AI. Its name is its own: no app or person can
  have it.
- **Read only** keys get only the six tools that read. Any other is refused, by the door and again
  inside the notebook, and map's `you:` line says `read only`.
- **Delete stops a key at once.** Unlike Disconnect, there is no minute's wait, because keys never
  touch Workers KV. What it hasn't committed stays, marked with its name, for you to commit or
  undo, and its name is free for a new key.
- A key that isn't known, deleted or mistyped, is answered `401` with a sentence that says so. At
  most 20 keys; they don't expire, and each sees every notebook.
- Nothing to set up: no new Cloudflare resource, and apps already connected see no change.
- **Storage stays at version 2.** The library's table of connections gains two columns, a key's
  fingerprint and whether it may write, which 0.6.2 never reads, so 0.6.2 can still open
  everything 0.6.3 saved; keys just don't work there.

## 0.6.2 (2026-12-01)

**Safe commits**: a commit holds its changes as they were when it was asked for, and names every
AI whose work is in it.

- **Nothing slips into a waiting commit.** A commit takes its changes the moment it is asked for.
  If it waits behind another commit, or while it is written, a change made meanwhile by an AI or
  by you stays uncommitted and credited to whoever made it. Before, it could go into that commit
  under the wrong name. Two commits asked for at once become two commits in a row, each with its
  own changes.
- **Credit for every AI.** When ChatGPT commits a paragraph Claude also edited, the commit ends
  with `InkLog-Agent: ChatGPT` and `InkLog-Co-Agent: Claude via claude.ai`, so GitHub shows it too.
  Your own commits name the AIs whose changes they hold. History shows "✦ ChatGPT, with Claude via
  claude.ai" and "You, with ✦ Codex", and an opened commit names everyone. An AI whose changes
  someone else committed is told once, in its next reply: `your changes went in #158 by ChatGPT
  (plan ^p1), crediting you`.
- **Now is grouped by who.** The History panel lists the uncommitted changes under you and each
  AI, then by section, each with its own tick. An AI's changes from the last 2 minutes start
  unticked, with "still working here", so its half-done work isn't committed by accident; tick them
  to include them. Commit takes exactly what is ticked on your screen. When you alone have changes,
  they show by section, as before.
- **One commit per task.** `commit` takes `sections`, such as `["pricing"]`, to commit only those
  sections' changes; the folders and order go in only without it.
- **Clear replies.** A commit's reply names the blocks it left and for whom ("Left 1 change
  uncommitted for ChatGPT, who changed it after you and will credit you: plan ^p4."), and what
  waits for your review. The same commit sent again within 5 minutes, as when an app retries after
  a timeout, says "Already committed as #157."
- **Held changes per AI.** A big deletion or cut is held with only the committing AI's own
  changes, and its card in Waiting for you names everyone who made them. Approving it credits them.
- `commit`'s definition is about 30 tokens longer, for `sections`; no other tool changes, and
  nothing needs setting up.
- The storage versions don't change, so 0.6.1 can still open what 0.6.2 saved. An older Quillipi
  shows a commit that credits more than one AI as yours, with the credit lines in its message.

## 0.6.1 (2026-12-01)

**Every chat by itself**: two chats of one AI app, such as two claude.ai chats or Claude Code on
two computers, are now told apart, so one chat never commits the other's unfinished work.

- **A visit for each chat.** `map` gives a chat its visit, such as `v7k2`, in a new `you:` line,
  and every tool takes it back as `visit`. Each chat then has its own "since your last visit", gets
  your AI instructions on its own clock, and commits only its own changes; a paragraph another chat
  of the same app changed after it is left for that chat. An app that never passes its visit works
  as before.
- **Told what changed since it read.** When someone else changes a section an AI read, the AI's
  next reply, from any tool, ends with a line such as `since you read: pricing ^p1 changed by
  ChatGPT`, once, so it reads it again before building on old text.
- **Work a chat left behind.** `commit` takes `adopt`, such as `["v9pq"]`, for the uncommitted
  work of an earlier chat of the same app once it has been idle for 30 minutes, or `["v0"]` for
  changes a chat made without its visit; the commit's reply offers them. Your words are never
  adopted, and you can still commit or undo any of it in the History panel.
- **A chat's first map in a notebook** says what happened recently, the last three commits and
  what others haven't committed, in place of "since your last visit".
- `quillipi calls` lists each chat as its own session.
- Each tool's definition is about 15 tokens longer, for `visit`. Nothing to set up: your apps get
  the new argument on their next connection. The storage versions don't change.

## 0.6.0 (2026-11-30)

**Every AI by its name**: each AI app's sign-in is now a connection of its own, such as ChatGPT,
Codex or Claude via Claude Code, and the work it hasn't committed carries that name. When several
AIs work in one notebook, each commits only its own work.

- **Each AI commits only what it changed last.** A paragraph ChatGPT changed after Claude is left
  for ChatGPT, which commits it, and Claude is told so; a paragraph you changed too waits for you,
  as before. Before, one AI's commit could carry another AI's unfinished work under its own name.
- **Names on every change**: the margin's card says who changed a paragraph, such as ✦ ChatGPT,
  then you; the History panel names the AI after each uncommitted change; the tabs, the tree, Home
  and the bell say which AIs changed what.
- **Connected AIs on the Agents page**: each AI with where it signs in from and when it was last
  used, and a ··· menu to **Rename** it (to tell two apart, such as Claude Code · laptop) or
  **Disconnect** it. A disconnected AI stops within about a minute; what it hasn't committed
  stays, marked with its name, for you to commit or undo. A second sign-in of an app with the same
  name is called, say, Cursor (2). An AI can't take your name.
- **Your apps keep working** with no new sign-in: an app that signed in before gets its connection
  on its next call, under the name it was credited by.
- **Upgrade**: the library and every notebook move to storage version 2, so an older Quillipi
  can't open them after this update. Uncommitted work an AI made before it shows as "AI (before
  the update)", and any AI may commit it, as before.
- The laptop program tells apps apart by the name each gives, as before.

## 0.5.0 (2026-11-25)

**Any AI app can connect, not only Claude**: ChatGPT (on chatgpt.com, and in the ChatGPT desktop
app's Work and Codex), Codex in a terminal or an editor, Cursor, VS Code with GitHub Copilot,
Gemini CLI, Le Chat and others that speak MCP. They use the same address, `<your Quillipi>/mcp`,
and sign in with your GitHub, as Claude does. Steps for each app come in a later release, once each
has been tried; Claude works as before.

- **Sign-in for every app.** An app that comes back by an app link, such as `cursor://…`, can sign
  in, and the consent page says that access goes to an app on this computer. An app that asks for
  `offline_access`, as ChatGPT may, is granted it, so it stays signed in. A registration that lists
  sign-in types Quillipi doesn't use, such as the device code Gemini CLI lists, has them left out
  instead of being refused.
- **Work is credited to each app by name**: ChatGPT, Codex, VS Code, Cursor and others, as Claude's
  is. Home and a notebook's page mark a notebook that any AI made, not only Claude. The laptop
  program credits Codex, Cursor, VS Code and Gemini CLI by name too.
- **Tools that every model takes.** No tool's schema is a union any more (JSON Schema's `oneOf` and
  `anyOf`), which some models and platforms refuse: `patch`'s ops are one flat shape, 1.6 KB
  smaller, so every step of every chat costs about 400 fewer tokens, Claude's included, and `read`
  takes a list of sections. What AIs sent before still works. Every tool has a title, and hints
  that say it only reads, or that its changes can be undone, for apps that ask before a tool writes.
- **What an app reads first.** The instructions' first paragraph says everything that matters in
  512 characters, since ChatGPT and Codex weigh only those, and names your notebooks, the default
  first. `map` names them too, so an app learns of a notebook made after it connected.
- **Apps that accept only JSON** are answered instead of refused with 406. Each connection leaves
  one line in Cloudflare's logs: how the app is credited, its name and version, and its version of
  MCP. Apps that show a server's icon show Quillipi's.

## 0.4.3 (2026-11-23)

Fixes from the first newcomer test, which went from no accounts to a first notebook in 23 minutes.

- **Turn on updates.** A copy made with the Deploy to Cloudflare button had no update check:
  Cloudflare's GitHub app can't add workflow files, so `.github/workflows/update.yml` never reached
  the new repository, and its owner was never told of a new Quillipi. Home's Get started now starts
  with **Turn on updates**: one button opens GitHub with the file filled in, you press **Commit
  changes**, and once Cloudflare has deployed that commit the step ticks itself. If GitHub can't
  find the page, the step shows the file's name and text to add by hand. **A copy made before
  0.4.3 doesn't hear of this release**: add
  [`update.yml`](https://github.com/quillipi/quillipi/blob/main/deploy/.github/workflows/update.yml)
  to your copy as `.github/workflows/update.yml`, then run **Actions, Update Quillipi, Run
  workflow**.
- **`/status` names the real commit.** Cloudflare's first build of a new copy gave the branch,
  `main`, where a commit ID belongs, and `/status` showed `"commit": "main"`. Only a real commit ID
  counts now; otherwise the build reads the checkout's own, or says `unknown`.
- **Connect Claude follows claude.ai's new menu**: Settings, Plugins, Browse plugins, Add, Add
  custom connector (or Settings, Connectors, where Claude still shows that).
- **The README points newcomers to the [setup guide](https://quillipi.app/start)**, which shows
  every screen, accounts included.
- A copy's build now tells Quillipi its GitHub repository (`REPOSITORY`, from the checkout, or set
  in `wrangler.jsonc`) and whether its update workflow is there (`UPDATE_WORKFLOW`).

## 0.4.2 (2026-11-20)

- **Quillipi is source-available under the PolyForm Shield License 1.0.0.** Its code was under
  MIT while the repository was private; from this version on, the license is
  [PolyForm Shield](LICENSE). Anyone may read, run and change Quillipi and contribute to it, but
  not use it to compete with Quillipi.
- **A copy carries the license.** The Deploy to Cloudflare button and every update put `LICENSE`
  in your copy's repository, and its README says so.
- **Contributing** is explained in `CONTRIBUTING.md`, with a contributor agreement (`CLA.md`) that
  a bot asks you to sign once.

## 0.4.1 (2026-11-20)

Security fixes from an audit before the code went public. No setting or notebook changes.

- **Sign-in can't send you to another site.** After signing in, Quillipi goes back to the page
  you came from, and only to a page of its own. A link with a hidden tab in that address could
  get past the check and send a signed-in browser elsewhere; now control characters and
  backslashes are refused, and the address must still be Quillipi's when a browser reads it.
- **Drawings can't carry page code.** A drawing's elements are checked when a notebook opens and
  when one is saved (plain IDs, known kinds, finite numbers, image paths inside the notebook), and
  every value is escaped when it is drawn. A drawing file arriving through Git, such as in a
  notebook added from GitHub, could put markup into the page before; in the cloud the app's
  security policy stopped it from running.
- **The laptop program's pages have the cloud's security headers**: only its own scripts, only
  its own address, never inside another site.
- **Strangers can start only so many sign-ins.** Registering an app and the consent page write to
  Workers KV, which the Free plan allows 1,000 times a day. A visitor may start 20 of these steps
  in ten minutes and everyone together 300 a day, counted in the library, so your connected apps
  can always renew their tokens. You, signed in to the app in that browser, are never limited.
  No address is stored.
- **Dependencies updated**: the MCP SDK 1.32.2 (with `hono` 4.13.19 and `@hono/node-server`
  2.1.9) and Wrangler 4.165.0, for `npm audit` advisories; none was reachable in Quillipi.
- **The workflows' actions are pinned to their commits** (`actions/checkout` and
  `actions/setup-node` v4.4.0), so a moved tag can't change what runs. A copy made from this
  release gets the pinned update workflow.

## 0.4.0 (2026-11-19)

- **InkLog is now Quillipi.** Everything you read says Quillipi: the app and its install name,
  the setup and sign-in pages, the name and text Claude sees, the guide a new notebook's
  `AGENTS.md` starts with, the laptop program's command (`quillipi`), and the docs. Notebooks keep
  their format (`inklog.json`, `.inklog/`), so none needs an upgrade, and an InkLog keeps its
  address, its sign-ins and its notebooks.
- **Quillipi's home is [quillipi/quillipi](https://github.com/quillipi/quillipi)**, where its
  releases are published, and its website is [quillipi.app](https://quillipi.app).
- **A new copy is called quillipi.** The Deploy to Cloudflare button suggests the Worker name
  `quillipi`, so a copy's address is `https://quillipi.<your subdomain>.workers.dev`, and the
  setup suggests the GitHub App name "Quillipi <organization>".
- **A copy's own files say Quillipi too**: its pin is `quillipi-release.json`, its releases are
  `quillipi-<version>.json`, and its workflow is **Update Quillipi**, set with
  `QUILLIPI_UPDATES`. Copies made from an earlier release look for the old names, so they don't
  find this one; only test copies were made from those.
- **Connect Claude** suggests the name `quillipi` for Claude Code and Quillipi for claude.ai.
  A connection you made under another name keeps working.
- `GET /api/settings` says `"from": "quillipi"` for a setting Quillipi keeps itself (it said
  `"inklog"`).
- **SECURITY.md** says how to report a security problem privately.
- The code holds no one's own values: its tests and comments use example values.

## 0.3.1 (2026-11-18)

- **The setup says what each button does.** Before each of its buttons, a short box says where
  it goes, what to press there, and how you come back, so nobody has to guess on GitHub's pages.
- **Whose setup it is, said plainly.** The setup names the GitHub account it is for, says that
  name was given when the InkLog was deployed and that only that account can finish it, and says
  where to change it.
- 0.3.0's notes said a release is the same file wherever it is built; it is the same on any
  Linux computer, which is where releases are built.

## 0.3.0 (2026-11-18)

- **InkLog is ready to share.** Anyone can have their own InkLog in their own Cloudflare account:
  the Deploy to Cloudflare button makes a small repository with their settings and the release it
  runs, and Cloudflare deploys it. Its first-time setup then takes about 3 minutes.
- **Tested releases.** Each version of InkLog is one release file: the Worker, the app and InkLog's
  Cloudflare settings, built once, the same byte for byte on any Linux computer. It runs on
  InkLog's own copy first and is published only when that copy answers with its notebooks open.
  Every copy runs that exact file, checked by its SHA-256 fingerprint.
- **Updates in one click.** Once a week a copy looks for a newer release, and opens an issue
  saying what is new. Running its Update InkLog workflow applies it in one commit, which
  Cloudflare deploys; reverting that commit undoes it. One line makes updates automatic.
- **Storage versions.** The library and every notebook record which storage version wrote them.
  An older InkLog refuses to open what a newer one saved, so going back to an older release can
  never damage notebooks; it says to update instead.
- **No one's settings in the code.** InkLog's code carries only what it needs; each InkLog keeps its
  own settings inside itself, and a copy's few others are in its own `wrangler.jsonc`.
- Every package of InkLog now has the same version, this one.
