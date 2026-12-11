import { closeSync, existsSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Bm25IndexSchema, type Bm25Index } from './index.ts';

// Index files on the data volume (architecture.md, Sections 5.6 and 5.7): one per chunk
// configuration and generation, named bm25-<chunk configuration>-<generation>.idx, gzip-compressed
// JSON. A file is never written over: the writer fails if the generation exists, and the retrieval
// module loads the generation that ActiveConfiguration names.

export function indexFileName(chunkConfiguration: string, generation: number): string {
  if (!/^[\w.-]+$/u.test(chunkConfiguration)) throw new Error(`chunk configuration name "${chunkConfiguration}" cannot name a file`);
  return `bm25-${chunkConfiguration}-${generation}.idx`;
}

export function writeIndexFile(directory: string, index: Bm25Index): string {
  const path = join(directory, indexFileName(index.chunkConfiguration, index.generation));
  // 'wx' refuses an existing file, so a generation is written once
  const fd = openSync(path, 'wx');
  try {
    writeSync(fd, gzipSync(Buffer.from(JSON.stringify(index), 'utf8')));
  } finally {
    closeSync(fd);
  }
  return path;
}

export function readIndexFile(directory: string, chunkConfiguration: string, generation: number): Bm25Index {
  const path = join(directory, indexFileName(chunkConfiguration, generation));
  if (!existsSync(path)) throw new Error(`index file ${path} does not exist`);
  const index = Bm25IndexSchema.parse(JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')));
  if (index.chunkConfiguration !== chunkConfiguration || index.generation !== generation) {
    throw new Error(`${path} holds generation ${index.generation} of ${index.chunkConfiguration}`);
  }
  return index;
}

// The generations present for a chunk configuration, ascending
export function listGenerations(directory: string, chunkConfiguration: string): number[] {
  if (!existsSync(directory)) return [];
  const pattern = new RegExp(`^bm25-${chunkConfiguration.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)\\.idx$`, 'u');
  return readdirSync(directory)
    .map(name => pattern.exec(name)?.[1])
    .filter((generation): generation is string => generation !== undefined)
    .map(Number)
    .sort((x, y) => x - y);
}

// The generation number the indexer writes next
export function nextGeneration(directory: string, chunkConfiguration: string): number {
  const generations = listGenerations(directory, chunkConfiguration);
  return generations.length > 0 ? generations[generations.length - 1]! + 1 : 1;
}
