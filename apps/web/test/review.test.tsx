/**
 * Review in the app (0.13.0, step T6a): who may answer what waits, in a notebook and on Home; when a
 * commit of yours would wait; the words for it all; and how each change shows on the review page, drawn
 * here to plain HTML, so no difference between the two versions is ever hidden from a reviewer.
 */
import { type AuditEntry, type Block, type BlockAttrs, type Level, type Maker, type NotebookAccess, type NotebookCard, type NotebookSummary, type PendingChange, type RepoInfo, type ReviewChange, type ReviewRule, type ReviewSection, type WaitingBrief, type WaitingCommit, reviewChanges } from '@inklog/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { auditText } from '../src/audit';
import { LayoutChanges, SectionChanges } from '../src/components/ReviewChanges';
import { alike, alsoBy, askerOnHome, asks, changeLook, cutsText, folded, holdsText, keepRule, linksIn, noteReadBy, onlyCuts, opensSafely, pieces, ruleHere, sentBackLine, toReview, uncommittedIn, uncommittedOn, waitingForYou, waitsLine, whoCanReview, wouldWait, youMayAnswer } from '../src/review';
import { Face } from '../src/ui/Marks';
import { tabNamed } from '../src/ui/Settings';

const KARAN = { kind: 'person' as const, name: 'Karan Bhutak', id: '583231' };
const PRIYA = { kind: 'person' as const, name: 'Priya Shah', id: '9001' };
const CLAUDE: Maker = { kind: 'agent', name: 'Claude', of: { id: PRIYA.id, name: PRIYA.name } };
const N8N: Maker = { kind: 'agent', name: 'n8n', of: { id: 'org:o1', name: 'Acme' } };
const NOW = Date.UTC(2026, 11, 25, 6);

function waiting(over: Partial<WaitingCommit> = {}): WaitingCommit {
  return { id: 'r7k2qa', version: 1, message: 'Set the Team price', by: CLAUDE, ai: true, at: NOW, reasons: [], count: 3, sections: [{ id: 'pricing', title: 'Pricing', count: 2 }, { id: 'plan', title: 'Plan', count: 1 }], ...over };
}

describe('whom a waiting commit waits for', () => {
  it('is anyone who can review, and the one it belongs to only while no rule asks for a reviewer', () => {
    const levels: Level[] = ['view', 'edit', 'review', 'full'];
    const may = (commit: WaitingCommit, rule?: 'ais' | 'everyone') => levels.filter((level) => youMayAnswer(commit, level, rule)).join(' ');
    // Someone else's AI's.
    expect(may(waiting())).toBe('review full');
    // Your own AI's: with Can edit while nobody else must review it.
    expect(may(waiting({ yours: true }))).toBe('edit review full');
    expect(may(waiting({ yours: true }), 'ais')).toBe('review full');
    // Your own words, once only AIs' commits need review, are yours to put in; with an AI's in them, not.
    const own = waiting({ by: PRIYA, yours: true, ai: undefined });
    expect(may(own, 'everyone')).toBe('review full');
    expect(may(own, 'ais')).toBe('edit review full');
    expect(may({ ...own, ai: true }, 'ais')).toBe('review full');
    // A laptop has no levels and no rule: its one person answers everything.
    expect(youMayAnswer(waiting({ yours: true }))).toBe(true);
    expect(waitingForYou({ waiting: [waiting(), waiting({ id: 'r00000', yours: true })], level: 'edit' }).map((commit) => commit.id)).toEqual(['r00000']);
    expect(waitingForYou({})).toEqual([]);
  });

  it('is told from a card on Home by GitHub number, and an organization key’s is nobody’s own', () => {
    const brief = (id: string, by: Maker, ai = by.kind === 'agent'): WaitingBrief => ({ id, message: id, at: NOW, by, ...(ai ? { ai: true } : {}), count: 1, sections: ['Plan'] });
    const card = (level: Level, over: Partial<NotebookSummary> = {}, review?: 'ais' | 'everyone') =>
      ({ id: 'roadmap', access: { level, people: 3 }, ...(review ? { review } : {}), summary: { held: 3, waiting: [brief('rclaude', CLAUDE), brief('rpriya', PRIYA), brief('rn8n', N8N)], ...over } }) as unknown as NotebookCard;
    const ids = (each: NotebookCard, me = PRIYA.id) => toReview(each, me).commits.map((commit) => commit.id);
    expect(ids(card('edit'))).toEqual(['rclaude', 'rpriya']);
    expect(ids(card('edit', {}, 'ais'))).toEqual(['rpriya']);
    expect(ids(card('edit', {}, 'everyone'))).toEqual([]);
    expect(ids(card('view'))).toEqual([]);
    expect(ids(card('review', {}, 'everyone'), KARAN.id)).toEqual(['rclaude', 'rpriya', 'rn8n']);
    // More wait than the card names: whoever can review answers those too; someone with Can edit counts only theirs.
    expect(toReview(card('review', { held: 24 }), KARAN.id).count).toBe(24);
    expect(toReview(card('edit', { held: 24 }), PRIYA.id).count).toBe(2);
    // A card its room hasn't sent since the update says only how many.
    expect(toReview(card('full', { waiting: undefined }), KARAN.id)).toEqual({ count: 3, commits: [] });
    expect(toReview(card('view', { waiting: undefined }), KARAN.id).count).toBe(0);
    expect(toReview(card('full', { held: 0, waiting: undefined }), KARAN.id).count).toBe(0);
  });
});

