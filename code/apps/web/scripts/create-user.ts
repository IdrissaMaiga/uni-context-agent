import { createDb } from '@rag/db';
import { RegisterInput } from '../lib/auth/accounts.ts';
import { hashPassword } from '../lib/auth/password.ts';
import { isRole, type Role } from '../lib/auth/roles.ts';
import { readSecret } from './read-secret.ts';

// Creates an account, the only way to create an administrator (Section 9), or sets a new password
// for an existing one:
//   pnpm --filter @rag/web create-user <email> <student|administrator>
//   pnpm --filter @rag/web create-user --reset-password <email>
// The password is read from standard input, so that it stays out of the shell history; at a
// terminal it is typed without echo and asked twice. A reset revokes every session of the account.
// An address that already has an account is refused with a message, not a stack trace (audit
// round 2, D25).

const USAGE = 'usage: create-user <email> <student|administrator>\n       create-user --reset-password <email>\n(the password is read from standard input)';

const args = process.argv.slice(2);
const reset = args[0] === '--reset-password';
const [email, role = 'student'] = reset ? args.slice(1) : args;
if (!email || email.startsWith('-') || (!reset && !isRole(role)) || (reset && args.length !== 2)) {
  console.error(USAGE);
  process.exit(2);
}

const password = await readSecret('Password: ');
if (process.stdin.isTTY) {
  const again = await readSecret('Password again: ');
  if (again !== password) {
    console.error('refused: the two passwords differ');
    process.exit(2);
  }
}

const accountRole: Role = isRole(role) ? role : 'student';
const input = RegisterInput.safeParse({ email, password });
if (!input.success) {
  console.error('refused: a valid e-mail address and a password of at least 12 characters are required');
  process.exit(2);
}

const db = createDb();
try {
  const passwordHash = await hashPassword(input.data.password);
  if (reset) {
    const user = await db.user.findUnique({ where: { email: input.data.email }, select: { id: true, role: true } });
    if (!user) {
      console.error(`refused: no account has the address ${input.data.email}`);
      process.exitCode = 1;
    } else {
      const [, ended] = await db.$transaction([
        db.user.update({ where: { id: user.id }, data: { passwordHash } }),
        db.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } })
      ]);
      console.log(`password set for ${user.role} ${input.data.email} (${user.id}); ${ended.count} session(s) ended`);
    }
  } else {
    const existing = await db.user.findUnique({ where: { email: input.data.email }, select: { id: true } });
    if (existing) {
      console.error(`refused: an account with the address ${input.data.email} exists already; use --reset-password to set its password`);
      process.exitCode = 1;
    } else {
      const user = await db.user.create({ data: { email: input.data.email, passwordHash, role: accountRole }, select: { id: true, email: true, role: true } });
      console.log(`created ${user.role} ${user.email} (${user.id})`);
    }
  }
} catch (error) {
  // A registration of the same address in between, or the database out of reach; the message of
  // the database client may hold the connection string, so only the code or the name is printed
  const code = (error as { code?: string }).code;
  console.error(code === 'P2002' ? `refused: an account with the address ${input.data.email} exists already` : `failed: ${code ?? (error as Error).name}`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
