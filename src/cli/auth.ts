import { createInterface } from 'node:readline';
import { loadConfig } from '../server/config.js';
import {
  accountStatus,
  hashPassword,
  readAccount,
  removeAccount,
  validateUsername,
  writeAccount,
} from '../server/account.js';
import type { CovroPaths } from './paths.js';

async function prompt(question: string, hidden: boolean) {
  const input = process.stdin;
  const output = process.stdout;
  if (!hidden || !input.isTTY) {
    const rl = createInterface({ input, output, terminal: false });
    return new Promise<string>((resolve) =>
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      }),
    );
  }
  return new Promise<string>((resolve) => {
    output.write(question);
    let value = '';
    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const character of text) {
        if (character === '\r' || character === '\n') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          output.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u0003') {
          input.setRawMode(false);
          input.pause();
          output.write('\n');
          process.exit(130);
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += character;
      }
    };
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

async function readPassword() {
  const fromEnvironment = process.env.COVRO_AUTH_PASSWORD;
  if (fromEnvironment) return fromEnvironment;
  const first = await prompt('新密码: ', true);
  const second = await prompt('确认密码: ', true);
  if (first !== second) throw new Error('两次输入的密码不一致');
  return first;
}

export async function authCommand(
  location: CovroPaths,
  subcommand: string | undefined,
  usernameOption: string | undefined,
) {
  const config = await loadConfig({ configPath: location.config, development: false });
  if (!subcommand || subcommand === 'status')
    return { ...(await accountStatus(config.dataDir)), dataDir: config.dataDir };
  if (subcommand === 'set') {
    const existing = await readAccount(config.dataDir).catch(() => undefined);
    const username = validateUsername(
      usernameOption ?? process.env.COVRO_AUTH_USERNAME ?? existing?.username ?? 'admin',
    );
    const password = await readPassword();
    await writeAccount(config.dataDir, await hashPassword(password, username));
    return { configured: true, username, dataDir: config.dataDir };
  }
  if (subcommand === 'remove') {
    await removeAccount(config.dataDir);
    return { configured: false, dataDir: config.dataDir };
  }
  throw new Error('未知 auth 命令，可用 set / status / remove');
}