describe('a page opened by its address, before the library’s cards are in', () => {
  it('goes by the rule its own call said, and by the card’s once that is in', () => {
    const info = (review?: ReviewRule) => ({ name: 'roadmap', ...(review ? { review } : {}) }) as RepoInfo;
    expect(ruleHere(undefined, undefined)).toBeUndefined();
    expect(ruleHere(undefined, info('ais'))).toBe('ais');
    expect(ruleHere({ review: 'everyone' }, info('ais'))).toBe('everyone');
    // The rule went while the page was open: the card says so, whatever the page was first told.
    expect(ruleHere({}, info('ais'))).toBeUndefined();
    // News on the live connection says no rule: what the page knew stays.
    expect(keepRule(info(), info('ais'))).toEqual(info('ais'));
    expect(keepRule(info('everyone'), info('ais'))).toEqual(info('everyone'));
    const plain = info();
    expect(keepRule(plain, undefined)).toBe(plain);
  });

  it('opens the settings tab its address names once that tab is there', () => {
    const tabs = [{ tab: 'general' }, { tab: 'access' }];
    expect(tabNamed(tabs, 'review')).toBe('general');
    expect(tabNamed([...tabs, { tab: 'review' }], 'review')).toBe('review');
    expect(tabNamed(tabs, '')).toBe('general');
  });
});

describe('asking for a review', () => {
  const change = (...makers: Maker[]) => ({ makers }) as unknown as PendingChange;

  it('is what committing does where the rule covers what is ticked, and says why', () => {
    const [mine, ais] = [change(PRIYA), change(CLAUDE, PRIYA)];
    expect(wouldWait([mine, ais], 'edit')).toBe(false);
    expect(wouldWait([mine], 'edit', 'ais')).toBe(false);
    expect(wouldWait([mine, ais], 'edit', 'ais')).toBe(true);
    expect(wouldWait([mine], 'edit', 'everyone')).toBe(true);
    expect(wouldWait([], 'edit', 'everyone')).toBe(false);
    expect(wouldWait([mine, ais], 'review', 'everyone')).toBe(false);
    expect(waitsLine([mine], 'everyone')).toBe('Commits here need review, so this waits for someone who can review it.');
    expect(waitsLine([ais], 'ais')).toBe('It takes in an AI’s work, which needs review here, so it waits for someone who can review it.');
    expect(waitsLine([mine, ais], 'ais')).toBe('It takes in an AI’s work, which needs review here, so it waits for someone who can review it. Untick that to commit your own words at once.');
  });
});

