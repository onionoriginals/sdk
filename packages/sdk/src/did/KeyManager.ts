import { DIDDocument, KeyPair, KeyType, KeyRecoveryCredential } from '../types/index.js';
import * as secp256k1 from '@noble/secp256k1';
import * as ed25519 from '@noble/ed25519';
import { p256 } from '@noble/curves/nist.js';
import { multikey, MultikeyType } from '../crypto/Multikey.js';
import { initNobleCrypto } from '../crypto/noble-init.js';

// secp256k1.getPublicKey (sync) is used below; explicit call, not a side-effect
// import, so bundlers can tree-shake with sideEffects: false.
initNobleCrypto();

function toMultikeyType(type: KeyType): MultikeyType {
        if (type === 'ES256K') return 'Secp256k1';
        if (type === 'Ed25519') return 'Ed25519';
        if (type === 'ES256') return 'P256';
        const _exhaustiveCheck: never = type;
        throw new Error(`Unsupported key type: ${String(_exhaustiveCheck)}`);
}

function fromMultikeyType(type: MultikeyType): KeyType {
        if (type === 'Secp256k1') return 'ES256K';
        if (type === 'Ed25519') return 'Ed25519';
        if (type === 'P256') return 'ES256';
        throw new Error('Unsupported key type');
}

type Relationship = NonNullable<DIDDocument['capabilityInvocation']>;

/**
 * After a rotation or recovery, no relationship array may reference a retired key. In capabilityInvocation
 * and capabilityDelegation, retired references are replaced by the new key; keyAgreement keeps
 * only entries that are not a retired key (a string reference or an embedded method with its id). A
 * relative reference ("#key-0") is compared against the DID it belongs to. Other entries are kept.
 */
function retireOldKeys(updated: DIDDocument, original: DIDDocument, retiredIds: string[], newKeyId: string): void {
	const absolute = (id: string) => (id.startsWith('#') ? `${original.id}${id}` : id);
	const retired = new Set(retiredIds.map(absolute));
	const isRetired = (entry: string | { id?: unknown }) =>
		typeof entry === 'string' ? retired.has(absolute(entry)) : typeof entry?.id === 'string' && retired.has(absolute(entry.id));
	const keep = (list: Relationship) => list.filter((entry) => !isRetired(entry as string | { id?: unknown }));
	for (const name of ['capabilityInvocation', 'capabilityDelegation'] as const) {
		const list = original[name];
		if (!list) continue;
		const kept = keep(list);
		// Only an array that referenced a retired key is re-pointed; one that never did is kept as it is.
		updated[name] = kept.length === list.length ? list
			: [...kept.filter((e) => !(typeof e === 'string' && absolute(e) === newKeyId)), newKeyId];
	}
	if (original.keyAgreement) {
		const kept = keep(original.keyAgreement);
		if (kept.length > 0) updated.keyAgreement = kept;
		else delete updated.keyAgreement;
	}
}

export class KeyManager {
	constructor() {
		// Noble crypto libraries are initialized via noble-init.ts (imported at SDK entry point)
		// No initialization needed here
	}
	async generateKeyPair(type: KeyType): Promise<KeyPair> {
                if (type === 'ES256K') {
                        const privateKeyBytes = secp256k1.utils.randomSecretKey();
                        const publicKeyBytes = secp256k1.getPublicKey(privateKeyBytes, true);
                        return {
                                privateKey: multikey.encodePrivateKey(privateKeyBytes, 'Secp256k1'),
                                publicKey: multikey.encodePublicKey(publicKeyBytes, 'Secp256k1')
                        };
                }

                if (type === 'Ed25519') {
                        const privateKeyBytes = ed25519.utils.randomSecretKey();
                        const ed25519Module = ed25519 as unknown as { getPublicKeyAsync: (privateKey: Uint8Array) => Promise<Uint8Array> };
                        const publicKeyBytes = await ed25519Module.getPublicKeyAsync(privateKeyBytes);
                        return {
                                privateKey: multikey.encodePrivateKey(privateKeyBytes, 'Ed25519'),
                                publicKey: multikey.encodePublicKey(publicKeyBytes, 'Ed25519')
                        };
                }

                if (type === 'ES256') {
                        const privateKeyBytes = p256.utils.randomSecretKey();
                        const publicKeyBytes = p256.getPublicKey(privateKeyBytes, true);
                        return {
                                privateKey: multikey.encodePrivateKey(privateKeyBytes, 'P256'),
                                publicKey: multikey.encodePublicKey(publicKeyBytes, 'P256')
                        };
                }

		const _exhaustiveCheck: never = type;
		throw new Error(`Unsupported key type: ${String(_exhaustiveCheck)}`);
        }

