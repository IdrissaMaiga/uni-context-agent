import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

// Criterion K1 of the storage acceptance test: the backup and restore path, run on the KVM8 over
// SSH by deploy/restore-check.sh, which dumps the database, restores the dump into a scratch
// database in the same container, compares the vector rows and drops the scratch database again.

export interface RestoreCheck {
  dumpSeconds: number;
  restoreSeconds: number;
  dumpBytes: number;
  vectorRows: number;
  restoredVectorRows: number;
  vectorChecksumEqual: boolean;
  chunkRows: number;
  restoredChunkRows: number;
  hnswIndexRestored: boolean;
  // Memory of the database container: now, and the peak since it started (cgroup), in bytes
  memoryBytes: number;
  memoryPeakBytes: number;
  memoryLimitBytes: number;
}

// SERVER_HOST, SERVER_USER and SERVER_SSH_KEY from code/.env, which the configuration loader does not read
export function serverAddress(codeRoot: string): { host: string; user: string; key: string } {
  const file = join(codeRoot, '.env');
  const content = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const value = (name: string) => process.env[name] ?? new RegExp(`^${name}=(.+)$`, 'mu').exec(content)?.[1]?.trim();
  const host = value('SERVER_HOST');
  const user = value('SERVER_USER');
  const keySetting = value('SERVER_SSH_KEY');
  if (!host || !user || !keySetting) throw new Error('SERVER_HOST, SERVER_USER and SERVER_SSH_KEY must be set in code/.env for the backup check');
  return { host, user, key: isAbsolute(keySetting) ? keySetting : join(codeRoot, keySetting) };
}

export function runRestoreCheck(codeRoot: string, embeddingConfiguration: string): RestoreCheck {
  if (!/^[a-z0-9_]+$/u.test(embeddingConfiguration)) throw new Error(`"${embeddingConfiguration}" cannot name a vector table`);
  const { host, user, key } = serverAddress(codeRoot);
  const script = readFileSync(join(codeRoot, 'deploy', 'restore-check.sh'), 'utf8');
  const result = spawnSync('ssh', ['-i', key, '-o', 'BatchMode=yes', `${user}@${host}`, 'sh', '-s', '--', embeddingConfiguration], {
    input: script,
    encoding: 'utf8',
    timeout: 15 * 60 * 1000
  });
  if (result.status !== 0) throw new Error(`the restore check failed on the server (exit ${result.status}): ${result.stderr.trim()}`);
  const line = result.stdout.trim().split('\n').pop() ?? '';
  return JSON.parse(line) as RestoreCheck;
}