describe('what is uncommitted while a commit waits (0.13.1)', () => {
  const change = (over: Partial<PendingChange> = {}) => ({ section: 'plan', key: 'a', held: false, included: true, ...over }) as PendingChange;

  it('is one number, in the notebook and on its card: what waits is told of as that commit', () => {
    const pending = [change(), change({ key: 'b' }), change({ key: 'c', held: true }), change({ key: 'd', held: true, newer: true })];
    expect(uncommittedIn({ pending }).map(({ key }) => key)).toEqual(['a', 'b']);
    const card = (summary?: Partial<NotebookSummary>) => ({ summary: summary as NotebookSummary | undefined });
    expect(uncommittedOn(card({ uncommitted: 4, waiting: [{ count: 2 }] as WaitingBrief[] }))).toBe(2);
    expect(uncommittedOn(card({ uncommitted: 4 }))).toBe(4);
    expect(uncommittedOn(card())).toBe(0);
  });

  it('says why changes that were sent back aren’t ticked, until they are', () => {
    const back = change({ sentBack: true, included: false });
    expect(sentBackLine([back])).toBe('Sent back, so it starts unticked');
    expect(sentBackLine([back, back])).toBe('Sent back, so they start unticked');
    expect(sentBackLine([back, change()])).toBe('1 of these was sent back, so it starts unticked');
    expect(sentBackLine([back, back, change()])).toBe('2 of these were sent back, so they start unticked');
    expect(sentBackLine([change({ sentBack: true }), change()])).toBeUndefined();
    expect(sentBackLine([])).toBeUndefined();
  });
});

describe('a face', () => {
  it('is someone’s GitHub picture by their login or their number, and an AI’s mark whatever its number', () => {
    const drawn = (face: Parameters<typeof Face>[0]) => renderToStaticMarkup(<Face {...face} />);
    expect(drawn({ name: 'Priya Shah', login: 'priya' })).toContain('https://avatars.githubusercontent.com/priya?s=96');
    expect(drawn({ name: 'Priya Shah', id: PRIYA.id })).toContain('https://avatars.githubusercontent.com/u/9001?s=96');
    expect(drawn({ name: 'Priya Shah' })).toMatch(/>P<\/span>$/);
    expect(drawn({ name: 'Claude', agent: true, id: PRIYA.id })).not.toContain('avatars');
  });
});

