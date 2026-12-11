/**
 * Connect your AI (0.6.4): every app's steps, with this Quillipi's address filled in, the apps tried
 * in step W2 told from those not tried yet, and the tick on apps already connected.
 */
import type { AccessKey, AgentConnection } from '@inklog/core';
import { describe, expect, it } from 'vitest';
import { connectApps, connectedApps, cursorLink, GROUPS, pieces } from '../src/connect.js';

const DOOR = 'https://inklog.quillipi.workers.dev/mcp';
const apps = connectApps(DOOR);
const app = (id: string) => apps.find((one) => one.id === id)!;
/** A line to copy in words, split at spaces and quotes, so an address in it must be one word, whole. */
const words = (copy = '') => copy.split(/[\s"]+/);

describe('the apps', () => {
  it('come in three groups, in this order, each named once', () => {
    expect(GROUPS.map((group) => group.label)).toEqual(['Chat apps', 'On your computer', 'Scripts and agents']);
    const order = GROUPS.map((group) => apps.filter((one) => one.group === group.id).map((one) => one.name));
    expect(order).toEqual([
      ['Claude', 'ChatGPT', 'Another chat app'],
      ['Claude Code', 'Codex', 'Cursor', 'VS Code', 'Another tool'],
      ['Access key'],
    ]);
    expect(new Set(apps.map((one) => one.id)).size).toBe(apps.length);
  });

  it('are marked tried only where step W2 or W3 tried them', () => {
    expect(apps.filter((one) => one.tried).map((one) => one.id)).toEqual(['claude', 'chatgpt', 'claude-code', 'codex', 'key']);
  });

  it('each have two to four steps, and every app but a key has the address to paste', () => {
    for (const one of apps) {
      expect(one.steps.length, one.id).toBeGreaterThanOrEqual(2);
      expect(one.steps.length, one.id).toBeLessThanOrEqual(4);
      // The whole address, not just text that contains it: https://inklog.quillipi.workers.dev/mcpx would be wrong.
      if (one.id !== 'key') expect(one.steps.flatMap((step) => words(step.copy)), one.id).toContain(DOOR);
    }
  });

  it('end each step and note as a sentence, and one that ends in a colon has something under it', () => {
    for (const one of apps) {
      for (const step of [...one.steps, ...one.notes]) {
        expect(step.text, one.id).toMatch(/[.:]$/);
        if (step.text.endsWith(':')) expect(Boolean(step.copy ?? step.link), step.text).toBe(true);
        // Every mark is closed, so nothing shows a stray * or `.
        expect(pieces(step.text).map((piece) => piece.text).join(''), step.text).not.toMatch(/[*`]/);
      }
    }
  });

  it('give the commands as each app takes them', () => {
    expect(app('claude-code').steps[0]!.copy).toBe(`claude mcp add --transport http --scope user quillipi ${DOOR}`);
    expect(app('codex').steps[2]!.copy).toBe('codex mcp login quillipi');
    expect(app('codex').notes[0]!.copy).toBe(`codex mcp add quillipi --url ${DOOR}`);
    expect(app('tool-other').notes[0]!.copy).toBe(`gemini mcp add --transport http --scope user quillipi ${DOOR}`);
    expect(JSON.parse(app('cursor').steps[1]!.copy!)).toEqual({ mcpServers: { quillipi: { url: DOOR } } });
  });

  it('give an access key a step that opens New key', () => {
    expect(app('key').steps.filter((step) => step.newKey)).toHaveLength(1);
    expect(apps.filter((one) => one.id !== 'key').flatMap((one) => one.steps).some((step) => step.newKey)).toBe(false);
  });

  it('link ChatGPT’s plan note to OpenAI’s page', () => {
    expect(app('chatgpt').notes.at(-1)!.link?.href).toMatch(/^https:\/\/help\.openai\.com\//);
  });
});

describe('Cursor’s install link', () => {
  it('names quillipi and carries its settings as base64 JSON', () => {
    const link = new URL(cursorLink(DOOR));
    expect(`${link.protocol}//${link.host}${link.pathname}`).toBe('cursor://anysphere.cursor-deeplink/mcp/install');
    expect(link.searchParams.get('name')).toBe('quillipi');
    expect(JSON.parse(atob(link.searchParams.get('config')!))).toEqual({ url: DOOR });
    expect(app('cursor').steps[0]!.link?.href).toBe(cursorLink(DOOR));
  });
});

describe('the tick on apps already connected', () => {
  const connection = (app: string, more: Partial<AgentConnection> = {}): AgentConnection => ({ id: app, app, since: 0, signedIn: true, mode: 'edit', ...more });
  const key: AccessKey = { id: 'k1', name: 'n8n', mode: 'edit', made: 0 };

  it('goes by the name each app is credited with, a second sign-in or a new name included', () => {
    const found = connectedApps([
      connection('Claude via claude.ai'),
      connection('Codex (2)'),
      connection('Claude Code · laptop', { original: 'Claude via Claude Code' }),
      connection('Some new app'),
    ]);
    expect([...found].sort()).toEqual(['claude', 'claude-code', 'codex']);
  });

  it('leaves out an app that is signed out, and ticks Access key for any key', () => {
    expect(connectedApps([connection('ChatGPT', { signedIn: false })]).size).toBe(0);
    expect([...connectedApps(undefined, [key])]).toEqual(['key']);
    expect(connectedApps().size).toBe(0);
  });
});

describe('a step’s marks', () => {
  it('are bold and code, and nothing else', () => {
    expect(pieces('Run `/mcp`, choose **quillipi**, then go.')).toEqual([
      { kind: 'text', text: 'Run ' },
      { kind: 'code', text: '/mcp' },
      { kind: 'text', text: ', choose ' },
      { kind: 'bold', text: 'quillipi' },
      { kind: 'text', text: ', then go.' },
    ]);
  });
});
