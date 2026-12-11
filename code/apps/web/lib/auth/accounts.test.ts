import { describe, expect, it } from 'vitest';
import { authenticate, domainAllowed, LoginInput, RegisterInput, registerStudent, StudentRegistrationInput } from './accounts.ts';
import { memoryAccountStore } from './memory-store.ts';
import { hashPassword } from './password.ts';

const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';

// A complete registration form as the browser posts it: every value a string
const form = {
  email: 'student@stud.uni-obuda.hu',
  password: 'long enough password',
  name: 'Kiss Anna',
  programme: CSE,
  specialisation: 'none',
  semester: '3',
  answerLanguage: 'en'
};

describe('the registration form', () => {
  it('needs the credentials and every field of the basic profile', () => {
    const parsed = StudentRegistrationInput.parse(form);
    expect(parsed).toEqual({ ...form, semester: 3, specialisation: null });
    // The specialisation may be left out: "not chosen yet" (Section 8.5)
    expect(StudentRegistrationInput.parse((({ specialisation: _s, ...rest }) => rest)(form)).specialisation).toBeNull();
    for (const field of ['name', 'programme', 'semester', 'answerLanguage', 'email', 'password']) {
      const { [field as keyof typeof form]: _left, ...rest } = form;
      const result = StudentRegistrationInput.safeParse(rest);
      expect(result.success).toBe(false);
      expect(result.error!.issues.some(issue => issue.path[0] === field)).toBe(true);
    }
  });

  it('accepts the programme and the specialisation as typed text of 2 to 120 characters', () => {
    // Free text (student's decision, Mon 19 October 2026): resolved to a known programme when stored
    expect(StudentRegistrationInput.parse({ ...form, programme: '  Gépészmérnök   BSc ' }).programme).toBe('Gépészmérnök BSc');
    expect(StudentRegistrationInput.parse({ ...form, specialisation: 'Underwater basket weaving' }).specialisation).toBe('Underwater basket weaving');
    expect(StudentRegistrationInput.safeParse({ ...form, programme: 'x' }).error!.issues.map(issue => issue.path[0])).toEqual(['programme']);
    expect(StudentRegistrationInput.safeParse({ ...form, specialisation: 'y'.repeat(121) }).error!.issues.map(issue => issue.path[0])).toEqual(['specialisation']);
  });

  it('keeps the semester within 1 to 14, the language to Hungarian or English and the name non-empty', () => {
    expect(StudentRegistrationInput.safeParse({ ...form, semester: '0' }).success).toBe(false);
    expect(StudentRegistrationInput.safeParse({ ...form, semester: '15' }).success).toBe(false);
    expect(StudentRegistrationInput.safeParse({ ...form, semester: 'third' }).success).toBe(false);
    expect(StudentRegistrationInput.safeParse({ ...form, answerLanguage: 'de' }).success).toBe(false);
    expect(StudentRegistrationInput.safeParse({ ...form, name: '   ' }).success).toBe(false);
    expect(StudentRegistrationInput.parse({ ...form, name: '  Kiss Anna ' }).name).toBe('Kiss Anna');
  });
});

describe('accounts', () => {
  it('normalises the e-mail address and checks the password length', () => {
    expect(LoginInput.parse({ email: '  Student@Stud.Uni-Obuda.HU ', password: 'x' }).email).toBe('student@stud.uni-obuda.hu');
    expect(RegisterInput.safeParse({ email: 'student@stud.uni-obuda.hu', password: 'short' }).success).toBe(false);
    expect(RegisterInput.safeParse({ email: 'not an address', password: 'long enough password' }).success).toBe(false);
    expect(RegisterInput.safeParse({ email: 'student@stud.uni-obuda.hu', password: 'long enough password' }).success).toBe(true);
  });

  it('logs in with the right password only, and refuses an unknown e-mail', async () => {
    const passwordHash = await hashPassword('the right password');
    const { store } = memoryAccountStore([{ id: 'u1', email: 'admin@uni-obuda.hu', role: 'administrator', passwordHash }]);
    expect(await authenticate(store, { email: 'admin@uni-obuda.hu', password: 'the right password' })).toEqual({
      id: 'u1',
      email: 'admin@uni-obuda.hu',
      role: 'administrator'
    });
    expect(await authenticate(store, { email: 'admin@uni-obuda.hu', password: 'a wrong password' })).toBeNull();
    expect(await authenticate(store, { email: 'nobody@uni-obuda.hu', password: 'the right password' })).toBeNull();
  });

  it('registers students only, once per address, within the allowed domains, each with the profile row', async () => {
    const { store, accounts, profiles } = memoryAccountStore();
    const input = StudentRegistrationInput.parse(form);
    const domains = ['stud.uni-obuda.hu', 'uni-obuda.hu'];
    const at = new Date('2026-10-19T10:00:00Z');

    const created = await registerStudent(store, input, domains, at);
    expect(created).toMatchObject({ kind: 'created', user: { email: 'student@stud.uni-obuda.hu', role: 'student' } });
    expect(accounts.get(input.email)!.passwordHash).toMatch(/^\$argon2id\$/);
    const id = accounts.get(input.email)!.id;
    expect(profiles.get(id)).toEqual({ name: 'Kiss Anna', programme: CSE, specialisation: null, semester: 3, answerLanguage: 'en', confirmedAt: at });
    expect(profiles.size).toBe(1);
    expect(await registerStudent(store, input, domains)).toEqual({ kind: 'exists' });
    expect(await registerStudent(store, { ...input, email: 'someone@gmail.com' }, domains)).toEqual({ kind: 'domain' });
    // Neither refusal created a profile row
    expect(profiles.size).toBe(1);
  });

  it('matches the domain exactly, and allows any domain without a list', () => {
    expect(domainAllowed('a@stud.uni-obuda.hu', ['stud.uni-obuda.hu'])).toBe(true);
    expect(domainAllowed('a@evil-stud.uni-obuda.hu', ['stud.uni-obuda.hu'])).toBe(false);
    expect(domainAllowed('a@gmail.com', [])).toBe(true);
  });
});