	rotateKeys(didDoc: DIDDocument, newKeyPair: KeyPair): DIDDocument {
		const multikeyContext = 'https://w3id.org/security/multikey/v1';
		const securityContext = 'https://w3id.org/security/v1';
		
		// Ensure required contexts are present
		const updatedContext = [...didDoc['@context']];
		if (!updatedContext.includes(multikeyContext)) {
			updatedContext.push(multikeyContext);
		}
		if (!updatedContext.includes(securityContext)) {
			updatedContext.push(securityContext);
		}

		// Generate new key ID
		const existingKeys = didDoc.verificationMethod || [];
		const keyIndex = existingKeys.length;
		const newKeyId = `${didDoc.id}#keys-${keyIndex}`;
		
		// Mark all existing verification methods as revoked with current timestamp
		const revokedTimestamp = new Date().toISOString();
		const revokedVerificationMethods = existingKeys.map(vm => ({
			...vm,
			revoked: revokedTimestamp
		}));

		// Create new verification method
		const newVerificationMethod = {
			id: newKeyId,
			type: 'Multikey',
			controller: didDoc.id,
			publicKeyMultibase: newKeyPair.publicKey
		};

		// Update authentication and assertionMethod arrays to reference only the new key
		const newKeyReference = newKeyId;
		
		const updated: DIDDocument = {
			...didDoc,
			'@context': updatedContext,
			verificationMethod: [...revokedVerificationMethods, newVerificationMethod],
			authentication: [newKeyReference],
			assertionMethod: [newKeyReference]
		};

		// No relationship may still reference a revoked key: capabilities move to the new key, and old
		// key agreement entries are dropped. The revoked methods stay in verificationMethod, annotated.
		retireOldKeys(updated, didDoc, existingKeys.map(vm => vm.id), newKeyReference);
		if (didDoc.service) {
			updated.service = didDoc.service;
		}

		return updated;
	}

	async recoverFromCompromise(didDoc: DIDDocument): Promise<{ 
		didDocument: DIDDocument; 
		recoveryCredential: KeyRecoveryCredential;
		newKeyPair: KeyPair;
	}> {
		// Determine key type from existing verification methods or default to Ed25519
		let keyType: KeyType = 'Ed25519';
		if (didDoc.verificationMethod && didDoc.verificationMethod.length > 0) {
			try {
				const firstKey = didDoc.verificationMethod[0];
				const decoded = multikey.decodePublicKey(firstKey.publicKeyMultibase);
				keyType = fromMultikeyType(decoded.type);
			} catch (_e) {
				// If decoding fails, use default Ed25519
			}
		}

		// Generate new key pair
		const newKeyPair = await this.generateKeyPair(keyType);

		// Ensure required contexts
		const multikeyContext = 'https://w3id.org/security/multikey/v1';
		const securityContext = 'https://w3id.org/security/v1';
		const credentialsContext = 'https://www.w3.org/ns/credentials/v2';
		
		const updatedContext = [...didDoc['@context']];
		if (!updatedContext.includes(multikeyContext)) {
			updatedContext.push(multikeyContext);
		}
		if (!updatedContext.includes(securityContext)) {
			updatedContext.push(securityContext);
		}

		// Mark all existing verification methods as compromised
		const compromisedTimestamp = new Date().toISOString();
		const existingKeys = didDoc.verificationMethod || [];
		const compromisedVerificationMethods = existingKeys.map(vm => ({
			...vm,
			compromised: compromisedTimestamp
		}));

		// Collect IDs of compromised keys
		const previousVerificationMethodIds = existingKeys.map(vm => vm.id);

		// Generate new key ID
		const keyIndex = existingKeys.length;
		const newKeyId = `${didDoc.id}#keys-${keyIndex}`;

		// Create new verification method
		const newVerificationMethod = {
			id: newKeyId,
			type: 'Multikey',
			controller: didDoc.id,
			publicKeyMultibase: newKeyPair.publicKey
		};

		// Update DID document
		const updatedDidDocument: DIDDocument = {
			...didDoc,
			'@context': updatedContext,
			verificationMethod: [...compromisedVerificationMethods, newVerificationMethod],
			authentication: [newKeyId],
			assertionMethod: [newKeyId]
		};

		// No relationship may still reference a compromised key (see rotateKeys).
		retireOldKeys(updatedDidDocument, didDoc, previousVerificationMethodIds, newKeyId);
		if (didDoc.service) {
			updatedDidDocument.service = didDoc.service;
		}

		// Create recovery credential
		const recoveryCredential: KeyRecoveryCredential = {
			'@context': [credentialsContext, securityContext],
			type: ['VerifiableCredential', 'KeyRecoveryCredential'],
			issuer: didDoc.id,
			validFrom: compromisedTimestamp,
			credentialSubject: {
				id: didDoc.id,
				recoveredAt: compromisedTimestamp,
				recoveryReason: 'key_compromise',
				previousVerificationMethods: previousVerificationMethodIds,
				newVerificationMethod: newKeyId
			}
		};

		return { didDocument: updatedDidDocument, recoveryCredential, newKeyPair };
	}

        encodePublicKeyMultibase(publicKey: Uint8Array, type: KeyType): string {
                const mkType = toMultikeyType(type);
                return multikey.encodePublicKey(publicKey, mkType);
        }

        decodePublicKeyMultibase(encoded: string): { key: Uint8Array; type: KeyType } {
                if (!encoded || typeof encoded !== 'string') {
                        throw new Error('Invalid multibase string');
                }
                try {
                        const decoded = multikey.decodePublicKey(encoded);
                        return { key: decoded.key, type: fromMultikeyType(decoded.type) };
                } catch {
                        throw new Error('Invalid multibase string');
                }
        }
}


