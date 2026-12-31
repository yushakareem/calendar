/**
 * What `npm run lock-connection` does, apart from talking to the terminal.
 * The password is only ever held in memory. Nothing said here repeats anything
 * from the secrets file, and only a password generated here is ever shown.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type Connection, lockConnection, unlockConnection } from '../src/lock/connection-lock.ts';

export interface Prompts {
  say(text: string): void;
  ask(question: string): Promise<string>;
  /** The answer must not appear on screen. */
  askHidden(question: string): Promise<string>;
}

interface Options extends Prompts {
  secretsPath: string;
  outputPath: string;
}

const ATTEMPTS = 3;
const PLACEHOLDER = 'REPLACE';
const TEMPLATE = { url: `https://script.google.com/macros/s/${PLACEHOLDER}-WITH-YOUR-DEPLOYMENT-ID/exec`, key: '' };

export const PASSWORD_RULE =
  'Use at least 20 characters with at least 10 different ones, no repeated pattern and no space at either end: ' +
  'a long random password, or a passphrase of five or more unrelated words.';

export function passwordProblem(password: string): string | undefined {
  const characters = [...password.normalize('NFKC')];
  const repeated = (password + password).indexOf(password, 1) < password.length;
  if (characters.length < 20 || new Set(characters).size < 10 || repeated || password !== password.trim()) {
    return `That password is too weak. ${PASSWORD_RULE}`;
  }
  return undefined;
}

export function urlProblem(url: string): string | undefined {
  const problem =
    '"url" must be the web app address from the Apps Script deployment: it starts https://script.google.com/ and ends /exec.';
  if (url.includes(PLACEHOLDER) || /\s/.test(url) || !URL.canParse(url)) return problem;
  const { protocol, hostname, port, username, password, pathname, search, hash } = new URL(url);
  const plain = !port && !username && !password && !search && !hash;
  return protocol === 'https:' && hostname === 'script.google.com' && pathname.endsWith('/exec') && plain ? undefined : problem;
}

export function keyProblem(key: string): string | undefined {
  return /^[!-~]{32,}$/.test(key) && new Set(key).size >= 10
    ? undefined
    : '"key" must be at least 32 random characters without spaces. Leave it as "" to have one generated.';
}

/** 120 random bits in an alphabet without look-alikes, in groups that are easy to type. */
function generatePassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const group = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
  for (;;) {
    const password = [group(), group(), group(), group()].join('-');
    if (!passwordProblem(password)) return password;
  }
}

/** Writes a file only its owner can read, replacing any there in one step. */
async function replaceFile(path: string, text: string, check?: (written: string) => Promise<void>, mode = 0o600): Promise<void> {
  const temporary = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, text, { mode, flag: 'wx' });
    await check?.(await readFile(temporary, 'utf8'));
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

const saveSecrets = (path: string, secrets: object) => replaceFile(path, `${JSON.stringify(secrets, null, 2)}\n`);

/** The connection to lock, or nothing after saying what is wrong with the file. */
async function readSecrets({ secretsPath, say, ask }: Options): Promise<Connection | undefined> {
  let text: string;
  try {
    text = await readFile(secretsPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await mkdir(dirname(secretsPath), { recursive: true, mode: 0o700 });
    await saveSecrets(secretsPath, TEMPLATE);
    say(`Created a template: ${secretsPath}`);
    say('Put the web app address in "url". Leave "key" empty to have one generated. Then run this command again.');
    return undefined;
  }

  let secrets: { url?: unknown; key?: unknown };
  try {
    secrets = JSON.parse(text) ?? {};
  } catch {
    // The parser's own message would quote the file.
    say(`${secretsPath} is not valid JSON. Check the quotes and commas.`);
    return undefined;
  }
  const url = typeof secrets.url === 'string' ? secrets.url : '';
  let key = typeof secrets.key === 'string' ? secrets.key : '';

  // The key comes first: the script needs it before there is an address.
  if (!key) {
    if (!/^y(es)?$/i.test((await ask('There is no key yet. Generate one? [y/n] ')).trim())) return undefined;
    key = randomBytes(32).toString('base64url');
    await saveSecrets(secretsPath, { ...secrets, key });
    say(`A new key is now in ${secretsPath}.`);
    say('Copy it from there into the script property CALENDAR_KEY.');
  }
  const problems = [keyProblem(key), urlProblem(url)].filter((p) => p !== undefined);
  if (problems.length) {
    for (const problem of problems) say(problem);
    say(`Correct ${secretsPath} and run this command again.`);
    return undefined;
  }
  return { url, key };
}

/** A password typed twice, or nothing after too many tries. */
async function choosePassword({ say, askHidden }: Prompts): Promise<string | undefined> {
  say(PASSWORD_RULE);
  let generated: string | undefined;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    let password = await askHidden(generated ? 'Password: ' : 'Password (or press Enter to generate one): ');
    if (!password && !generated) {
      generated = generatePassword();
      say('Your new password, shown only now. Save it in a password manager:');
      say(`\n    ${generated}\n`);
      say('Clear this terminal when you have finished.');
      password = await askHidden('Password: ');
    }
    const problem =
      generated !== undefined && password !== generated
        ? 'That differs from the generated password.'
        : passwordProblem(password);
    if (problem) say(problem);
    else if ((await askHidden('The same password again: ')) !== password) say('The two passwords differ.');
    else return password;
  }
  say('No password was chosen. Nothing was changed.');
  return undefined;
}

/** True once the new locked file is in place. */
export async function runLockCommand(options: Options): Promise<boolean> {
  const { outputPath, say } = options;
  const connection = await readSecrets(options);
  if (!connection) return false;
  const password = await choosePassword(options);
  if (password === undefined) return false;

  say('Encrypting…');
  await mkdir(dirname(outputPath), { recursive: true });
  await replaceFile(
    outputPath,
    await lockConnection(connection, password),
    async (written) => {
      const opened = (await unlockConnection(written, password))?.connection;
      if (opened?.url !== connection.url || opened.key !== connection.key) {
        throw new Error('The new file did not unlock. Nothing was replaced.');
      }
    },
    0o644,
  );
  say(`Wrote ${outputPath} and checked that the password unlocks it.`);
  say('Commit that file, and only that file. Remembered devices will ask for the password again.');
  return true;
}
