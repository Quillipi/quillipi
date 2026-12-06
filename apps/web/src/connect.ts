/**
 * Connect your AI (0.6.4): every app Quillipi has steps for, in three groups, each with two to four
 * numbered steps and this Quillipi's address filled in. Kept as data, apart from the screen, so the
 * tests can read every step. The steps of apps tried with Quillipi are as step W2 found them
 * (2026-11-25 to 2026-11-30); the others follow their makers' docs as checked on CHECKED, and the
 * screen says they aren't tried yet. Text marks **bold** and `code`, nothing else.
 */
import type { AccessKey, AgentConnection } from '@inklog/core';

export type AppGroup = 'chat' | 'computer' | 'scripts';

export const GROUPS: { id: AppGroup; label: string }[] = [
  { id: 'chat', label: 'Chat apps' },
  { id: 'computer', label: 'On your computer' },
  { id: 'scripts', label: 'Scripts and agents' },
];

/** When the docs of the apps not tried yet were last read. */
export const CHECKED = '6 Dec 2026';

/** Where to tell how an app went, untried or not. */
export const FEEDBACK = 'hello@quillipi.app';

/** OpenAI's page on custom MCP servers, which lists the ChatGPT plans that may add one. */
export const OPENAI_PLANS = 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt';

export interface ConnectStep {
  text: string;
  /** A line to copy under the text, such as the address or a command. */
  copy?: string;
  /** A one-click install link, such as Cursor's. */
  link?: { label: string; href: string };
  /** Opens New key, for an access key. */
  newKey?: true;
}

export interface ConnectApp {
  id: 'claude' | 'chatgpt' | 'chat-other' | 'claude-code' | 'codex' | 'cursor' | 'vscode' | 'tool-other' | 'key';
  name: string;
  group: AppGroup;
  /** What it covers, in a few words. */
  covers: string;
  /** How it was tried with Quillipi; missing for an app not tried yet. */
  tried?: string;
  steps: ConnectStep[];
  /** Short notes under the steps, the useful exceptions. */
  notes: ConnectStep[];
}

