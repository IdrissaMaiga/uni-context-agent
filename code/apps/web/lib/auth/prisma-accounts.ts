import { Prisma, type Db } from '@rag/db';
import { storedProfileFields } from '../profile/fields.ts';
import type { AccountStore } from './accounts.ts';

// The account store on the `User` table. A student's account and its StudentProfile row are one
// nested create, which Prisma runs as one transaction: there is never an account without its profile.
export function prismaAccountStore(db: Db): AccountStore {
  return {
    async findByEmail(email) {
      return db.user.findUnique({ where: { email }, select: { id: true, email: true, role: true, passwordHash: true } });
    },
    async createStudent({ email, passwordHash, profile, at }) {
      try {
        return await db.user.create({
          data: {
            email,
            passwordHash,
            role: 'student',
            name: profile.name,
            profile: {
              create: {
                // The typed programme and specialisation with the known values they resolve to (Section 8.5)
                ...storedProfileFields(profile),
                programmeOrigin: 'manual',
                programmeConfirmedAt: at,
                specialisationOrigin: 'manual',
                specialisationConfirmedAt: at,
                semester: profile.semester,
                semesterOrigin: 'manual',
                semesterConfirmedAt: at,
                answerLanguage: profile.answerLanguage
              }
            }
          },
          select: { id: true, email: true, role: true }
        });
      } catch (error) {
        // Unique constraint on the e-mail
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
        throw error;
      }
    }
  };
}
