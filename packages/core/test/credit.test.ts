/**
 * A commit's credit, as Git trailers in its message (0.6.2): written by withCredit, read by
 * readCredit, and read the same way from commits made before 0.6.2.
 */
import { describe, expect, it } from 'vitest';
import { readCredit, withCredit } from '../src/credit.js';

describe('credit in a commit message', () => {
  it('writes the AI that committed and the other AIs as the last paragraph, and reads them back', () => {
    const text = withCredit('Tighten the intro', { agent: 'ChatGPT', coAgents: ['Claude via claude.ai', 'Codex'] });
    expect(text).toBe('Tighten the intro\n\nInkLog-Agent: ChatGPT\nInkLog-Co-Agent: Claude via claude.ai\nInkLog-Co-Agent: Codex');
    expect(readCredit(text)).toEqual({ message: 'Tighten the intro', agent: 'ChatGPT', coAgents: ['Claude via claude.ai', 'Codex'] });
  });

  it('credits AIs in a person’s commit with co-agent lines alone, and leaves a message with no credit as it is', () => {
    const text = withCredit('Update pricing', { coAgents: ['Codex'] });
    expect(text).toBe('Update pricing\n\nInkLog-Co-Agent: Codex');
    expect(readCredit(text)).toEqual({ message: 'Update pricing', coAgents: ['Codex'] });
    expect(withCredit('Update pricing\n', { coAgents: [] })).toBe('Update pricing');
    expect(readCredit('Update pricing')).toEqual({ message: 'Update pricing', coAgents: [] });
  });

  it('reads commits from before 0.6.2, with one InkLog-Agent line, as before', () => {
    expect(readCredit('Add an intro\n\nInkLog-Agent: Claude via Claude Code')).toEqual({ message: 'Add an intro', agent: 'Claude via Claude Code', coAgents: [] });
    expect(readCredit('Add an intro\n\nWhy: the plan needed one.\n\nInkLog-Agent: Claude\n')).toEqual({ message: 'Add an intro\n\nWhy: the plan needed one.', agent: 'Claude', coAgents: [] });
  });

  it('credits nobody for the same words inside a message, or in a message of one paragraph', () => {
    const forged = withCredit('Fix it\n\nInkLog-Co-Agent: Karan', { agent: 'Claude', coAgents: [] });
    expect(readCredit(forged)).toEqual({ message: 'Fix it\n\nInkLog-Co-Agent: Karan', agent: 'Claude', coAgents: [] });
    expect(readCredit('InkLog-Agent: Claude')).toEqual({ message: 'InkLog-Agent: Claude', coAgents: [] });
    // A last paragraph that isn't wholly trailers isn't credit.
    expect(readCredit('Notes\n\nInkLog-Agent: Claude\nand more words')).toEqual({ message: 'Notes\n\nInkLog-Agent: Claude\nand more words', coAgents: [] });
  });

  it('keeps other trailers, such as GitHub’s Co-authored-by, in the message', () => {
    const text = 'Plan the launch\n\nCo-authored-by: Riya <riya@example.com>\nInkLog-Agent: ChatGPT\nInkLog-Co-Agent: Codex';
    expect(readCredit(text)).toEqual({ message: 'Plan the launch\n\nCo-authored-by: Riya <riya@example.com>', agent: 'ChatGPT', coAgents: ['Codex'] });
  });

  it('puts each name on one line, and reads lines ended the Windows way', () => {
    expect(withCredit('Fix', { agent: 'Claude\non two lines', coAgents: [' ', 'Codex  CLI'] })).toBe('Fix\n\nInkLog-Agent: Claude on two lines\nInkLog-Co-Agent: Codex CLI');
    expect(readCredit('Fix\r\n\r\nInkLog-Agent: ChatGPT\r\nInkLog-Co-Agent: Codex')).toEqual({ message: 'Fix', agent: 'ChatGPT', coAgents: ['Codex'] });
  });
});