/** `door` is this Quillipi's address followed by /mcp, the one address every app uses. */
export function connectApps(door: string): ConnectApp[] {
  return [
    {
      id: 'claude',
      name: 'Claude',
      group: 'chat',
      covers: 'claude.ai, and the Claude apps on your phone and computer',
      tried: 'Tried on claude.ai and the phone',
      steps: [
        { text: 'In Claude, open **Settings**, then **Plugins**, and choose **Browse plugins**. Press **Add**, then **Add custom connector**.' },
        { text: 'Name it **Quillipi** and paste the address:', copy: door },
        { text: 'Press **Add**, then **Connect**, and **Continue with GitHub**.' },
      ],
      notes: [
        { text: 'If your Claude’s Settings show **Connectors** instead, add it there. Claude on your phone and Claude Desktop use the same connector, through your Claude account. In a chat, turn Quillipi on from the **+** menu.' },
        { text: 'After a Quillipi update that changes its tools, remove the connector, add it again and start a new chat: Claude keeps the tools it read first.' },
      ],
    },
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      group: 'chat',
      covers: 'chatgpt.com, and the ChatGPT apps’ Chat and Work, on your computer and phone',
      tried: 'Tried on Plus: the desktop app’s Chat and Work, chatgpt.com and the Android app',
      steps: [
        { text: 'In the **ChatGPT desktop app**, on its ChatGPT side, open **Customize**, then **Plugins**. Press **Add**, then **Add custom MCP server**.' },
        { text: 'Name it **Quillipi**, leave **Authentication** on **OAuth**, and paste the address as its **Server URL**:', copy: door },
        { text: 'Tick **I understand and want to continue**, press **Create as a plugin**, then **Continue with GitHub**.' },
      ],
      notes: [
        { text: 'It is then on your ChatGPT account, so chatgpt.com and the phone app use it too. ChatGPT asks before each change; choose **Always allow** to stop that.' },
        { text: 'If a chat says the connection has expired, press **Reconnect** and sign in again.' },
        {
          text: 'OpenAI’s help lists custom MCP servers for Business, Enterprise and Edu, and for Pro to read only. It worked on Plus in November 2026, but OpenAI’s rules change often.',
          link: { label: 'OpenAI’s page', href: OPENAI_PLANS },
        },
      ],
    },
    {
      id: 'chat-other',
      name: 'Another chat app',
      group: 'chat',
      covers: 'Such as Le Chat, Perplexity, Grok or the Gemini app',
      steps: [
        { text: 'In its settings, find **Connectors** (or **MCP servers**) and add a custom one, a remote MCP server, with the address:', copy: door },
        { text: 'If it asks how to sign in, choose **OAuth**. Then **Continue with GitHub**.' },
        { text: 'In a chat, ask it to use Quillipi:', copy: 'Use Quillipi: map my default notebook and tell me what is in it.' },
      ],
      notes: [{ text: 'Some apps take custom connectors only on paid plans.' }],
    },
    {
      id: 'claude-code',
      name: 'Claude Code',
      group: 'computer',
      covers: 'In a terminal, or in your editor',
      tried: 'Tried on Windows, in VS Code’s terminal',
      steps: [
        { text: 'Run this in a terminal:', copy: `claude mcp add --transport http --scope user quillipi ${door}` },
        { text: 'Start Claude Code, type `/mcp`, choose **quillipi** and **Authenticate**, then **Continue with GitHub**.' },
      ],
      notes: [
        { text: 'Claude Code may offer to use claude.ai’s Quillipi instead. Sign in to its own **quillipi** and ask for it by name, so its work is credited to Claude Code.' },
      ],
    },
    {
      id: 'codex',
      name: 'Codex',
      group: 'computer',
      covers: 'The ChatGPT desktop app’s Codex side, Codex in a terminal and in your editor',
      tried: 'Tried in the desktop app and in a terminal',
      steps: [
        { text: 'In the **ChatGPT desktop app**, open **Settings**, **Integrations**, then **Plugins**. Press **Add**, then **Add MCP server**.' },
        { text: 'Name it **quillipi**, choose **Streamable HTTP**, paste the address and **Save**:', copy: door },
        { text: 'Sign it in, then **Continue with GitHub**. Press **Authenticate** beside it, or run this in a terminal:', copy: 'codex mcp login quillipi' },
      ],
      notes: [
        { text: 'Codex in a terminal and in your editor use this server and its sign-in too. To add it from a terminal instead:', copy: `codex mcp add quillipi --url ${door}` },
        { text: 'If you added ChatGPT’s plugin too, Codex may use that one, credited to ChatGPT. Ask for the **quillipi** server by name.' },
      ],
    },
    {
      id: 'cursor',
      name: 'Cursor',
      group: 'computer',
      covers: 'Cursor on your computer',
      steps: [
        { text: 'Press this, and Cursor asks to add **quillipi**:', link: { label: 'Add to Cursor', href: cursorLink(door) } },
        { text: 'Or add it to `~/.cursor/mcp.json` yourself:', copy: JSON.stringify({ mcpServers: { quillipi: { url: door } } }) },
        { text: 'Sign in when Cursor asks, then **Continue with GitHub**.' },
      ],
      notes: [],
    },
    {
      id: 'vscode',
      name: 'VS Code',
      group: 'computer',
      covers: 'With GitHub Copilot, Copilot Free included',
      steps: [
        { text: 'Open the Command Palette and run **Chat: Open Customizations**, then choose **MCP Servers**.' },
        { text: 'Press **Add Server** (**+**) under **User**, choose **HTTP (HTTP or Server-Sent Events)** and paste the address:', copy: door },
        { text: 'Give it the ID **quillipi** and choose **Global**. When VS Code asks to sign in, allow it, then **Continue with GitHub**.' },
      ],
      notes: [],
    },
    {
      id: 'tool-other',
      name: 'Another tool',
      group: 'computer',
      covers: 'Such as Gemini CLI, Zed, Devin Desktop, JetBrains or Cline',
      steps: [
        { text: 'In its MCP settings, add a remote server (**Streamable HTTP**, or just **HTTP**) named **quillipi**, with the address:', copy: door },
        { text: 'Sign in when it asks, then **Continue with GitHub**.' },
      ],
      notes: [{ text: 'Gemini CLI, for one, takes this, then `/mcp auth quillipi` inside it:', copy: `gemini mcp add --transport http --scope user quillipi ${door}` }],
    },
    {
      id: 'key',
      name: 'Access key',
      group: 'scripts',
      covers: 'For n8n, an agent on OpenAI’s or Claude’s API, a GitHub Action, or curl',
      tried: 'Tried with curl',
      steps: [
        { text: 'Make a key: give it the name its work should carry, and choose **Read and write** or **Read only**.', newKey: true },
        { text: 'Copy it: it is shown once, with examples for curl, n8n, OpenAI’s API and Claude’s API, your address and the key filled in.' },
        { text: 'Your script sends it to the address as a header, `Authorization: Bearer qpk_…`.' },
      ],
      notes: [{ text: 'A key needs no sign-in, so keep it as you would a password. Delete stops it at once.' }],
    },
  ];
}

/**
 * Cursor's install link: the server's settings as JSON, in base64, after its name (Cursor's MCP
 * install links, checked 2026-12-06).
 */
export function cursorLink(door: string): string {
  const config = btoa(JSON.stringify({ url: door }));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=quillipi&config=${encodeURIComponent(config)}`;
}

/**
 * The apps already connected, for a tick on their chip: each connection that can sign in, by the
 * name Quillipi credits its app with (`original` when the owner renamed it; a second sign-in of the
 * same app is "Cursor (2)"), and any access key that can be used. Another chat app or tool can't be
 * told from its name, so it gets no tick.
 */
export function connectedApps(connections: readonly AgentConnection[] = [], keys: readonly AccessKey[] = []): Set<ConnectApp['id']> {
  const credited: Record<string, ConnectApp['id']> = {
    'Claude via claude.ai': 'claude',
    ChatGPT: 'chatgpt',
    'Claude via Claude Code': 'claude-code',
    Codex: 'codex',
    Cursor: 'cursor',
    'VS Code': 'vscode',
  };
  const found = new Set<ConnectApp['id']>();
  for (const connection of connections) {
    if (!connection.signedIn) continue;
    const app = credited[(connection.original ?? connection.app).replace(/ \(\d+\)$/, '')];
    if (app) found.add(app);
  }
  if (keys.length) found.add('key');
  return found;
}

/** A step's text in pieces: plain, **bold** or `code`. */
export function pieces(text: string): { kind: 'text' | 'bold' | 'code'; text: string }[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((piece) => (piece.startsWith('**') ? { kind: 'bold', text: piece.slice(2, -2) } : piece.startsWith('`') ? { kind: 'code', text: piece.slice(1, -1) } : { kind: 'text', text: piece }));
}
