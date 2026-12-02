/**
 * What New key shows once beside a new access key (0.6.3): examples with this Quillipi's door and
 * the key filled in, each ready to paste where it says.
 */
import { describe, expect, it } from 'vitest';
import { CLAUDE_MCP_BETA, keyExamples } from '../src/keys.js';

const DOOR = 'https://inklog.quillipi.workers.dev/mcp';
const KEY = `qpk_${'Ab3_-'.repeat(8)}xyz`;

describe('the examples beside a new key', () => {
  const examples = keyExamples(DOOR, KEY);
  const example = (id: string) => examples.find((one) => one.id === id)!;

  it('are curl, n8n, OpenAI’s API and Claude’s API, each with the door and the key', () => {
    expect(examples.map((one) => one.label)).toEqual(['curl', 'n8n', 'OpenAI API', 'Claude API']);
    for (const one of examples) {
      const shown = [one.code ?? '', ...(one.values ?? []).map((value) => value.value)].join('\n');
      expect(shown, one.id).toContain(DOOR);
      expect(shown, one.id).toContain(KEY);
      expect(one.intro, one.id).toMatch(/[.:]$/);
    }
  });

  it('give curl one line that every terminal takes, calling map with the key as a bearer token', () => {
    const { code } = example('curl');
    expect(code).not.toContain('\n');
    expect(code).not.toContain("'");
    expect(code).toContain(`-H "Authorization: Bearer ${KEY}"`);
    // The body, as a shell reads it once its quotes are taken off, is the tool call.
    const body = /-d "(.*)"$/.exec(code!)![1]!.replaceAll('\\"', '"');
    expect(JSON.parse(body)).toEqual({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'map', arguments: {} } });
  });

  it('give n8n the endpoint and the token to copy', () => {
    expect(example('n8n').values).toEqual([
      { label: 'Endpoint', value: DOOR },
      { label: 'Bearer token', value: KEY },
    ]);
  });

  it('give each API the fields it documents', () => {
    expect(JSON.parse(example('openai').code!)).toEqual({ type: 'mcp', server_label: 'quillipi', server_url: DOOR, headers: { Authorization: `Bearer ${KEY}` }, require_approval: 'never' });
    expect(JSON.parse(example('claude').code!)).toEqual({
      mcp_servers: [{ type: 'url', url: DOOR, name: 'quillipi', authorization_token: KEY }],
      tools: [{ type: 'mcp_toolset', mcp_server_name: 'quillipi' }],
    });
    expect(example('claude').intro).toContain(`anthropic-beta: ${CLAUDE_MCP_BETA}`);
  });
});
