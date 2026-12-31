import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keyProblem, passwordProblem, runLockCommand, urlProblem } from '../scripts/lock-command';
import { unlockConnection } from '../src/lock/connection-lock';

// Invented values; nothing here reaches any real script.
const URL_ = 'https://script.google.com/macros/s/invented-test-deployment/exec';
const KEY = 'invented-test-key-invented-test-key-0000';
const PASSWORD = 'invented passphrase for tests only';

let dir: string;
let secretsPath: string;
let outputPath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lock-command-'));
  secretsPath = join(dir, '.secrets', 'connection.json');
  outputPath = join(dir, 'public', 'connection.lock.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the command, answering its questions in turn. */
async function run(...answers: (string | ((said: string) => string))[]) {
  let said = '';
  const answer = async (question: string) => {
    said += `${question}\n`;
    const next = answers.shift();
    if (next === undefined) throw new Error(`No answer for: ${question}`);
    return typeof next === 'string' ? next : next(said);
  };
  const ok = await runLockCommand({
    secretsPath,
    outputPath,
    say: (text) => void (said += `${text}\n`),
    ask: answer,
    askHidden: answer,
  });
  return { ok, said };
}

/** The first run makes the template; the owner then fills it in. */
async function fillIn(values: unknown = { url: URL_, key: KEY }) {
  await run();
  writeFileSync(secretsPath, typeof values === 'string' ? values : JSON.stringify(values));
}

const locked = () => readFileSync(outputPath, 'utf8');

describe('lock command', () => {
  it('first creates a private template of invented values, and locks nothing', async () => {
    const { ok, said } = await run();
    expect(ok).toBe(false);
    expect(said).toContain(secretsPath);
    expect(JSON.parse(readFileSync(secretsPath, 'utf8'))).toEqual({
      url: 'https://script.google.com/macros/s/REPLACE-WITH-YOUR-DEPLOYMENT-ID/exec',
      key: '',
    });
    expect(statSync(secretsPath).mode & 0o777).toBe(0o600);
    expect(() => locked()).toThrow();
  });

  it('locks the connection with a password typed twice, never showing or writing it', async () => {
    await fillIn();
    const { ok, said } = await run(PASSWORD, PASSWORD);
    expect(ok).toBe(true);
    expect((await unlockConnection(locked(), PASSWORD))?.connection).toEqual({ url: URL_, key: KEY });
    for (const secret of [PASSWORD, URL_, KEY]) expect(said).not.toContain(secret);
    expect(readFileSync(secretsPath, 'utf8')).not.toContain(PASSWORD);
    // No temporary file is left behind.
    expect(readdirSync(join(dir, 'public'))).toEqual(['connection.lock.json']);
  });

  it('asks again after a weak password or two that differ, and in the end leaves the old file', async () => {
    await fillIn();
    await run(PASSWORD, PASSWORD);
    const before = locked();
    const { ok, said } = await run('short', PASSWORD, `${PASSWORD}?`, 'short');
    expect(ok).toBe(false);
    expect(said).toContain('at least 20 characters');
    expect(said).toContain('differ');
    expect(locked()).toBe(before);
  });

  it('can generate a strong password, shown once', async () => {
    await fillIn();
    let generated = '';
    const copy = (said: string) => (generated = /^ {4}(\S+)$/m.exec(said)![1]);
    const { ok, said } = await run('', copy, () => generated);
    expect(ok).toBe(true);
    expect(passwordProblem(generated)).toBeUndefined();
    expect(said.split(generated)).toHaveLength(2);
    expect(await unlockConnection(locked(), generated)).toBeDefined();
  });

  it('can generate the key, and keeps it in the secrets file without showing it', async () => {
    await fillIn({ url: URL_, key: '' });
    const { ok, said } = await run('y', PASSWORD, PASSWORD);
    expect(ok).toBe(true);
    const { key } = JSON.parse(readFileSync(secretsPath, 'utf8'));
    expect(keyProblem(key)).toBeUndefined();
    expect(said).not.toContain(key);
    expect((await unlockConnection(locked(), PASSWORD))?.connection).toEqual({ url: URL_, key });
  });

  it.each([
    ['broken JSON', `{"url": "${URL_}", "key": "${KEY}",}`],
    ['another address', { url: 'https://example.invalid/invented-test-deployment/exec', key: KEY }],
    ['a short key', { url: URL_, key: 'invented-test-key' }],
  ])('stops at %s without repeating any of it', async (_, values) => {
    await fillIn(values);
    const { ok, said } = await run();
    expect(ok).toBe(false);
    expect(said).not.toContain('invented-test');
    expect(() => locked()).toThrow();
  });
});

describe('what the command accepts', () => {
  it('takes only an Apps Script web app address', () => {
    expect(urlProblem(URL_)).toBeUndefined();
    expect(urlProblem('https://script.google.com/a/macros/example.invalid/s/invented/exec')).toBeUndefined();
    for (const url of [
      '',
      'script.google.com/macros/s/invented/exec',
      'http://script.google.com/macros/s/invented/exec',
      'https://script.google.com.example.invalid/macros/s/invented/exec',
      'https://user@script.google.com/macros/s/invented/exec',
      'https://script.google.com/macros/s/invented/dev',
      'https://script.google.com/macros/s/invented/exec?key=invented',
      'https://script.google.com/macros/s/REPLACE-WITH-YOUR-DEPLOYMENT-ID/exec',
      ' https://script.google.com/macros/s/invented/exec',
    ]) {
      expect(urlProblem(url), url).toBeDefined();
    }
  });

  it('takes only a long key', () => {
    expect(keyProblem(KEY)).toBeUndefined();
    for (const key of ['', 'x'.repeat(31), 'x'.repeat(40), `invented test ${KEY}`]) expect(keyProblem(key)).toBeDefined();
  });

  it('takes a long random password or a passphrase, not a weak one', () => {
    for (const good of [PASSWORD, 'vq7m-kd3x-9hfw-pz4t-ab2c']) expect(passwordProblem(good)).toBeUndefined();
    for (const weak of ['', 'Tr0ub4dor&3', 'a'.repeat(30), 'password12password12', ` ${PASSWORD}`, `${PASSWORD} `]) {
      expect(passwordProblem(weak), weak).toBeDefined();
    }
  });
});
