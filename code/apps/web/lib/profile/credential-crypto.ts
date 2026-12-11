import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { isScope, type Scope } from '@rag/profile';

// The kept credentials of a module (architecture.md, Section 8.2, the kept link of Thu 22 Oct 2026):
// the Neptun code, the password and the granted scopes, sealed with AES-256-GCM under a key derived
// from the server's signing secret with HKDF, so that no second secret has to be set on the server.
// A changed secret leaves the sealed text unreadable, which the handlers treat as credentials to be
// entered again. The sealed text is the base64url of nonce (12 bytes), tag (16 bytes) and
// ciphertext; the plaintext is the JSON of the record below. Nothing of it is ever logged.

export interface KeptCredentials {
  neptunCode: string;
  password: string;
  scopes: Scope[];
}

const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export function credentialKey(secret: Uint8Array | string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'rag-assistant', 'module-credentials', 32));
}

export function sealCredentials(key: Buffer, credentials: KeptCredentials): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url');
}

// Null when the text does not open under the key (tampered, truncated, or sealed under another
// secret) or does not hold a credential record
export function openCredentials(key: Buffer, sealed: string): KeptCredentials | null {
  try {
    const bytes = Buffer.from(sealed, 'base64url');
    if (bytes.length <= NONCE_BYTES + TAG_BYTES) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, NONCE_BYTES));
    decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
    const text = Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(text) as Partial<KeptCredentials>;
    if (typeof parsed.neptunCode !== 'string' || typeof parsed.password !== 'string' || !Array.isArray(parsed.scopes)) return null;
    return { neptunCode: parsed.neptunCode, password: parsed.password, scopes: parsed.scopes.filter(isScope) };
  } catch {
    return null;
  }
}