describe('the words for a waiting commit', () => {
  it('say who asks, for what, with whom, and what it cuts', () => {
    expect(asks(PRIYA, PRIYA.id)).toEqual({ who: 'You', asks: 'asked' });
    expect(asks(PRIYA, KARAN.id)).toEqual({ who: 'Priya Shah', asks: 'asks' });
    expect(asks({ ...CLAUDE, name: 'Claude (Priya Shah)' }, KARAN.id)).toEqual({ who: 'Claude (Priya Shah)', asks: 'asks' });
    expect(askerOnHome(CLAUDE, KARAN.id)).toBe('Claude (Priya Shah)');
    expect(askerOnHome(CLAUDE, PRIYA.id)).toBe('Claude');
    expect(askerOnHome(PRIYA, PRIYA.id)).toBe('You');
    expect(holdsText(waiting())).toBe('3 changes in Pricing and Plan');
    expect(holdsText(waiting(), 'count')).toBe('3 changes in 2 sections');
    expect(holdsText(waiting({ count: 1, sections: [{ id: 'plan', title: 'Plan', count: 1 }] }), 'count')).toBe('1 change in Plan');
    expect(holdsText(waiting({ count: 1, sections: [], layout: true }))).toBe('1 change to the folders and order');
    expect(holdsText(waiting({ count: 1, sections: [] }))).toBe('1 change to the AI instructions');
    expect(alsoBy(waiting({ with: [{ kind: 'agent', name: 'ChatGPT' }, PRIYA] }), PRIYA.id)).toBe(', with changes by ChatGPT and you');
    expect(alsoBy(waiting(), PRIYA.id)).toBe('');
    const cut = ['cuts ^p4 from 60 to 20 words', 'deletes ^p5 (84 words)', 'deletes ^p6 (1 word)'];
    expect(cutsText(['waits since AI commits need review here', ...cut])).toBe('It cuts a paragraph from 60 to 20 words, deletes a paragraph of 84 words and deletes a paragraph of 1 word.');
    expect(cutsText(['waits since AI commits need review here'])).toBe('');
    expect(onlyCuts(cut)).toBe(true);
    expect(onlyCuts(['is set to Commits wait for you', ...cut])).toBe(false);
    expect(onlyCuts([])).toBe(false);
  });

  it('say who can answer it, and who reads a note sent back with it', () => {
    const access = (...people: [string, Level, string?][]) => ({ people: people.map(([name, level, id]) => ({ id: id ?? name, name, level })) }) as unknown as NotebookAccess;
    expect(whoCanReview(access(['Karan', 'full'], ['Priya', 'edit', 'me']), 'me')).toBe('Karan');
    expect(whoCanReview(access(['Karan', 'full'], ['Ravi', 'review']), 'me')).toBe('Karan or Ravi');
    expect(whoCanReview(access(['Karan', 'full'], ['Ravi', 'review'], ['Sana', 'full']), 'me')).toBe('Karan, Ravi or Sana');
    expect(whoCanReview(access(['Karan', 'full'], ['Ravi', 'review'], ['Sana', 'full'], ['Lee', 'review']), 'me')).toBe('Karan, Ravi or 2 others');
    expect(whoCanReview(undefined, 'me')).toBeUndefined();
    expect(noteReadBy(PRIYA, KARAN.id)).toBe('Priya sees this in History.');
    expect(noteReadBy({ ...CLAUDE, name: 'Claude (Priya Shah)' }, KARAN.id)).toBe('Claude reads this on its next call, and Priya sees it in History.');
    expect(noteReadBy(CLAUDE, PRIYA.id)).toBe('Claude reads this on its next call.');
    expect(noteReadBy({ ...N8N, name: 'n8n (Acme)' }, KARAN.id)).toBe('n8n reads this on its next call.');
  });

  it('are in the audit log', () => {
    const entry = (over: Partial<AuditEntry>) => ({ id: 1, at: NOW, who: { kind: 'person', id: KARAN.id, name: KARAN.name }, name: 'Roadmap', ...over }) as AuditEntry;
    expect(auditText(entry({ what: 'notebook review rule', was: 'none', now: 'ais' }))).toBe('Karan Bhutak changed whose commits need review in Roadmap to AIs’, was nobody’s.');
    expect(auditText(entry({ what: 'notebook review rule', was: 'ais', now: 'everyone' }), KARAN.id)).toBe('You changed whose commits need review in Roadmap to everyone’s, was AIs’.');
    expect(auditText(entry({ what: 'commit approved', commit: { message: 'Set the Team price', by: 'Claude (Priya Shah)', number: 13 } }))).toBe('Karan Bhutak approved “Set the Team price” by Claude (Priya Shah) in Roadmap as #13.');
    expect(auditText(entry({ what: 'commit sent back', commit: { message: 'Set the Team price', by: 'Priya Shah', note: 'Use rupees' } }))).toBe('Karan Bhutak sent back “Set the Team price” by Priya Shah in Roadmap: “Use rupees”.');
    // A note that ends its own sentence gets no second full stop (0.13.1).
    for (const note of ['Use rupees.', 'In dollars?', 'Use rupees, not dollars, and say why the …']) {
      expect(auditText(entry({ what: 'commit sent back', commit: { message: 'Set the Team price', by: 'Priya Shah', note } }))).toBe(`Karan Bhutak sent back “Set the Team price” by Priya Shah in Roadmap: “${note}”`);
    }
  });
});

