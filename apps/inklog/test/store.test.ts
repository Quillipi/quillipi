import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MemoryStore, type NotebookStore, gitTimezone, treeId } from '@inklog/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RepoFiles } from '../src/repo.js';
import { KARAN, testNotebookStore } from '../../../packages/engine/test/store-contract.js';
import { tempFolder } from './helpers.js';

async function gitFolder(): Promise<RepoFiles> {
  const repo = new RepoFiles(tempFolder());
  await repo.init(KARAN);
  return repo;
}

testNotebookStore('a folder with Git', gitFolder);

describe('writing a file', () => {
  it('takes many writes to one file at once, one after another, and keeps the last one asked for', async () => {
    const repo = new RepoFiles(tempFolder());
    const writes = Array.from({ length: 20 }, (_, n) => repo.write('.inklog/state.json', `{"n":${n}}`));
    const settled = await Promise.allSettled(writes);
    expect(settled.filter((one) => one.status === 'rejected')).toEqual([]);
    expect(await repo.read('.inklog/state.json')).toBe('{"n":19}');
  });

  it('takes writes to one file from two stores on one folder at once, as from two engines', async () => {
    const dir = tempFolder();
    const stores = [new RepoFiles(dir), new RepoFiles(dir)];
    const writes = Array.from({ length: 20 }, (_, n) => stores[n % 2]!.write('.inklog/state.json', `{"n":${n}}`));
    const settled = await Promise.allSettled(writes);
    expect(settled.filter((one) => one.status === 'rejected')).toEqual([]);
    // Each store keeps its own order, so the file holds the last write of one of them, whole.
    expect(['{"n":18}', '{"n":19}']).toContain(await stores[0]!.read('.inklog/state.json'));
    expect(fs.readdirSync(path.join(dir, '.inklog'))).toEqual(['state.json']);
  });

  it('writes a file again after a write to it failed, leaving no temporary file', async () => {
    const dir = tempFolder();
    const repo = new RepoFiles(dir);
    // A folder where the file should be makes the write fail.
    await repo.write('spot/inside.txt', 'x');
    await expect(repo.write('spot', 'y')).rejects.toThrow();
    expect(fs.readdirSync(dir)).toEqual(['spot']);
    fs.rmSync(path.join(dir, 'spot'), { recursive: true });
    await repo.write('spot', 'z');
    expect(await repo.read('spot')).toBe('z');
    expect(fs.readdirSync(dir)).toEqual(['spot']);
  });
});

/** The same three commits, with names that test how Git sorts a folder's entries. */
async function makeHistory(store: NotebookStore): Promise<string[]> {
  const oids: string[] = [];
  oids.push(
    await store.commit(
      new Map<string, string | Uint8Array>([
        ['inklog.json', '{"name":"test"}\n'],
        ['sections/a.md', '# A\n'],
        ['sections/a/inside.md', '# Inside\n'],
        ['sections/a-b.md', '# A-B\n'],
        ['sections/ab.md', '# AB\n'],
        ['sections/é.md', '# É\n'],
        ['assets/x.png', new Uint8Array([137, 80, 78, 71, 0, 255])],
      ]),
      'Start test',
      KARAN,
    ),
  );
  vi.setSystemTime(Date.now() + 61_000);
  oids.push(await store.commit(new Map([['sections/a.md', '# A, changed\n']]), 'Change A\r\n\n', KARAN));
  vi.setSystemTime(Date.now() + 61_000);
  oids.push(await store.commit(new Map([['sections/a/inside.md', null]]), 'Remove the folder', KARAN));
  return oids;
}

describe('IDs in every store are Git\'s', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = zone;
  });

  for (const tz of ['UTC', 'Asia/Kolkata', 'America/Los_Angeles']) {
    it(`gives the same commit IDs as Git for the same commits (time zone ${tz})`, async () => {
      process.env.TZ = tz;
      const folder = await gitFolder();
      const memory = new MemoryStore(KARAN);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-06T10:00:00Z'));
      const fromGit = await makeHistory(folder);
      vi.setSystemTime(new Date('2026-11-06T10:00:00Z'));
      const fromMemory = await makeHistory(memory);

      expect(fromMemory).toEqual(fromGit);
      expect(await memory.log()).toEqual(await folder.log());
      // Git itself agrees: the commits and the tree are the ones the real git program sees.
      const git = (...args: string[]) => execFileSync('git', args, { cwd: folder.dir, encoding: 'utf8' }).trim();
      expect(git('log', '--format=%H').split('\n')).toEqual([...fromGit].reverse());
      expect(git('rev-parse', 'HEAD^{tree}')).toBe(await treeId(await memory.filesAt(fromMemory[2]!)));
      // The commit records the time zone this computer was in.
      expect(git('log', '-1', '--format=%ai')).toContain(gitTimezone(new Date('2026-11-06T10:00:00Z').getTimezoneOffset()));
    });
  }
});
