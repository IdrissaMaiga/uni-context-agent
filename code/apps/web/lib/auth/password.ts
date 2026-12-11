import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// Password hashing with Argon2id (architecture.md, Section 9), using the implementation built
// into Node.js 24 (crypto.argon2), so no native package is needed. The parameters are the OWASP
// minimum for Argon2id: 19 MiB of memory, two passes, one lane. The hash is stored as a PHC
// string, so the parameters travel with it and can be raised later without breaking old hashes.

const argon2Async = promisify(argon2);

const MEMORY_KIB = 19_456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_LENGTH = 16;

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

async function derive(password: string, salt: Buffer, memory: number, passes: number, parallelism: number, tagLength: number): Promise<Buffer> {
  return argon2Async('argon2id', { message: password, nonce: salt, memory, passes, parallelism, tagLength });
}

const b64 = (bytes: Buffer): string => bytes.toString('base64').replace(/=+$/, '');

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const tag = await derive(password, salt, MEMORY_KIB, PASSES, PARALLELISM, TAG_LENGTH);
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${b64(salt)}$${b64(tag)}`;
}

// False for a wrong password and for a stored value that is not an Argon2id PHC string
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const match = PHC.exec(stored);
  if (!match) return false;
  const [, memory, passes, parallelism, salt, tag] = match;
  const expected = Buffer.from(tag!, 'base64');
  const actual = await derive(password, Buffer.from(salt!, 'base64'), Number(memory), Number(passes), Number(parallelism), expected.length);
  return timingSafeEqual(actual, expected);
}

let dummy: Promise<string> | undefined;

// A hash to verify against when the e-mail is unknown, so that an unknown account and a wrong
// password take the same time to refuse
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword('no account has this password');
  return dummy;
}