describe('how a change shows to its reviewer', () => {
  const block = (type: Block['type'], text = '', attrs?: BlockAttrs): Block => ({ id: 'b1', type, text, ...(attrs ? { attrs } : {}) });
  const look = (before: Block, after: Block) => {
    const { look: shown, notes } = changeLook(before, after);
    return [shown.as, ...notes];
  };

  it('is word by word while most of it stays, and as it was over as it would be once most is new', () => {
    expect(look(block('p', 'Open in Mumbai first.'), block('p', 'Open in Pune first.'))).toEqual(['words']);
    expect(look(block('p', 'Price: 999 a month.'), block('p', 'Price: 2,400 a month for a team of 10.'))).toEqual(['both']);
    expect(look(block('p', ''), block('p', 'New words'))).toEqual(['both']);
  });

  it('says every other difference in a note, never hiding one', () => {
    expect(look(block('p', 'Who we hire'), block('h2', 'Who we hire'))).toEqual(['after', 'Normal text → Heading']);
    expect(look(block('task', 'Call Asha', { done: false }), block('task', 'Call Asha', { done: true }))).toEqual(['after', 'Ticked']);
    expect(look(block('task', 'Call Asha', { done: true }), block('task', 'Call Asha', { done: false }))).toEqual(['after', 'Unticked']);
    expect(look(block('p', 'Call Asha'), block('task', 'Call Asha', { done: true }))).toEqual(['after', 'Normal text → Checklist item', 'Ticked']);
    expect(look(block('callout', 'Mind this'), block('callout', 'Mind this', { kind: 'WARNING' }))).toEqual(['after', 'Note → Warning']);
    expect(look(block('image', 'Team', { src: 'assets/a.png', width: 100 }), block('image', 'Team', { src: 'assets/a.png', width: 50 }))).toEqual(['after', 'Placed or sized differently on the page']);
    expect(look(block('image', 'Team', { src: 'assets/a.png' }), block('image', 'Team', { src: 'assets/b.png' }))).toEqual(['both', 'Another picture']);
    expect(look(block('image', 'Team', { src: 'assets/a.png' }), block('image', 'The team', { src: 'assets/a.png' }))).toEqual(['after', 'Its caption was “Team”']);
    const box = (label: string) => ({ id: 'e1', kind: 'box' as const, x: 0, y: 0, w: 10, h: 5, label });
    expect(look(block('canvas', '', { elements: [box('Home')] }), block('canvas', '', { elements: [box('Start')] }))).toEqual(['after', 'Renamed "Home" to "Start"']);
    expect(look(block('p', 'A line'), block('hr'))).toEqual(['both', 'Normal text → Divider']);
    expect(look(block('code', 'a = 1', { language: 'py' }), block('code', 'a = 2', { language: 'js' }))).toEqual(['lines', 'py → js']);
  });

  it('compares a table cell by cell while its shape stays', () => {
    const rows = (price: string) => [['Plan', 'Price'], ['Team', price]];
    const { look: shown } = changeLook(block('table', '', { rows: rows('999') }), block('table', '', { rows: rows('2,400') }));
    expect(shown.as === 'cells' && shown.rows[1]![1]).toEqual([{ kind: 'removed', text: '999', marks: [] }, { kind: 'added', text: '2,400', marks: [] }]);
    expect(look(block('table', '', { rows: rows('999') }), block('table', '', { rows: [...rows('999'), ['Solo', '0']] }))).toEqual(['both']);
  });

  it('folds away the long runs of code that stay the same', () => {
    const lines = [...Array.from({ length: 9 }, () => ({ kind: 'same' as const, text: 'x' })), { kind: 'added' as const, text: 'y' }, { kind: 'same' as const, text: 'z' }];
    expect(folded(lines).map((line) => ('fold' in line ? `fold ${line.fold}` : line.text))).toEqual(['fold 6', 'x', 'x', 'x', 'y', 'z']);
    // One line alone isn't worth folding.
    expect(folded(lines.slice(5)).every((line) => !('fold' in line))).toBe(true);
    expect(folded([{ kind: 'same', text: 'a' }])).toEqual([{ kind: 'same', text: 'a' }]);
  });

  it('knows how alike two texts are', () => {
    expect(alike([])).toBe(1);
    expect(alike([{ kind: 'same', text: 'abcd', marks: [] }, { kind: 'added', text: 'efgh', marks: [] }])).toBe(0.5);
  });

  it('reads new blocks that follow each other as one piece, and names the heading above where it isn’t just read', () => {
    const p = (id: string, text: string, type: Block['type'] = 'p'): Block => ({ id, type, text });
    const before = [p('t', 'Plan', 'h1'), p('a', 'One'), p('m', 'Money', 'h2'), p('b', 'Two'), p('c', 'Three')];
    const after = [p('t', 'Plan', 'h1'), p('a', 'One'), p('n', 'New part', 'h2'), p('n1', 'Its words'), p('n2', 'More'), p('m', 'Money', 'h2'), p('b', 'Two!'), p('c', 'Three'), p('d', 'Four')];
    expect(pieces(reviewChanges(before, after)).map(({ kind, changes, under, apart }) => [kind, changes.map((change) => change.id).join(' '), under ?? '', apart ?? false])).toEqual([
      ['added', 'n n1 n2', '', false],
      ['edited', 'b', 'Money', true],
      ['added', 'd', '', true],
    ]);
    // A change someone wrote in again since stands apart, with its mark.
    const twice: ReviewChange[] = [{ kind: 'added', id: 'x', after: p('x', '1') }, { kind: 'added', id: 'y', after: p('y', '2'), newer: true }];
    expect(pieces(twice)).toHaveLength(2);
  });

  it('shows where links go, and opens only those a link may', () => {
    expect(linksIn([block('p', 'See [the terms](https://acme.in/terms) and [them again](https://acme.in/terms)'), block('table', '', { rows: [['[a](mailto:a@b.in)']] }), block('code', '[x](https://no.example)')])).toEqual(['https://acme.in/terms', 'mailto:a@b.in']);
    // A bare address says itself where it goes.
    expect(linksIn([block('p', '[https://acme.in](https://acme.in)')])).toEqual([]);
    expect(['https://a.in', 'HTTP://a.in', 'mailto:a@b.in', 'tel:+911234'].every(opensSafely)).toBe(true);
    expect(['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', '//a.in', 'a.md'].some(opensSafely)).toBe(false);
  });
});

