// The key of the Neptun tasks of the user test (T6 to T8), read from the
// student's own record on the day of the run: links with the code and password typed here, reads
// the timetable of the current week, the grades, the registered subjects and the messages with a
// deadline once, writes the rows to a local file that git ignores, and logs out. It prints row
// counts only: no value, token or password reaches the terminal.
//
//   pnpm --filter @rag/neptun uat-key
//   (the code and the password are read from the terminal, or from two lines of a pipe)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNeptunLiveAdapter } from '../src/live/adapter.ts';

const baseUrl = process.env.NEPTUN_BASE_URL?.trim() || undefined;

// From a pipe, the two lines are read once and served in order
let piped: Promise<string[]> | null = null;
function pipedLine(): Promise<string> {
  piped ??= new Promise(resolvePromise => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { text += chunk.toString(); });
    process.stdin.on('end', () => resolvePromise(text.split(/\r?\n/u)));
  });
  return piped.then(lines => lines.shift() ?? '');
}

// One line from the terminal, without echo when hidden; from a pipe, the next line
function ask(prompt: string, hidden: boolean): Promise<string> {
  const input = process.stdin;
  const output = process.stderr;
  output.write(prompt);
  if (!input.isTTY) return pipedLine();
  return new Promise((resolvePromise, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.off('data', onData);
      output.write('\n');
      if (error) reject(error);
      else resolvePromise(value);
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n' || char === '\u0004') return finish();
        if (char === '\u0003') return finish(new Error('cancelled'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') {
          value += char;
          if (!hidden) output.write(char);
        }
      }
    };
    input.setRawMode(true);
    input.on('data', onData);
    input.resume();
  });
}

const neptunCode = (await ask('Neptun code: ', false)).trim();
const password = await ask('Password (not shown): ', true);
const port = createNeptunLiveAdapter({ ...(baseUrl && { baseUrl }) });
let outcome = await port.authenticate({ neptunCode, password });
if (outcome.status === 'two_factor_required') {
  const oneTimeCode = (await ask('One-time code: ', false)).trim();
  outcome = await port.authenticate({ neptunCode, password, oneTimeCode });
}
if (outcome.status !== 'linked') {
  console.log(`not linked: ${outcome.status}`);
  process.exit(1);
}
const link = outcome.link;
try {
  const timetable = await port.getTimetable(link, {});
  const grades = await port.getGrades(link, {});
  const registered = await port.getRegisteredSubjects(link, {});
  const messages = await port.getMessages(link);
  const day = new Date().toISOString().slice(0, 10);
  const codeRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const file = resolve(codeRoot, '.cache/uat-key', `${day}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ readAt: new Date().toISOString(), timetable, grades, registered, messages }, null, 1));
  console.log(`timetable ${timetable.length} row(s), grades ${grades.length}, registered subjects ${registered.length}, messages ${messages.length}; written to .cache/uat-key/${day}.json`);
} finally {
  await port.logout(link);
  console.log('logged out');
}
