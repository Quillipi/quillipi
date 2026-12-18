/**
 * What New key shows once, beside a new access key (0.6.3): examples with this Quillipi's door and
 * the key filled in, ready to paste. The README gives the same examples with placeholders. Each
 * says where it goes, then either a block to paste as it is, or values to copy one by one. Since
 * 0.11.2 also for an organization's own key, which has no person and so no person's default notebook.
 */
export interface KeyExample {
  id: 'curl' | 'n8n' | 'openai' | 'claude';
  /** The tab's name. */
  label: string;
  /** One sentence on where it goes. */
  intro: string;
  code?: string;
  values?: { label: string; value: string }[];
}

/** The beta header Claude's Messages API needs for MCP servers, as Anthropic's docs give it (checked 2026-12-01). */
export const CLAUDE_MCP_BETA = 'mcp-client-2025-11-20';

/** `door` is this Quillipi's address followed by /mcp; `org` names the organization whose own key it is. */
export function keyExamples(door: string, key: string, org?: string): KeyExample[] {
  // One line that Command Prompt, macOS and Linux terminals all take as it is.
  const call = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'map', arguments: {} } }).replaceAll('"', '\\"');
  return [
    {
      id: 'curl',
      label: 'curl',
      intro: `Try it in a terminal: it asks for the map of ${org ? `one of ${org}’s notebooks it may use` : 'your default notebook'}.`,
      code: `curl ${door} -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" -d "${call}"`,
    },
    {
      id: 'n8n',
      label: 'n8n',
      intro: 'Give your AI Agent an MCP Client Tool: this address as its endpoint, HTTP Streamable as its transport, and Bearer Auth with the key as its token.',
      values: [
        { label: 'Endpoint', value: door },
        { label: 'Bearer token', value: key },
      ],
    },
    {
      id: 'openai',
      label: 'OpenAI API',
      intro: 'In a request to the Responses API, put this in tools:',
      code: JSON.stringify({ type: 'mcp', server_label: 'quillipi', server_url: door, headers: { Authorization: `Bearer ${key}` }, require_approval: 'never' }, null, 2),
    },
    {
      id: 'claude',
      label: 'Claude API',
      intro: `In a request to the Messages API, with the header anthropic-beta: ${CLAUDE_MCP_BETA}, put these in the body:`,
      code: JSON.stringify({ mcp_servers: [{ type: 'url', url: door, name: 'quillipi', authorization_token: key }], tools: [{ type: 'mcp_toolset', mcp_server_name: 'quillipi' }] }, null, 2),
    },
  ];
}
