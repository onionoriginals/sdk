/**
 * Security review (Subq Savant, finding 2): after rotateKeys or recoverFromCompromise, no
 * relationship array may still reference a retired key. Capabilities move to the new key; key
 * agreement entries for the old key are dropped; unrelated entries stay.
 */
import { describe, expect, test } from 'bun:test';
import { KeyManager } from '../../../src/did/KeyManager';
import type { DIDDocument } from '../../../src/types';

const DID = 'did:peer:rotation-relationships';
const OLD = `${DID}#keys-0`;
const UNRELATED_AGREEMENT = `${DID}#x25519-other`;

async function document(km: KeyManager): Promise<DIDDocument> {
  const old = await km.generateKeyPair('Ed25519');
  return {
    '@context': ['https://www.w3.org/ns/did/v1'],
    id: DID,
    verificationMethod: [{ id: OLD, type: 'Multikey', controller: DID, publicKeyMultibase: old.publicKey }],
    authentication: [OLD],
    assertionMethod: [OLD],
    capabilityInvocation: ['#keys-0'],
    capabilityDelegation: [OLD],
    keyAgreement: [
      OLD,
      { id: OLD, type: 'Multikey', controller: DID, publicKeyMultibase: old.publicKey },
      UNRELATED_AGREEMENT,
    ],
  } as DIDDocument;
}

const RELATIONSHIPS = ['authentication', 'assertionMethod', 'capabilityInvocation', 'capabilityDelegation', 'keyAgreement'] as const;

function referencesOldKey(doc: DIDDocument): string[] {
  const hits: string[] = [];
  for (const name of RELATIONSHIPS) {
    for (const entry of (doc[name] ?? []) as Array<string | { id?: string }>) {
      const id = typeof entry === 'string' ? entry : entry.id;
      if (id === OLD || id === '#keys-0') hits.push(name);
    }
  }
  return hits;
}

function newKeyOf(doc: DIDDocument): string {
  return doc.verificationMethod!.find((vm) => !('revoked' in vm) && !('compromised' in vm))!.id;
}

describe('key rotation retires the old key from every relationship (finding 2)', () => {
  test('rotateKeys: no relationship references the old key; capabilities move to the new key', async () => {
    const km = new KeyManager();
    const rotated = await km.rotateKeys(await document(km), await km.generateKeyPair('Ed25519'));
    expect(referencesOldKey(rotated)).toEqual([]);
    const next = newKeyOf(rotated);
    expect(rotated.capabilityInvocation).toEqual([next]);
    expect(rotated.capabilityDelegation).toEqual([next]);
    expect(rotated.keyAgreement).toEqual([UNRELATED_AGREEMENT]);
    // The old method stays in verificationMethod, annotated as revoked.
    expect(rotated.verificationMethod!.find((vm) => vm.id === OLD)).toHaveProperty('revoked');
  });

  test('recoverFromCompromise: no relationship references the compromised key; capabilities move to the new key', async () => {
    const km = new KeyManager();
    const { didDocument } = await km.recoverFromCompromise(await document(km));
    expect(referencesOldKey(didDocument)).toEqual([]);
    const next = newKeyOf(didDocument);
    expect(didDocument.capabilityInvocation).toEqual([next]);
    expect(didDocument.capabilityDelegation).toEqual([next]);
    expect(didDocument.keyAgreement).toEqual([UNRELATED_AGREEMENT]);
    expect(didDocument.verificationMethod!.find((vm) => vm.id === OLD)).toHaveProperty('compromised');
  });

  test('a document without capability or key agreement arrays gains none', async () => {
    const km = new KeyManager();
    const { capabilityInvocation: _i, capabilityDelegation: _d, keyAgreement: _k, ...plain } = await document(km);
    const rotated = await km.rotateKeys(plain as DIDDocument, await km.generateKeyPair('Ed25519'));
    expect(rotated.capabilityInvocation).toBeUndefined();
    expect(rotated.capabilityDelegation).toBeUndefined();
    expect(rotated.keyAgreement).toBeUndefined();
  });
});
