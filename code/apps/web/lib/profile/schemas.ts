import { SCOPES } from '@rag/profile';
import { z } from 'zod';
import { MAX_SEMESTER, NameSchema, ProgrammeTextSchema, SpecialisationTextSchema } from './fields.ts';
import { ORIGIN_FIELDS } from './settings.ts';

// The bodies of the profile routes (architecture.md, Section 3.2), validated with Zod like every
// route (Section 9). The password and the one-time code are validated and used for one request only.

export const SettingsPatchSchema = z
  .object({
    name: NameSchema.optional(),
    // Free text, resolved to a known programme by the route (Section 8.5); null clears it
    programme: ProgrammeTextSchema.nullable().optional(),
    // Free text; empty or null is "not chosen yet"
    specialisation: SpecialisationTextSchema.nullable().optional(),
    semester: z.number().int().min(1).max(MAX_SEMESTER).nullable().optional(),
    answerLanguage: z.enum(['hu', 'en']).optional(),
    personalisation: z.boolean().optional()
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, 'at least one setting');

export type SettingsPatchBody = z.infer<typeof SettingsPatchSchema>;

// Which of the offered values to apply; all three when omitted
export const NeptunValuesSchema = z
  .object({
    fields: z.array(z.enum(ORIGIN_FIELDS)).min(1).optional()
  })
  .strict();

export const NeptunLinkSchema = z
  .object({
    neptunCode: z.string().trim().min(1).max(32),
    password: z.string().min(1).max(200),
    // Keep the credentials on the account, so that every session links by itself (Section 8.2)
    keep: z.boolean().optional(),
    oneTimeCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/u)
      .optional(),
    scopes: z.array(z.enum(SCOPES)).min(1).optional()
  })
  .strict();

export type NeptunLinkBody = z.infer<typeof NeptunLinkSchema>;
