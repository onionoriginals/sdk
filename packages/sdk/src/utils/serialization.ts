import { DIDDocument, VerifiableCredential } from '../types/index.js';
import { validateDIDDocument, validateCredential } from './validation.js';

type DocumentLoader = (url: string) => Promise<{
  documentUrl: string;
  document: unknown;
  contextUrl: string | null;
}>;

// Import context documents from src/contexts
import credentialsV1Context from '../contexts/credentials-v1.json' with { type: 'json' };
import credentialsV2Context from '../contexts/credentials-v2.json' with { type: 'json' };
import dataIntegrityV2Context from '../contexts/data-integrity-v2.json' with { type: 'json' };
import didsContext from '../contexts/dids.json' with { type: 'json' };
import ed255192020Context from '../contexts/ed255192020.json' with { type: 'json' };
import ordinalsContext from '../contexts/ordinals-plus.json' with { type: 'json' };
import originalsContext from '../contexts/originals.json' with { type: 'json' };

// Full context documents for proper canonicalization
export const PRELOADED_CONTEXTS: Record<string, unknown> = {
  // W3C and standard contexts
  'https://www.w3.org/2018/credentials/v1': credentialsV1Context,
  'https://www.w3.org/ns/credentials/v2': credentialsV2Context,
  'https://w3id.org/security/data-integrity/v2': dataIntegrityV2Context,
  'https://www.w3.org/ns/did/v1': didsContext,
  'https://w3id.org/security/suites/ed25519-2020/v1': ed255192020Context,

  // Custom contexts
  'https://ordinals.plus/vocab/v1': ordinalsContext,

  // Canonical Originals context, independent of the Bitcoin network.
  'https://originals.build/context': originalsContext,
};


const defaultDocumentLoader: DocumentLoader = (url: string) => {
  const preloaded = PRELOADED_CONTEXTS[url];
  if (preloaded) {
    return Promise.resolve({ documentUrl: url, document: preloaded, contextUrl: null });
  }
  return Promise.reject(new Error(`Document not found in PRELOADED_CONTEXTS: ${url}`));
};

export function serializeDIDDocument(didDoc: DIDDocument): string {
  // Serialize to JSON-LD with proper context
  return JSON.stringify(didDoc, null, 2);
}

export function deserializeDIDDocument(data: string): DIDDocument {
  // Parse from JSON-LD
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch (_error) {
    // The parse error quotes the caller's input, which may hold private claims;
    // keep it out of the thrown error.
    // eslint-disable-next-line preserve-caught-error
    throw new Error('Invalid DID Document JSON');
  }
  // Runtime structure validation: never trust a cast over untrusted
  // network/storage data. Reject anything that isn't a well-formed DID Document.
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    !validateDIDDocument(parsed as DIDDocument)
  ) {
    throw new Error('Invalid DID Document JSON');
  }
  return parsed as DIDDocument;
}

export function serializeCredential(vc: VerifiableCredential): string {
  // Serialize VC to JSON-LD
  return JSON.stringify(vc, null, 2);
}

export function deserializeCredential(data: string): VerifiableCredential {
  // Parse VC from JSON-LD
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch (_error) {
    // The parse error quotes the caller's input, which may hold private claims;
    // keep it out of the thrown error.
    // eslint-disable-next-line preserve-caught-error
    throw new Error('Invalid Verifiable Credential JSON');
  }
  // Runtime structure validation: never trust a cast over untrusted
  // network/storage data. Reject anything that isn't a well-formed credential.
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    !validateCredential(parsed as VerifiableCredential)
  ) {
    throw new Error('Invalid Verifiable Credential JSON');
  }
  return parsed as VerifiableCredential;
}

export async function canonicalizeDocument(
  doc: unknown,
  options: { documentLoader?: DocumentLoader } = {}
): Promise<string> {
  try {
    // jsonld is heavy and Node-leaning (it pulls in undici, which references
    // the bare `Buffer` global at module-evaluation time — see issue #838).
    // Load it only when a document is actually canonicalized, so importing
    // this module (and everything that re-exports it, incl. the SDK's main
    // entry) doesn't crash in a runtime without a global Buffer.
    interface JsonLdModule {
      canonize: (doc: unknown, options: Record<string, unknown>) => Promise<string>;
    }
    const jsonldTyped = ((await import('jsonld')).default as unknown) as JsonLdModule;
    const result = await jsonldTyped.canonize(doc, {
      algorithm: 'URDNA2015',
      format: 'application/n-quads',
      documentLoader: options.documentLoader ?? defaultDocumentLoader,
      useNative: false,
      rdfDirection: 'i18n-datatype',
      // Error on undefined terms instead of silently excluding them from the
      // canonical dataset used for signing/hashing (issue #167).
      safe: true
    });
    return result;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    // The canonicalizer's error object can carry the document being
    // canonicalized; keep only its message.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Failed to canonicalize document: ${message}`);
  }
}


