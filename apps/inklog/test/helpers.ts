import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Engine } from '@inklog/engine';
import { afterEach } from 'vitest';
import { openFolder } from '../src/setup.js';

const folders: string[] = [];
const engines: Engine[] = [];

/** A fresh empty folder that is deleted after the test. */
export function tempFolder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inklog-test-'));
  folders.push(dir);
  return dir;
}

/**
 * Opens the notebook in a folder, as openFolder does, for one test. After the test, its engine saves
 * what it still holds, as Quillipi does on exit, before the folder is deleted: an engine saves a
 * moment after a change, such as an AI's call, and a save still waiting would make the folder again.
 */
export async function openNotebook(dir: string): Promise<Engine> {
  const engine = await openFolder(dir);
  engines.push(engine);
  return engine;
}

afterEach(async () => {
  for (const engine of engines.splice(0)) await engine.flush();
  // On Windows, a virus scanner can hold a file it just saw written; Node tries again briefly.
  for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
