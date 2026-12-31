/**
 * `npm run lock-connection`: encrypts .secrets/connection.json with a password
 * into public/connection.lock.json. It takes no arguments and reads no
 * environment variables, and the password is typed at a terminal only.
 */
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { runLockCommand } from './lock-command.ts';

const inRepository = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// An argument might be a password, so it is not repeated.
if (process.argv.length > 2) fail('This command takes no arguments. It asks for the password itself.');
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  fail('Run this in a terminal of your own, without piping, so that the password is neither shown nor recorded.');
}

// readline echoes through this, so that hidden typing reaches the screen nowhere.
let shown = false;
const echo = new Writable({
  write(chunk, _, done) {
    if (shown) process.stdout.write(chunk);
    done();
  },
});
// One interface for the whole run: between two, the terminal would echo typing itself.
const terminal = createInterface({ input: process.stdin, output: echo, terminal: true, historySize: 0 });
const cancel = () => {
  process.stdout.write('\n');
  fail('Cancelled. The locked file was not changed.');
};
terminal.on('SIGINT', cancel);
terminal.on('close', cancel);

function ask(question: string, hidden: boolean): Promise<string> {
  process.stdout.write(question);
  shown = !hidden;
  return new Promise((resolve) =>
    terminal.question('', (answer) => {
      shown = false;
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    }),
  );
}

try {
  const done = await runLockCommand({
    secretsPath: inRepository('.secrets/connection.json'),
    outputPath: inRepository('public/connection.lock.json'),
    say: (text) => console.log(text),
    ask: (question) => ask(question, false),
    askHidden: (question) => ask(question, true),
  });
  process.exitCode = done ? 0 : 1;
} catch (error) {
  // Only the kind of failure: a message might quote what was being handled.
  const { code, name } = error as NodeJS.ErrnoException;
  console.error(`Failed (${code ?? name}). The locked file was not changed.`);
  process.exitCode = 1;
}
terminal.off('close', cancel);
terminal.close();
