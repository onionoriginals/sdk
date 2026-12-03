/**
 * The anchoring command's confirmations (OG-ANCHOR.md: nothing is broadcast without an explicit
 * confirmation; on mainnet every confirmation is typed at the prompt). Found in the 22 November
 * regtest rehearsal: an answer piped in before a long wait was lost when standard input ended.
 */
import { describe, expect, test } from 'bun:test';
import { PassThrough } from 'node:stream';
import { confirmations } from '../../../src/og/cli.js';

function streams(tty: boolean) {
  const input = new PassThrough() as PassThrough & { isTTY?: boolean };
  input.isTTY = tty;
  const output = new PassThrough();
  let text = '';
  output.on('data', (d) => { text += String(d); });
  return { input, output, text: () => text };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('confirmations', () => {
  test('a line that arrived during an earlier wait answers the next question, even after input ended', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: false });
    s.input.end('yes\n');
    await tick();
    expect(await a.confirm('Broadcast?')).toBe(true);
    // Input has ended with nothing left: the next question is a no, not an error.
    expect(await a.confirm('Again?')).toBe(false);
    expect(s.text()).toContain('no answer: input ended');
    a.close();
  });

  test('anything but "yes" is a no; an answer typed after the question is read', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: false });
    const first = a.confirm('Broadcast?');
    s.input.write('y\n');
    expect(await first).toBe(false);
    const second = a.confirm('Broadcast?');
    s.input.write('  yes \n');
    expect(await second).toBe(true);
    a.close();
  });

  test('mainnet refuses an answer that is not typed at a terminal', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: true });
    s.input.write('yes\n');
    await tick();
    expect(await a.confirm('Broadcast on mainnet?')).toBe(false);
    expect(s.text()).toContain('has to be typed at a terminal');
    a.close();
  });

  test('mainnet ignores lines typed ahead of the question', async () => {
    const s = streams(true);
    const a = confirmations(s.input, s.output, { mainnet: true });
    s.input.write('yes\n');
    await tick();
    const q = a.confirm('Broadcast on mainnet?');
    await tick();
    s.input.write('no\n');
    expect(await q).toBe(false);
    const r = a.confirm('Broadcast on mainnet?');
    await tick();
    s.input.write('yes\n');
    expect(await r).toBe(true);
    a.close();
  });

  test('a routing warning ignores lines typed ahead of it, on every network (D24, P5.13)', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: false });
    s.input.write('yes\n');
    await tick();
    const warning = a.confirm('Confirm this exact routing despite the warning?', { fresh: true });
    s.input.end();
    expect(await warning).toBe(false);
    const s2 = streams(false);
    const b = confirmations(s2.input, s2.output, { mainnet: false });
    const asked = b.confirm('Confirm this exact routing despite the warning?', { fresh: true });
    s2.input.write('yes\n');
    expect(await asked).toBe(true);
    a.close();
    b.close();
  });

  test('a routing warning ignores a partial line typed ahead of it, even when input then ends (D24)', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: false });
    s.input.write('yes');
    await tick();
    const warning = a.confirm('Confirm this exact routing despite the warning?', { fresh: true });
    s.input.end();
    expect(await warning).toBe(false);
    a.close();
  });

  test('a routing warning ignores a partial line completed after it is shown', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: false });
    s.input.write('ye');
    await tick();
    const warning = a.confirm('Confirm this exact routing despite the warning?', { fresh: true });
    s.input.write('s\n');
    await tick();
    s.input.write('yes\n');
    expect(await warning).toBe(true);
    a.close();
  });

  test('a routing warning with a code accepts only that code, never "yes" (D24)', async () => {
    const s = streams(true);
    const a = confirmations(s.input, s.output, { mainnet: true });
    const first = a.confirm('Confirm this exact routing despite the warning?', { fresh: true, expect: 'c0ffee' });
    s.input.write('yes\n');
    expect(await first).toBe(false);
    const second = a.confirm('Confirm this exact routing despite the warning?', { fresh: true, expect: 'c0ffee' });
    s.input.write('c0ffee\n');
    expect(await second).toBe(true);
    expect(s.text()).toContain('Type "c0ffee" to continue');
    a.close();
  });

  test('a carriage return ending typed-ahead input does not swallow the next fresh answer', async () => {
    const s = streams(false);
    const a = confirmations(s.input, s.output, { mainnet: false });
    s.input.write('no\r');
    await tick();
    const warning = a.confirm('Confirm?', { fresh: true });
    s.input.write('\n');
    await tick();
    s.input.write('yes\n');
    expect(await warning).toBe(true);
    a.close();
  });
});
