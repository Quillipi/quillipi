/**
 * What people who use a screen reader, work without a pointer or see little contrast rely on (0.14.0,
 * step T7), as far as it can be told without a browser: that words stand out from what they lie on, that
 * the tree says what its rows are, what each page is called, which key leads where, and where the
 * keyboard goes when something closes. The screens themselves were gone through in a browser, with
 * axe-core and by hand.
 */
import { readFileSync } from 'node:fs';
import { NOTEBOOK_COLOURS, tileGround } from '@inklog/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { namedAs } from '../src/editor/schema';
import { chooseByKeys, nextChoice, tabStop } from '../src/lib/choose';
import { goBack, opener } from '../src/lib/way-back';
import { type Known, pageName } from '../src/page-name';
import type { Route } from '../src/router';
import { TreeBranch, TreeFolder, TreeItem, TreeSection, TreeView } from '../src/tree/AnimatedTree';
import { Colours } from '../src/ui/Colours';

type Colour = readonly number[];

const parts = (hex: string): Colour => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** How well two colours stand out from each other, as WCAG measures it: from 1, not at all, to 21, black on white. */
function contrast(one: Colour, other: Colour): number {
  const light = (colour: Colour) => {
    const [red, green, blue] = colour.map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [low, high] = [light(one), light(other)].sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe('the colours', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

  /** The colours that a rule of index.css names, on top of `before`; a name for another colour is that colour. */
  function colours(rule: string, before: Record<string, string> = {}): Record<string, string> {
    const named = { ...before };
    const body = css.slice(css.indexOf(`\n${rule} {`)).split('\n}')[0]!;
    for (const [, name, value] of body.matchAll(/--([\w-]+): (#[0-9a-f]{6}|var\(--[\w-]+\));/g)) named[name!] = value!.startsWith('#') ? value! : named[value!.slice(6, -1)]!;
    return named;
  }
  const page = colours(':root');
  const panel = colours('.dark', page);

  /** Each of `words` on each of `grounds` that stands out less than `least`. */
  const tooFaint = (named: Record<string, string>, words: string[], grounds: string[], least: number) =>
    words.flatMap((word) => grounds.map((ground) => ({ word, ground, is: contrast(parts(named[word]!), parts(named[ground]!)) })).filter(({ is }) => !(is >= least)));

  it('let every word be read, on the page and on the dark panel: 4.5 to 1', () => {
    expect(tooFaint(page, ['foreground', 'muted-foreground', 'faint', 'edited', 'moved', 'removed', 'agent'], ['paper', 'surface', 'hover'], 4.5)).toEqual([]);
    expect(tooFaint(page, ['accent', 'accent-strong', 'added'], ['paper', 'surface', 'accent-soft'], 4.5)).toEqual([]);
    expect(tooFaint(page, ['muted-foreground'], ['surface-2'], 4.5)).toEqual([]);
    expect(tooFaint(page, ['agent'], ['agent-soft'], 4.5)).toEqual([]);
    expect(tooFaint(page, ['on-accent'], ['accent', 'accent-strong', 'removed'], 4.5)).toEqual([]);
    expect(tooFaint(panel, ['foreground', 'muted-foreground', 'faint'], ['frame', 'card', 'popover'], 4.5)).toEqual([]);
  });

  it('show the edge of a box to type in, and a switch that is off: 3 to 1', () => {
    expect(tooFaint(page, ['field'], ['paper', 'surface'], 3)).toEqual([]);
  });

  it('put an organization’s white initials on a ground they can be read on, whatever its colour', () => {
    for (const colour of [...NOTEBOOK_COLOURS, '#ffffff', '#ffe98a', '#000000', 'red', 'url(x)']) {
      const shades = [...tileGround(colour).matchAll(/rgb\((\d+) (\d+) (\d+)\)/g)].map((shade) => shade.slice(1).map(Number));
      expect(shades).toHaveLength(2);
      expect(shades.filter((shade) => contrast([255, 255, 255], shade) < 4.5), colour).toEqual([]);
    }
    // One that is dark enough stays as it was chosen.
    expect(tileGround('#3a2a7a')).toContain('rgb(58 42 122)');
  });

  it('are chosen by name, for whoever can’t see them', () => {
    const html = renderToStaticMarkup(<Colours value={NOTEBOOK_COLOURS[1]} onChange={() => undefined} />);
    const names = [...html.matchAll(/<input[^>]* aria-label="([^"]*)"/g)].map(([, name]) => name!);
    expect(names).toHaveLength(NOTEBOOK_COLOURS.length);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((name) => !/^[A-Z][a-z]+$/.test(name))).toEqual([]);
  });
});

describe('the tree', () => {
  const html = renderToStaticMarkup(
    <TreeView selectedId="s:pricing">
      <TreeSection title="Sections" actions={<button type="button">New section</button>}>
        <TreeFolder id="f:research" label="Research" expanded actions={<button type="button">More for the folder Research</button>}>
          <TreeBranch id="s:pricing" label="Pricing" expanded onPress={() => undefined} actions={<button type="button">More for Pricing</button>}>
            <TreeItem id="h:plans" label="Plans" />
          </TreeBranch>
        </TreeFolder>
      </TreeSection>
    </TreeView>,
  );

  /** Every element with a role, and every button, with the roles it is inside of, outermost first. */
  function outline(): { role: string; inside: string[]; tag: string }[] {
    const found: { role: string; inside: string[]; tag: string }[] = [];
    const open: (string | undefined)[] = [];
    for (const [tag, close, name] of html.matchAll(/<(\/?)(\w+)[^>]*?>/g)) {
      if (close) {
        open.pop();
        continue;
      }
      const role = tag.match(/ role="(\w+)"/)?.[1] ?? (name === 'button' ? 'button' : undefined);
      if (role) found.push({ role, inside: open.filter((each) => each !== undefined), tag });
      if (!tag.endsWith('/>')) open.push(role);
    }
    return found;
  }

  it('holds nothing but its rows and their groups; a heading’s buttons are beside it, and a row’s menu is in the row', () => {
    const inTree = outline().filter(({ inside }) => inside.includes('tree'));
    expect(inTree.map(({ role, inside }) => `${role} in ${inside.at(-1)}`)).toEqual([
      'treeitem in tree',
      'button in treeitem',
      'group in tree',
      'treeitem in group',
      'button in treeitem',
      'group in group',
      'treeitem in group',
    ]);
    const trees = outline().filter(({ role }) => role === 'tree');
    expect(trees).toHaveLength(1);
    expect(trees[0]!.tag).toContain('aria-label="Sections"');
  });

  it('says of each row its name, without its menu’s, how deep it is, and whether it is open and chosen', () => {
    const rows = outline().filter(({ role }) => role === 'treeitem').map(({ tag }) => ({
      name: html.split(`id="${tag.match(/aria-labelledby="([^"]+)"/)![1]}"`)[1]!.split('data-row-actions')[0]!.match(/>([^<>]+)</)![1],
      level: Number(tag.match(/aria-level="(\d)"/)![1]),
      open: tag.match(/aria-expanded="(\w+)"/)?.[1],
      chosen: tag.match(/aria-selected="(\w+)"/)?.[1],
    }));
    expect(rows).toEqual([
      { name: 'Research', level: 1, open: 'true', chosen: undefined },
      { name: 'Pricing', level: 2, open: 'true', chosen: 'true' },
      { name: 'Plans', level: 3, open: undefined, chosen: 'false' },
    ]);
  });
});

describe('a page’s name', () => {
  const known: Known = {
    info: { name: 'Roadmap', sections: [{ id: 'q1-plan', title: 'Q1 plan' }], tree: [{ folder: 'research', name: 'Research & Interviews', items: [] }] } as unknown as Known['info'],
    orgs: [{ slug: 'acme', name: 'Acme' }],
  };

  it('is what the page shows, and what it is part of', () => {
    const names: [Route, string][] = [
      [{ page: 'home' }, 'Home'],
      [{ page: 'home', org: 'acme' }, 'Home, Acme'],
      [{ page: 'agents' }, 'Agents'],
      [{ page: 'inbox' }, 'Inbox'],
      [{ page: 'deleted', org: 'acme' }, 'Recently deleted, Acme'],
      [{ page: 'settings', org: 'acme' }, 'Settings, Acme'],
      [{ page: 'unknown' }, 'Nothing is here'],
      [{ page: 'notebook', id: 'acme/roadmap', folder: '' }, 'Roadmap'],
      [{ page: 'notebook', id: 'acme/roadmap', folder: 'research' }, 'Research & Interviews, Roadmap'],
      [{ page: 'section', id: 'acme/roadmap', section: 'q1-plan' }, 'Q1 plan, Roadmap'],
      [{ page: 'review', id: 'acme/roadmap', review: 'r7k2qa' }, 'Review, Roadmap'],
      [{ page: 'notebook-settings', id: 'acme/roadmap' }, 'Settings, Roadmap'],
    ];
    for (const [route, expected] of names) {
      const { name, within } = pageName(route, known);
      expect([name, within].filter(Boolean).join(', ')).toBe(expected);
    }
  });

  it('comes from the address while the notebook hasn’t loaded, or an organization isn’t known', () => {
    expect(pageName({ page: 'section', id: 'acme/roadmap', section: 'q1-plan' }, { orgs: [] })).toEqual({ name: 'q1-plan', within: 'acme/roadmap' });
    expect(pageName({ page: 'home', org: 'beta' }, known)).toEqual({ name: 'Home', within: 'beta' });
  });
});

describe('an editor', () => {
  it('is a box to write in, or a document where nothing can be written, by its section’s title as it is now', () => {
    let writes = true;
    const { attributes } = namedAs(() => 'Q1 plan', () => writes);
    expect(attributes()).toEqual({ 'aria-label': 'Q1 plan', role: 'textbox', 'aria-multiline': 'true' });
    writes = false;
    expect(attributes()).toEqual({ 'aria-label': 'Q1 plan', role: 'document' });
  });
});

/** As much of a page's elements as the keyboard's way needs: which has it, what it is inside of, and whether it is still there. */
class Element {
  isConnected = true;
  clicked = 0;
  id = '';
  firstElementChild: Element | null = null;
  constructor(readonly inside: Record<string, Element> = {}) {}
  closest(selector: string): Element | null {
    return Object.entries(this.inside).find(([each]) => selector.includes(each))?.[1] ?? null;
  }
  focus(options?: { preventScroll?: boolean }): void {
    active = this;
    scrolls = !options?.preventScroll;
  }
  click(): void {
    this.clicked += 1;
  }
}
let active: Element | null = null;
let scrolls = false;

describe('the keyboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    active = null;
  });

  function onPage(found: Record<string, Element> = {}): { body: Element; page: Element } {
    const [body, page] = [new Element(), new Element()];
    vi.stubGlobal('HTMLElement', Element);
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    vi.stubGlobal('document', {
      body,
      get activeElement() {
        return active;
      },
      querySelector: (selector: string) => found[selector] ?? null,
      getElementById: (id: string) => (id === 'page' ? page : null),
    });
    return { body, page };
  }

  it('goes along a row of choices by its arrows, round at both ends, and one of them is its Tab stop', () => {
    expect(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End', 'Tab', 'a'].map((key) => nextChoice(key, 0, 3))).toEqual([1, 1, 2, 2, 0, 2, undefined, undefined]);
    expect(nextChoice('ArrowRight', 2, 3)).toBe(0);
    // None has the keyboard.
    expect(nextChoice('ArrowRight', -1, 3)).toBeUndefined();
    expect([tabStop(true), tabStop(false)]).toEqual([0, -1]);
  });

  it('chooses as it goes along, and leaves every other key alone', () => {
    onPage();
    const tabs = [new Element(), new Element(), new Element()];
    const press = (key: string) => {
      let kept = true;
      chooseByKeys({ key, currentTarget: { querySelectorAll: () => tabs } as unknown as HTMLElement, preventDefault: () => (kept = false) });
      return kept;
    };
    active = tabs[2]!;
    expect(press('ArrowRight')).toBe(false);
    expect(active).toBe(tabs[0]);
    expect(tabs.map((tab) => tab.clicked)).toEqual([1, 0, 0]);
    expect(press('Tab')).toBe(true);
    expect(active).toBe(tabs[0]);
  });

  it('goes back to what opened a dialog; to the page once that is gone; nowhere when another dialog has it', () => {
    const { body, page } = onPage();
    const button = new Element();
    active = button;
    const from = opener() as unknown as HTMLElement;
    expect(from).toBe(button);

    active = body;
    goBack(from);
    expect(active).toBe(button);
    // The view stays where it is.
    expect(scrolls).toBe(false);

    button.isConnected = false;
    goBack(from);
    expect(active).toBe(page);
    // Nothing had the keyboard when it opened.
    active = body;
    expect(opener()).toBeUndefined();

    const next = new Element({ '[role=dialog]': new Element() });
    active = next;
    goBack(from);
    expect(active).toBe(next);
  });

  it('goes back to the button of a menu, whose items are gone by then', () => {
    const [button, menu, around] = [new Element(), new Element(), new Element()];
    menu.id = 'radix-7';
    around.firstElementChild = menu;
    onPage({ '[aria-controls="radix-7"]': button });
    active = new Element({ '[data-radix-popper-content-wrapper]': around });
    expect(opener()).toBe(button);
  });
});
