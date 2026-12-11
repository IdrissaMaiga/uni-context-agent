import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { readSecret } from './read-secret.ts';

// A fake terminal: raw mode is recorded, and the output shows that nothing typed is echoed
function terminal() {
  const input = new PassThrough() as PassThrough & { isTTY: boolean; setRawMode(mode: boolean): void; raw: boolean[] };
  input.isTTY = true;
  input.raw = [];
  input.setRawMode = (mode: boolean) => {
    input.raw.push(mode);
  };
  const output = new PassThrough();
  let written = '';
  output.on('data', chunk => {
    written += String(chunk);
  });
  return { input, output, written: () => written };
}

const asInput = (stream: PassThrough) => stream as unknown as NodeJS.ReadStream;
const asOutput = (stream: PassThrough) => stream as unknown as NodeJS.WriteStream;

describe('create-user password input (audit round 2, D25)', () => {
  it('reads a typed password in raw mode without echoing it, with backspace', async () => {
    const { input, output, written } = terminal();
    const read = readSecret('Password: ', asInput(input), asOutput(output));
    input.write('secret-passw0rdX\u007f!\r');
    expect(await read).toBe('secret-passw0rd!');
    expect(input.raw).toEqual([true, false]);
    expect(written()).toBe('Password: \n');
  });

  it('reads the first line of a pipe', async () => {
    const input = new PassThrough();
    const read = readSecret('Password: ', asInput(input), asOutput(new PassThrough()));
    input.end('piped-password-123\nignored\n');
    expect(await read).toBe('piped-password-123');
  });

  it('stops on Ctrl-C', async () => {
    const { input, output } = terminal();
    const read = readSecret('Password: ', asInput(input), asOutput(output));
    input.write('abc\u0003');
    await expect(read).rejects.toThrow('cancelled');
  });
});
