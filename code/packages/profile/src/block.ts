import { isFresh, type Fact } from './facts.ts';

// The profile block of the prompt (architecture.md, Sections 7.2 and 8.5): with personalisation on,
// the settings kept under the account and the current term of the session's context form a short
// block that is background for choosing and wording the answer, never evidence. The shape is the
// ProfileBlock of the generation package; it is restated here so that the two packages stay apart.

export interface SettingsValues {
  programme: string | null;
  specialisation: string | null;
  semester: number | null;
}

export interface ProfileBlock extends SettingsValues {
  currentTerm: string | null;
  // True when the term comes from a stale fact; the text of currentTerm then says so
  currentTermStale: boolean;
}

// The time a fact was read, in the university's time zone, as "2026-10-14 09:40"
function readAt(at: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(at);
}

// The term comes from the session's fact. A fresh fact is used as it is. A stale one is served
// at once, marked with the time it was read, so that the answer never waits for the port; the
// caller refreshes it in the background (Section 8.5)
export function profileBlock(settings: SettingsValues, facts: readonly Fact[], now: Date = new Date()): ProfileBlock {
  const term = facts.find(fact => fact.key === 'currentTerm' && typeof fact.value === 'string');
  const fresh = term !== undefined && isFresh(term, now);
  const value = term && typeof term.value === 'string' ? term.value : null;
  return {
    programme: settings.programme,
    specialisation: settings.specialisation,
    semester: settings.semester,
    currentTerm: value === null || !term ? null : fresh ? value : `${value} (as read from Neptun at ${readAt(term.fetchedAt)} Budapest time; it may have changed since)`,
    currentTermStale: value !== null && !fresh
  };
}
