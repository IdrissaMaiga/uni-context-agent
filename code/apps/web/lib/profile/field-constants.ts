// The constants and shapes of the basic profile fields that the client components need. This module
// imports nothing, so that a browser bundle never pulls in the server-side packages behind fields.ts.

// The form value of the specialisation "Not chosen yet", stored as null
export const NOT_CHOSEN = 'none';
export const MAX_SEMESTER = 14;

export const PROFILE_FIELDS = ['name', 'programme', 'specialisation', 'semester', 'answerLanguage'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

