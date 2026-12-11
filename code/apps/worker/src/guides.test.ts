import type { Db } from '@rag/db';
import type { Generator } from '@rag/models';
import { describe, expect, it } from 'vitest';
import { parseArgs } from './cli.ts';
import { runGuides } from './guides.ts';

// The guides command (architecture.md, Section 4.1): its arguments, the estimate, the cap, and the
// one job row written as running, with the database and the model call stood in

const ANSWER = JSON.stringify({ summary: 'A naptár a tanév időbeosztását rendezi.', topics: ['vizsgaidőszak', 'szorgalmi időszak', 'szünetek'], summary_en: 'The calendar sets out the academic year.', topics_en: ['exam period', 'teaching period', 'breaks'] });

function stub(versions: number) {
  const guides: Array<Record<string, unknown>> = [];
  const jobs: Array<Record<string, unknown>> = [];
  const db = {
    document: {
      findMany: async () =>
        Array.from({ length: versions }, (_x, i) => ({ id: `d${i}`, sourceId: 'snap', currentVersionId: `v${i}`, source: { kind: 'upload', location: 'snapshot:2026-10-15' } }))
    },
    documentVersion: { findUniqueOrThrow: async () => ({ document: { id: 'd', sourceId: 'snap', title: 'Naptár', language: 'hu' } }) },
    activeConfiguration: { findUnique: async () => ({ chunkConfigurationId: 'cfg' }) },
    chunk: { findMany: async () => [{ text: 'x'.repeat(3500) }] },
    sourceGuide: {
      findUnique: async ({ where }: { where: { documentVersionId: string } }) => guides.find(guide => guide.documentVersionId === where.documentVersionId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => guides.push(data)
    },
    ingestionJob: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        jobs.push({ id: `job${jobs.length}`, ...data });
        return { id: `job${jobs.length - 1}` };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(jobs.find(job => job.id === where.id)!, data)
    }
  } as unknown as Db;
  let calls = 0;
  const deps = {
    generator: {} as Generator,
    model: 'z-ai/glm-5.3-flash',
    provider: 'inceptron/fp8',
    price: { input: 0.1, output: 0.69 },
    complete: async () => {
      calls++;
      return { text: ANSWER, inputTokens: 1500, outputTokens: 500 };
    }
  };
  return { db, deps, guides, jobs, calls: () => calls };
}

describe('guides command', () => {
  it('parses its options and keeps them to the command', () => {
    expect(parseArgs(['guides'])).toEqual({ command: 'guides' });
    expect(parseArgs(['guides', '--frozen', '--apply', '--max-usd', '0.5', '--limit', '3'])).toEqual({ command: 'guides', frozen: true, apply: true, maxUsd: 0.5, limit: 3 });
    expect(() => parseArgs(['guides', '--max-usd', '0'])).toThrow(/--max-usd/u);
    expect(() => parseArgs(['guides', '--max-usd', '50'])).toThrow(/--max-usd/u);
    expect(() => parseArgs(['fetch', '--frozen'])).toThrow(/belong to the guides command/u);
    expect(() => parseArgs(['retry', '--document', 'd', '--apply'])).toThrow(/--apply belongs/u);
    expect(parseArgs(['cleanup', '--apply'])).toEqual({ command: 'cleanup', apply: true });
  });

  it('prints the estimate without generating anything unless --apply is given', async () => {
    const { db, deps, guides, jobs, calls } = stub(3);
    const lines: string[] = [];
    const result = await runGuides(db, deps, { frozen: true, apply: false }, line => lines.push(line));
    expect(result.estimate).toMatchObject({ versions: 3, inputTokens: 3 * (Math.ceil(3506 / 3.5) + 420), outputTokens: 3 * 520 });
    expect(lines[0]).toMatch(/^z-ai\/glm-5.3-flash on inceptron\/fp8: 3 frozen snapshot versions without a guide: about \d+ input and 1560 output tokens at USD 0.1 input and 0.69 output per million tokens, estimated USD 0.00\d+; 0 texts cut/u);
    expect(calls()).toBe(0);
    expect(guides).toHaveLength(0);
    expect(jobs).toHaveLength(0);
  });

  it('refuses to start above the cap and records an applied run as one guide job row written as running', async () => {
    const capped = stub(3);
    await expect(runGuides(capped.db, capped.deps, { frozen: true, apply: true, maxUsd: 0.000001 }, () => {})).rejects.toThrow(/above the cap/u);
    expect(capped.calls()).toBe(0);

    const { db, deps, guides, jobs } = stub(3);
    const result = await runGuides(db, deps, { frozen: true, apply: true }, () => {});
    expect(result).toMatchObject({ written: 3, failed: 0 });
    expect(result.costUsd).toBeCloseTo(3 * (1500 * 0.1 + 500 * 0.69) / 1e6, 10);
    expect(guides).toHaveLength(3);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ stage: 'guide', status: 'succeeded', trigger: 'administrator', sourceId: 'snap', documentsCount: 3 });
    expect(String(jobs[0]!.claimedBy)).toMatch(/^cli:/u);
  });
});
