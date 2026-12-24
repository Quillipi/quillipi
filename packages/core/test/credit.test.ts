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
    // Co-authors are read, and since 0.13.0 their lines leave the message, as History names them itself.
    expect(readCredit(text)).toEqual({
      message: 'Tighten the plan',
      agent: 'Claude via claude.ai',
      coAgents: ['ChatGPT'],
      coAuthors: [
        { name: 'Priya Shah', email: '1234+priya@users.noreply.github.com' },
        { name: 'Ravi', email: 'ravi@example.com' },
      ],
    });
    // A person's commit with only co-authors, and one made elsewhere with Git's key in another case.
    expect(readCredit(withCredit('Update pricing', { coAgents: [], coAuthors: [priya] }))).toEqual({
      message: 'Update pricing',
      coAgents: [],
      coAuthors: [{ name: 'Priya Shah', email: priya.email }],
    });
    expect(readCredit('Fix\r\n\r\nco-authored-by: Sam Lee <sam@example.com>')).toEqual({ message: 'Fix', coAgents: [], coAuthors: [{ name: 'Sam Lee', email: 'sam@example.com' }] });
  });

  it('writes who approved a commit that waited as Reviewed-by, after everyone else, and reads it back (0.13.0)', () => {
    const karan = { name: 'Karan Bhutak', email: '5678+karan@users.noreply.github.com', id: '5678' };
    const text = withCredit('Set the Team price', { agent: 'Claude via claude.ai', coAgents: [], coAuthors: [{ name: 'Ravi', email: 'ravi@example.com' }], reviewedBy: karan });
    expect(text).toBe('Set the Team price\n\nInkLog-Agent: Claude via claude.ai\nCo-authored-by: Ravi <ravi@example.com>\nReviewed-by: Karan Bhutak <5678+karan@users.noreply.github.com>');
    expect(readCredit(text)).toEqual({
      message: 'Set the Team price',
      agent: 'Claude via claude.ai',
      coAgents: [],
      coAuthors: [{ name: 'Ravi', email: 'ravi@example.com' }],
      reviewedBy: { name: 'Karan Bhutak', email: karan.email },
    });
    // A person's own commit with nothing but its reviewer; and one made elsewhere with several, of whom the first is named and the rest stay as written.
    expect(readCredit(withCredit('Rewrite the FAQ', { coAgents: [], reviewedBy: karan }))).toEqual({ message: 'Rewrite the FAQ', coAgents: [], reviewedBy: { name: 'Karan Bhutak', email: karan.email } });
    expect(readCredit('Fix\n\nReviewed-by: A <a@example.com>\nReviewed-by: B <b@example.com>')).toEqual({ message: 'Fix\n\nReviewed-by: B <b@example.com>', coAgents: [], reviewedBy: { name: 'A', email: 'a@example.com' } });
    // A reviewer who can't go on a trailer line is left out, never half written.
    expect(withCredit('Fix', { coAgents: [], reviewedBy: { name: 'No email', email: '' } })).toBe('Fix');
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
