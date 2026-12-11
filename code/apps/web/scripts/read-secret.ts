// Reads one line from standard input without echo when it is a terminal (the password of
// create-user, audit round 2, D25); from a pipe it reads the first line as it is. The prompt goes
// to standard error, so that standard output carries only the result.
export function readSecret(prompt: string, input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr): Promise<string> {
  output.write(prompt);
  if (!input.isTTY) return readLine(input);
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.off('data', onData);
      output.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString()) {
        // Enter or end of input
        if (char === '\r' || char === '\n' || char === '\u0004') return finish();
        // Ctrl-C
        if (char === '\u0003') return finish(new Error('cancelled'));
        // Backspace or delete
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    input.setRawMode(true);
    input.on('data', onData);
    input.resume();
  });
}

// The first line of a piped input, without its line end
export function readLine(input: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffered = '';
    const done = () => {
      input.off('data', onData);
      input.off('end', done);
      input.off('error', reject);
      input.pause();
      resolve(buffered.split(/\r?\n/u, 1)[0] ?? '');
    };
    const onData = (chunk: Buffer | string) => {
      buffered += chunk.toString();
      if (/\r?\n/u.test(buffered)) done();
    };
    input.on('data', onData);
    input.on('end', done);
    input.on('error', reject);
  });
}
