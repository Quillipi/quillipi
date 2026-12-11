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

  it('keeps other trailers, such as Signed-off-by, in the message', () => {
    const text = 'Plan the launch\n\nSigned-off-by: Riya <riya@example.com>\nInkLog-Agent: ChatGPT\nInkLog-Co-Agent: Codex';
    expect(readCredit(text)).toEqual({ message: 'Plan the launch\n\nSigned-off-by: Riya <riya@example.com>', agent: 'ChatGPT', coAgents: ['Codex'] });
  });

  it('writes the other people whose work a commit holds as Co-authored-by lines, which GitHub shows, and reads them back (0.8.0)', () => {
    const priya = { name: 'Priya Shah', email: '1234+priya@users.noreply.github.com', id: '1234', login: 'priya' };
    const text = withCredit('Tighten the plan', { agent: 'Claude via claude.ai', coAgents: ['ChatGPT'], coAuthors: [priya, { name: 'Ravi', email: 'ravi@example.com' }] });
    expect(text).toBe(
      'Tighten the plan\n\nInkLog-Agent: Claude via claude.ai\nInkLog-Co-Agent: ChatGPT\nCo-authored-by: Priya Shah <1234+priya@users.noreply.github.com>\nCo-authored-by: Ravi <ravi@example.com>',
    );
    // Co-authors are read, and their lines stay in the message, which History shows as it always has.
    expect(readCredit(text)).toEqual({
      message: 'Tighten the plan\n\nCo-authored-by: Priya Shah <1234+priya@users.noreply.github.com>\nCo-authored-by: Ravi <ravi@example.com>',
      agent: 'Claude via claude.ai',
      coAgents: ['ChatGPT'],
      coAuthors: [
        { name: 'Priya Shah', email: '1234+priya@users.noreply.github.com' },
        { name: 'Ravi', email: 'ravi@example.com' },
      ],
    });
    // A person's commit with only co-authors, and one made elsewhere with Git's key in another case: the message as it was.
    expect(readCredit(withCredit('Update pricing', { coAgents: [], coAuthors: [priya] }))).toEqual({
      message: 'Update pricing\n\nCo-authored-by: Priya Shah <1234+priya@users.noreply.github.com>',
      coAgents: [],
      coAuthors: [{ name: 'Priya Shah', email: priya.email }],
    });
    expect(readCredit('Fix\r\n\r\nco-authored-by: Sam Lee <sam@example.com>')).toEqual({ message: 'Fix\r\n\r\nco-authored-by: Sam Lee <sam@example.com>', coAgents: [], coAuthors: [{ name: 'Sam Lee', email: 'sam@example.com' }] });
  });

  it('leaves out a co-author whose name or email can’t go on one trailer line, and reads only well-formed ones', () => {
    expect(withCredit('Fix', { coAgents: [], coAuthors: [{ name: 'No email', email: '' }, { name: ' ', email: 'blank@example.com' }, { name: 'A <b>', email: 'a@example.com' }] })).toBe(
      'Fix\n\nCo-authored-by: A b <a@example.com>',
    );
    expect(readCredit('Fix\n\nCo-authored-by: just a name')).toEqual({ message: 'Fix\n\nCo-authored-by: just a name', coAgents: [] });
  });

  it('puts each name on one line, and reads lines ended the Windows way', () => {
    expect(withCredit('Fix', { agent: 'Claude\non two lines', coAgents: [' ', 'Codex  CLI'] })).toBe('Fix\n\nInkLog-Agent: Claude on two lines\nInkLog-Co-Agent: Codex CLI');
    expect(readCredit('Fix\r\n\r\nInkLog-Agent: ChatGPT\r\nInkLog-Co-Agent: Codex')).toEqual({ message: 'Fix', agent: 'ChatGPT', coAgents: ['Codex'] });
  });
});
