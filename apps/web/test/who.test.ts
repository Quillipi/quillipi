/** Who is signed in to a browser, told to its other tabs, and signing out (0.14.0). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../src/sign-out';
import { watchWho } from '../src/who';

/** A browser's tabs: what one writes to local storage the others hear, as browsers do, and each counts its reloads. */
function browser() {
  const kept = new Map<string, string>();
  const tabs: { heard: ((event: { key: string; newValue: string | null }) => void)[]; reloads: number }[] = [];
  /** Runs `body` as one tab. */
  const as = <T>(tab: (typeof tabs)[number], body: () => T): T => {
    const tell = (key: string, newValue: string | null) => {
      for (const other of tabs) if (other !== tab) for (const hear of other.heard) as(other, () => hear({ key, newValue }));
    };
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => {
        if (kept.get(key) === value) return;
        kept.set(key, value);
        tell(key, value);
      },
      removeItem: (key: string) => kept.delete(key) && tell(key, null),
    });
    vi.stubGlobal('location', { reload: () => void (tab.reloads += 1), assign: vi.fn() });
    vi.stubGlobal('addEventListener', (_type: string, hear: (typeof tab)['heard'][number]) => void tab.heard.push(hear));
    vi.stubGlobal('removeEventListener', (_type: string, hear: (typeof tab)['heard'][number]) => void tab.heard.splice(tab.heard.indexOf(hear), 1));
    return body();
  };
  const open = () => {
    const tab = { heard: [], reloads: 0 };
    tabs.push(tab);
    return tab;
  };
  return { open, as };
}

afterEach(() => vi.unstubAllGlobals());

describe('a browser’s tabs', () => {
  it('all load again when someone else signs in, and none when the same person opens another', () => {
    const { open, as } = browser();
    const [first, second, third] = [open(), open(), open()];
    as(first, () => watchWho('583231'));
    as(second, () => watchWho('583231'));
    expect([first.reloads, second.reloads]).toEqual([0, 0]);
    as(third, () => watchWho('9001'));
    expect([first.reloads, second.reloads, third.reloads]).toEqual([1, 1, 0]);
  });

  it('load again when one signs out, once Quillipi has signed the browser out', async () => {
    const { open, as } = browser();
    const [first, second] = [open(), open()];
    as(second, () => watchWho('583231'));
    const order: string[] = [];
    await as(first, async () => {
      watchWho('583231');
      vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
        order.push(`${init.method} ${path} ${String(init.body)}, ${second.reloads} loaded again`);
        return { type: 'opaqueredirect' };
      });
      await signOut(true);
      expect(location.assign).toHaveBeenCalledWith('/signin');
    });
    expect(order).toEqual(['POST /signout everywhere=1, 0 loaded again']);
    expect([first.reloads, second.reloads]).toEqual([0, 1]);
  });

  it('stays as it is when Quillipi couldn’t sign it out, and shows why', async () => {
    const { open, as } = browser();
    const [first, second] = [open(), open()];
    as(second, () => watchWho('583231'));
    const submit = vi.fn();
    for (const answer of [async () => ({ type: 'basic', status: 500 }), async () => Promise.reject(new TypeError('Failed to fetch'))]) {
      await as(first, async () => {
        vi.stubGlobal('document', { createElement: () => ({ append: () => {}, submit }), body: { append: () => {} } });
        vi.stubGlobal('fetch', answer);
        await signOut();
        expect(location.assign).not.toHaveBeenCalled();
      });
    }
    expect(submit).toHaveBeenCalledTimes(2);
    expect(second.reloads).toBe(0);
  });
});
