import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { CSRF_COOKIE } from '../auth/cookies.ts';
import { checkCsrf, CSRF_FIELD, CSRF_HEADER, requestHost } from '../auth/csrf.ts';
import type { AccessClaims } from '../auth/tokens.ts';
import { deleteSource, type DeleteSourceOutcome, type SourceDeletionDependencies } from './source-deletion.ts';

// The deletion of a source: the version in If-Match, the read-only sources of the evaluation
// refused with 409, a running job refused, the stored files of the versions removed after the
// commit, and a form returned to the list or to the website the source was found on

const SOURCE = '0199d000-0000-7000-8000-00000000d001';
const WEBSITE = '0199d000-0000-7000-8000-00000000d0aa';
const VERSION_A = '0199d000-0000-7000-8000-00000000e001';
const VERSION_B = '0199d000-0000-7000-8000-00000000e002';
const ORIGIN = 'http://localhost:3000';
const TOKEN = 'csrf-token-of-this-browser';
const admin: AccessClaims = { sub: 'a1', sid: 's1', role: 'administrator' };

const csrfValid = (request: NextRequest, fields: Record<string, string>) =>
  checkCsrf({ cookie: request.cookies.get(CSRF_COOKIE)?.value, submitted: request.headers.get(CSRF_HEADER) ?? fields[CSRF_FIELD], origin: request.headers.get('origin'), host: requestHost(request.headers) });

function setup(outcome: DeleteSourceOutcome, claims: AccessClaims | null = admin) {
  const filesDir = mkdtempSync(join(tmpdir(), 'rag-delete-'));
  for (const version of [VERSION_A, VERSION_B]) {
    mkdirSync(join(filesDir, 'documents', version), { recursive: true });
    writeFileSync(join(filesDir, 'documents', version, 'original.pdf'), 'pdf');
  }
  const calls: Array<{ id: string; version: number; actor: string }> = [];
  const emptied = { count: 0 };
  const deps: SourceDeletionDependencies = {
    claims: async () => claims,
    csrfValid,
    sessionRole: async current => current.role,
    filesDir,
    deletion: {
      async deleteSource(id, expectedVersion, actorId) {
        calls.push({ id, version: expectedVersion, actor: actorId });
        return outcome;
      }
    },
    afterDeletion: () => void emptied.count++
  };
  return { deps, calls, filesDir, emptied };
}

const remove = (headers: Record<string, string> = { 'if-match': '"3"' }) =>
  new NextRequest(`${ORIGIN}/api/admin/sources/${SOURCE}`, { method: 'DELETE', headers: { origin: ORIGIN, host: 'localhost:3000', cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: TOKEN, ...headers } });

const form = (fields: Record<string, string>) =>
  new NextRequest(`${ORIGIN}/api/admin/sources/${SOURCE}/delete`, {
    method: 'POST',
    headers: { origin: ORIGIN, host: 'localhost:3000', cookie: `${CSRF_COOKIE}=${TOKEN}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ [CSRF_FIELD]: TOKEN, next: `/admin/sources/${SOURCE}`, ...fields }).toString()
  });

const deleted: DeleteSourceOutcome = { kind: 'deleted', scope: 'registry', documents: 1, versionIds: [VERSION_A, VERSION_B], jobId: 'job-1', parentId: null };

describe('DELETE /api/admin/sources/:id', () => {
  it('deletes against the version read, removes the stored files and names the index job', async () => {
    const { deps, calls, filesDir, emptied } = setup(deleted);
    const response = await deleteSource(remove(), SOURCE, deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: SOURCE, scope: 'registry', documents: 1, versions: 2, indexJobId: 'job-1' });
    expect(calls).toEqual([{ id: SOURCE, version: 3, actor: 'a1' }]);
    expect(existsSync(join(filesDir, 'documents', VERSION_A))).toBe(false);
    expect(existsSync(join(filesDir, 'documents', VERSION_B))).toBe(false);
    expect(emptied.count).toBe(1);
  });

  it('answers success when the files cannot be removed after the commit, leaving them to the weekly cleanup', async () => {
    const { deps, emptied } = setup(deleted);
    deps.removeFiles = () => {
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    };
    const response = await deleteSource(remove(), SOURCE, deps);
    expect(response.status).toBe(200);
    expect((await response.json()).deleted).toBe(SOURCE);
    expect(emptied.count).toBe(1);
  });

  it('refuses a source of the evaluation with 409 and keeps its files', async () => {
    const { deps, filesDir, emptied } = setup({ kind: 'protected' });
    const response = await deleteSource(remove(), SOURCE, deps);
    expect(response.status).toBe(409);
    expect((await response.json()).detail).toContain('evaluation');
    expect(existsSync(join(filesDir, 'documents', VERSION_A))).toBe(true);
    expect(emptied.count).toBe(0);
  });

  it('needs the version, and refuses a stale one, a running job, an unknown source and a malformed id', async () => {
    expect((await deleteSource(remove({}), SOURCE, setup(deleted).deps)).status).toBe(428);
    expect((await deleteSource(remove(), SOURCE, setup({ kind: 'stale', version: 4 }).deps)).status).toBe(412);
    expect((await deleteSource(remove(), SOURCE, setup({ kind: 'job_running', jobId: 'job-2' }).deps)).status).toBe(409);
    expect((await deleteSource(remove(), SOURCE, setup({ kind: 'not_found' }).deps)).status).toBe(404);
    expect((await deleteSource(remove(), 'not-a-uuid', setup(deleted).deps)).status).toBe(400);
  });

  it('is for administrators only and checks the CSRF token', async () => {
    expect((await deleteSource(remove(), SOURCE, setup(deleted, { ...admin, role: 'student' }).deps)).status).toBe(403);
    expect((await deleteSource(remove(), SOURCE, setup(deleted, null).deps)).status).toBe(401);
    const { deps, calls } = setup(deleted);
    expect((await deleteSource(remove({ 'if-match': '"3"', [CSRF_HEADER]: 'wrong' }), SOURCE, deps)).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('returns a form to the source list, or to the website a found source belonged to', async () => {
    const list = await deleteSource(form({ version: '3' }), SOURCE, setup(deleted).deps);
    expect(list.status).toBe(303);
    expect(list.headers.get('location')).toBe('/admin/sources?notice=source_deleted');
    const child = await deleteSource(form({ version: '3' }), SOURCE, setup({ ...deleted, scope: 'document', parentId: WEBSITE }).deps);
    expect(child.headers.get('location')).toBe(`/admin/sources/${WEBSITE}?notice=source_deleted`);
    const frozen = await deleteSource(form({ version: '3' }), SOURCE, setup({ kind: 'protected' }).deps);
    expect(frozen.headers.get('location')).toBe(`/admin/sources/${SOURCE}?error=delete_protected`);
  });
});
