import { z } from 'zod';
import { checkSpecialisation, profileFieldsShape, type ProfileFieldsInput } from '../profile/fields.ts';
import { dummyHash, hashPassword, verifyPassword } from './password.ts';
import type { Role } from './roles.ts';
import type { SessionUser } from './session.ts';

// Local accounts (architecture.md, Section 9): e-mail and password, Argon2id. Registration creates
// student accounts only and may be limited to an allow-list of e-mail domains; administrators are
// created with the create-user script on the server. A student registers with the basic profile
// of Section 8.5, all of it required: the account and its StudentProfile row are created together.

export interface StoredAccount extends SessionUser {
  passwordHash: string;
}

export interface AccountStore {
  findByEmail(email: string): Promise<StoredAccount | null>;
  // The student account and its profile row in one transaction; null when the e-mail is already
  // registered. The profile values are the student's own (origin manual), confirmed at `at`.
  createStudent(data: { email: string; passwordHash: string; profile: ProfileFieldsInput; at: Date }): Promise<SessionUser | null>;
}

const Email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid e-mail address.').max(254, 'Enter a valid e-mail address.'));
// The rule of every new password: at registration, at a change on the profile page and at an
// administrator's reset
export const NewPassword = z.string('Use a password of at least 12 characters.').min(12, 'Use a password of at least 12 characters.').max(256, 'Use a password of at most 256 characters.');

export const LoginInput = z.object({
  email: Email,
  password: z.string().min(1).max(256)
});

// The credentials of a new account; the create-user script uses them alone for an administrator
export const RegisterInput = z.object({
  email: Email,
  // NIST SP 800-63B: length rather than composition rules
  password: NewPassword
});

// The registration form of a student: the credentials and the basic profile
export const StudentRegistrationInput = z.object({ email: Email, password: NewPassword, ...profileFieldsShape }).superRefine(checkSpecialisation);

export type LoginInput = z.infer<typeof LoginInput>;
export type RegisterInput = z.infer<typeof RegisterInput>;
export type StudentRegistrationInput = z.infer<typeof StudentRegistrationInput>;

export function domainAllowed(email: string, domains: readonly string[]): boolean {
  if (domains.length === 0) return true;
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  return domains.includes(domain);
}

// The account for a correct e-mail and password, otherwise null. An unknown e-mail is checked
// against a dummy hash, so that it takes as long to refuse as a wrong password.
export async function authenticate(store: AccountStore, input: LoginInput): Promise<SessionUser | null> {
  const account = await store.findByEmail(input.email);
  if (!account) {
    await verifyPassword(await dummyHash(), input.password);
    return null;
  }
  if (!(await verifyPassword(account.passwordHash, input.password))) return null;
  return { id: account.id, email: account.email, role: account.role };
}

export type RegisterOutcome = { kind: 'created'; user: SessionUser } | { kind: 'domain' } | { kind: 'exists' };

export async function registerStudent(
  store: AccountStore,
  input: StudentRegistrationInput,
  domains: readonly string[],
  now: Date = new Date()
): Promise<RegisterOutcome> {
  if (!domainAllowed(input.email, domains)) return { kind: 'domain' };
  const { email, password, ...profile } = input;
  const user = await store.createStudent({ email, passwordHash: await hashPassword(password), profile, at: now });
  return user ? { kind: 'created', user } : { kind: 'exists' };
}
