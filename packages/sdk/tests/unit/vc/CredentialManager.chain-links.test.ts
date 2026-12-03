/**
 * Security review (Subq Savant, finding 1): verifyCredentialChain fails closed on a missing link.
 * Every credential after the first must name the one before it by id, hash or both, and every
 * field it names must match.
 */
import { describe, expect, test } from 'bun:test';
import { CredentialManager, type VerifiableCredential } from '../../../src/index';
import { DIDManager } from '../../../src/did/DIDManager';

const config: any = { network: 'regtest', defaultKeyType: 'Ed25519', enableLogging: false };

function manager(): CredentialManager {
  const cm = new CredentialManager(config, new DIDManager(config));
  // Signatures are not under test: every credential verifies on its own, so only link errors remain.
  (cm as unknown as { verifyCredential: () => Promise<boolean> }).verifyCredential = async () => true;
  return cm;
}

function credential(id: string, subject: Record<string, unknown> = {}): VerifiableCredential {
  return {
    '@context': ['https://www.w3.org/2018/credentials/v1'],
    type: ['VerifiableCredential'],
    id,
    issuer: 'did:example:issuer',
    issuanceDate: '2026-12-01T00:00:00Z',
    credentialSubject: { id: 'did:example:subject', ...subject },
  } as VerifiableCredential;
}

const hashOf = (cm: CredentialManager, vc: VerifiableCredential) =>
  (cm as unknown as { computeCredentialHash(v: VerifiableCredential): Promise<string> }).computeCredentialHash(vc);

describe('verifyCredentialChain: links are required (finding 1)', () => {
  test('a credential with no previousCredential is a missing link, not a valid chain', async () => {
    const cm = manager();
    const result = await cm.verifyCredentialChain([credential('urn:uuid:1'), credential('urn:uuid:2')]);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('missing link');
  });

  test('an empty previousCredential {} is a missing link', async () => {
    const cm = manager();
    const result = await cm.verifyCredentialChain([credential('urn:uuid:1'), credential('urn:uuid:2', { previousCredential: {} })]);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('missing link');
  });

  test('a link whose id or hash does not match the previous credential is broken', async () => {
    const cm = manager();
    const first = credential('urn:uuid:1');
    const wrongId = await cm.verifyCredentialChain([first, credential('urn:uuid:2', { previousCredential: { id: 'urn:uuid:other' } })]);
    expect(wrongId.valid).toBe(false);
    const rightIdWrongHash = await cm.verifyCredentialChain([first, credential('urn:uuid:2', { previousCredential: { id: 'urn:uuid:1', hash: 'not-the-hash' } })]);
    expect(rightIdWrongHash.valid).toBe(false);
  });

  test('a correct link by id, by hash, or by both still passes', async () => {
    const cm = manager();
    const first = credential('urn:uuid:1');
    const hash = await hashOf(cm, first);
    for (const link of [{ id: 'urn:uuid:1' }, { hash }, { id: 'urn:uuid:1', hash }]) {
      const result = await cm.verifyCredentialChain([first, credential('urn:uuid:2', { previousCredential: link })]);
      expect(result).toMatchObject({ valid: true, errors: [], chainLength: 2 });
    }
  });
});
