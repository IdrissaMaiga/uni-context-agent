import { describe, expect, it } from 'vitest';
import { parseArgs } from './cli.ts';

// The discover command of the worker's command line (architecture.md, Section 5.1, "Discovery")

describe('cli discover', () => {
  it('runs a queued run by its id or a new run of a topic', () => {
    expect(parseArgs(['discover', '--run', 'abc'])).toEqual({ command: 'discover', run: 'abc' });
    expect(parseArgs(['discover', '--topic', 'vizsgaszabályzat', '--include-rejected', '--max-pages', '120'])).toEqual({ command: 'discover', topic: 'vizsgaszabályzat', includeRejected: true, maxPages: 120 });
  });

  it('needs exactly one of --run and --topic, a page budget within the cap, and keeps its options to itself', () => {
    expect(() => parseArgs(['discover'])).toThrow(/--run <id> or --topic/u);
    expect(() => parseArgs(['discover', '--run', 'a', '--topic', 'b'])).toThrow(/--run <id> or --topic/u);
    expect(() => parseArgs(['discover', '--topic', 'x', '--max-pages', '301'])).toThrow(/--max-pages/u);
    expect(() => parseArgs(['discover', '--topic', 'x'.repeat(201)])).toThrow(/200 characters/u);
    expect(() => parseArgs(['fetch', '--topic', 'x'])).toThrow(/belong to the discover command/u);
  });
});

// The activate command (architecture.md, Sections 5.7 and 10.3)
describe('cli activate', () => {
  it('takes the chunk configuration, and optionally the embedding configuration and the generation', () => {
    expect(parseArgs(['activate', '--configuration', 'fixed-256-64'])).toEqual({ command: 'activate', configuration: 'fixed-256-64' });
    expect(parseArgs(['activate', '--configuration', 'fixed-256-64', '--embedding', 'bge_m3', '--generation', '4'])).toEqual({ command: 'activate', configuration: 'fixed-256-64', embedding: 'bge_m3', generation: 4 });
    expect(() => parseArgs(['activate'])).toThrow(/--configuration/u);
    expect(() => parseArgs(['activate', '--configuration', 'x', '--generation', '0'])).toThrow(/positive integer/u);
    expect(() => parseArgs(['activate', '--configuration', 'x', '--chunk', 'y'])).toThrow(/no --chunk/u);
    expect(() => parseArgs(['fetch', '--configuration', 'x'])).toThrow(/belong to the activate command/u);
  });
});
