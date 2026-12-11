import type { ParsedDocument } from '@rag/shared';
import { describe, expect, it } from 'vitest';
import { createFakeDb } from './__fixtures__/fake-db.ts';
import { academicYear, applyDerivedMetadata, deriveMetadata, deriveTitle, unlockedChanges, validFromText, validityRule, type DocumentMetadata } from './metadata.ts';

const parsed = (blocks: ParsedDocument['blocks']): ParsedDocument => ({ blocks, pageCount: null, ocrPages: [], warnings: [] });

const SOURCE = { name: 'Kari hírek', defaultDocumentType: 'procedure' as const, defaultProgrammes: ['Mérnökinformatikus BSc'], defaultLanguage: null, defaultValidity: null };

describe('derived metadata', () => {
  it('takes the title from the first main heading, else the first heading, else the source name', () => {
    expect(deriveTitle(parsed([{ type: 'heading', level: 2, text: 'Alcím', page: null }, { type: 'heading', level: 1, text: '  Tanulmányi   határidők ', page: null }]), 'x')).toBe('Tanulmányi határidők');
    expect(deriveTitle(parsed([{ type: 'heading', level: 3, text: 'Csak alcím', page: null }]), 'x')).toBe('Csak alcím');
    expect(deriveTitle(parsed([{ type: 'paragraph', text: 'Szöveg', page: null }]), 'Forrás')).toBe('Forrás');
  });

  it('reads the start of validity from the text, the academic year from the title, and the source rule', () => {
    expect(validFromText('A szabályzat 2026. szeptember 1-jétől hatályos. Hatályos 2026. szeptember 1-jétől.')).toBe('2026-09-01');
    expect(validFromText('Ez a szabályzat hatályba lép 2025. 02. 15. napján.')).toBe('2025-02-15');
    expect(validFromText('These rules are in force from 1st September 2026.')).toBe('2026-09-01');
    expect(validFromText('Valid from 2026-02-01 until revoked.')).toBe('2026-02-01');
    expect(validFromText('hatályos 2026. február 30-tól')).toBeNull();
    expect(validFromText('Nincs dátum.')).toBeNull();
    expect(academicYear('Órarend 2026/2027 őszi félév')).toEqual({ validFrom: '2026-09-01', validTo: '2027-08-31' });
    expect(academicYear('Tanrend 2026/27')).toEqual({ validFrom: '2026-09-01', validTo: '2027-08-31' });
    expect(academicYear('2026/2028')).toBeNull();
    expect(validityRule('2026-09-01..2027-01-31')).toEqual({ validFrom: '2026-09-01', validTo: '2027-01-31' });
    expect(validityRule('..2027-01-31')).toEqual({ validFrom: null, validTo: '2027-01-31' });
    expect(validityRule('weekly')).toBeNull();
  });

  it('derives the type and programmes from the source and detects the language with the source default as fallback', () => {
    const hungarian = deriveMetadata(parsed([{ type: 'heading', level: 1, text: 'Vizsgaidőszak 2026/2027', page: null }, { type: 'paragraph', text: 'A hallgató a vizsgára a Neptun rendszerben jelentkezik, és a jelentkezést legkésőbb a vizsga előtti napon törölheti.', page: null }]), SOURCE);
    expect(hungarian).toEqual({ title: 'Vizsgaidőszak 2026/2027', documentType: 'procedure', programmes: ['Mérnökinformatikus BSc'], language: 'hu', validFrom: '2026-09-01', validTo: '2027-08-31' });
    const english = deriveMetadata(parsed([{ type: 'paragraph', text: 'The students of the faculty register for the examinations in the Neptun system and may cancel the registration until the day before.', page: null }]), { ...SOURCE, defaultDocumentType: null, defaultValidity: '2026-09-01..' });
    expect(english).toMatchObject({ title: 'Kari hírek', documentType: 'procedure', language: 'en', validFrom: '2026-09-01', validTo: null });
  });

  it('applies a proposal to the unlocked fields only and records what changed and what stayed as edited', async () => {
    const current: DocumentMetadata = { title: 'Kézi cím', documentType: 'regulation', programmes: [], language: 'hu', validFrom: null, validTo: null };
    expect(unlockedChanges(current, { title: 'Gépi cím', documentType: 'regulation', language: 'en' }, ['title'])).toEqual({ changes: { language: 'en' }, kept: ['title'] });

    const fake = createFakeDb();
    fake.insert('document', { id: 'doc', sourceId: 'src', canonicalUrl: 'u', title: 'Kézi cím', documentType: 'regulation', language: 'hu', status: 'active', lockedFields: ['title'] });
    const outcome = await applyDerivedMetadata(fake.db, 'doc', { title: 'Gépi cím', documentType: 'procedure', programmes: ['MI'], language: 'hu', validFrom: '2026-09-01', validTo: null });
    expect(outcome).toEqual({ changed: ['documentType', 'programmes', 'validFrom'], kept: ['title'] });
    expect(fake.tables.document[0]).toMatchObject({ title: 'Kézi cím', documentType: 'procedure', programmes: ['MI'], validFrom: new Date('2026-09-01T00:00:00Z'), version: 2 });
    expect(fake.tables.registryEvent[0]).toMatchObject({ subject: 'document', subjectId: 'doc', actor: 'fetcher', action: 'edited', detail: { derived: { documentType: 'procedure', programmes: ['MI'], validFrom: '2026-09-01' }, locked: ['title'] } });

    // Nothing to change: no write, no event
    expect(await applyDerivedMetadata(fake.db, 'doc', { documentType: 'procedure' })).toEqual({ changed: [], kept: [] });
    expect(fake.tables.registryEvent).toHaveLength(1);
  });
});