describe('the review page’s changes, drawn', () => {
  const p = (id: string, text: string, type: Block['type'] = 'p', attrs?: BlockAttrs): Block => ({ id, type, text, ...(attrs ? { attrs } : {}) });
  const section = (before: Block[], after: Block[], over: Partial<ReviewSection> = {}): ReviewSection => ({ id: 'pricing', title: 'Pricing', folder: '', open: true, changes: reviewChanges(before, after), ...over });
  const draw = (each: ReviewSection) => renderToStaticMarkup(<SectionChanges section={each} folder="Research" notebook="acme/roadmap" />);

  it('marks changed words in place, in the block’s own kind, and leads to the section', () => {
    const html = draw(section([p('a', 'Open in Mumbai first.', 'ol')], [p('a', 'Open in Pune first.', 'ol')]));
    expect(html).toContain('href="/o/acme/n/roadmap/s/pricing"');
    expect(html).toContain('Research › ');
    expect(html).toContain('<div class="item" data-type="ordered">Open in <del><span class="sr-only"> removed: </span>Mumbai</del><ins><span class="sr-only"> added: </span>Pune</ins> first.</div>');
    expect(html).toContain('counter-reset:ordered 0');
  });

  it('shows a link’s new address beside it, though its words stay', () => {
    const html = draw(section([p('a', 'Read [the terms](https://acme.in/terms) before you sign.')], [p('a', 'Read [the terms](https://elsewhere.example/x) before you sign.')]));
    expect(html).toContain('(https://acme.in/terms)');
    expect(html).toContain('(https://elsewhere.example/x)');
    // An address nothing may open is shown, not linked.
    const bad = draw(section([], [p('a', '[Pay here](javascript:alert(1))')]));
    expect(bad).toContain('Links to javascript:alert(1');
    expect(bad).not.toContain('href="javascript');
  });

  it('draws new and gone text as the page does, and escapes whatever is in it', () => {
    const html = draw(
      section(
        [p('gone', 'Old <b>words</b>', 'quote')],
        [p('h', 'New <script>alert(1)</script>', 'h2'), p('t', '', 'table', { rows: [['A', 'B'], ['1', '**2**']] }), p('i', 'The team', 'image', { src: 'assets/a.png', width: 60 }), p('c', 'x < y', 'code'), p('k', 'Done', 'task', { done: true }), p('d', 'Flow', 'canvas', { elements: [{ id: 'e1', kind: 'box', x: 10, y: 10, w: 30, h: 10, label: '<i>Home</i>' }] }), p('empty', '')],
        { what: 'made' },
      ),
    );
    expect(html).toContain('New section');
    expect(html).toContain('<h2 role="presentation">New &lt;script&gt;alert(1)&lt;/script&gt;</h2>');
    expect(html).toContain('<td><p><strong>2</strong></p></td>');
    expect(html).toContain('<code>x &lt; y</code>');
    expect(html).toContain('<blockquote>Old &lt;b&gt;words&lt;/b&gt;</blockquote>');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('<figcaption>The team</figcaption>');
    expect(html).toContain('&lt;i&gt;Home&lt;/i&gt;');
    expect(html).not.toContain('<i>Home');
    expect(html).toContain('An empty line');
  });

  it('says what changed again since it was asked, and when nothing here changes any more', () => {
    const asked = section([p('a', 'One two three four')], [p('a', 'One two three five')]);
    expect(draw({ ...asked, changes: asked.changes.map((change) => ({ ...change, newer: true })) })).toContain('Changed again since');
    expect(draw(section([], []))).toContain('Nothing here changes any more');
    expect(draw(section([p('a', 'One')], [], { what: 'deleted', open: false }))).toMatch(/Deletes the section(?!.*Open the section)/);
    expect(renderToStaticMarkup(<LayoutChanges lines={['New folder “Later”']} />)).toContain('<li>New folder “Later”</li>');
  });
});
