-- The account management of the admin area (Tue 27 Oct 2026): an administrator's reset of an
-- account's password, a change of its role and its removal are recorded in the change history under
-- the subject `user`. Additive only: no existing row is changed.
ALTER TYPE "RegistrySubject" ADD VALUE 'user';
