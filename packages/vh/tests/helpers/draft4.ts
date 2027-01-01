/**
 * Identities, logs and Bitcoin evidence for the draft 4 tests. Signing here is
 * done by hand, so that a test can also make what `signEntry` refuses to.
 */
import { localSigner } from "../../src/crypto/index.js";
import { digestOf, fillScid, keyFromSeed, METHOD, multikeyOf, parseEntry, proofValueOf, signedBytes, writeCbor, type AuthorKey, type BitcoinEvidence, type Inscription, type OriginalEntry } from "../../src/draft4/index.js";
import type { JsonObject, JsonValue } from "../../src/json/index.js";
import { appendEntry, createLog, SCID_PLACEHOLDER, serializeLog, signWith, vhHash, type LogEntry } from "../../src/log/index.js";

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const at = (second: number): string => new Date(Date.UTC(2026, 0, 1) + second * 1000).toISOString();
let seeds = 0;
const seed = (): Uint8Array => new Uint8Array(32).map((_, i) => (i < 4 ? (++seeds + i * 7) & 255 : i));

/** A did:webvh identity with one key of each kind. `add` gives it a new version. */
export class Website {
  entries: LogEntry[] = [];
  keys: [AuthorKey, AuthorKey];
  private readonly control = localSigner("Ed25519", seed());

  private constructor() {
    this.keys = [keyFromSeed("", "eddsa-jcs-2022", seed()), keyFromSeed("", "mldsa44-jcs-2024", seed())];
  }

  static async at(domain: string, names = ["ed", "pq"]): Promise<Website> {
    const site = new Website();
    const key = site.control.publicKeyMultibase;
    const id = `did:webvh:${SCID_PLACEHOLDER}:${domain}`;
    const verificationMethod = site.keys.map(({ suite, publicKey }, i) => ({ id: `${id}#${names[i]}`, type: "Multikey", controller: id, publicKeyMultibase: multikeyOf(suite, publicKey!) }));
    const state: JsonObject = { "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"], id, verificationMethod, assertionMethod: verificationMethod.map((m) => m.id) };
    site.entries.push(await createLog({ versionTime: "2025-06-01T00:00:00Z", parameters: { method: "did:webvh:1.0", scid: SCID_PLACEHOLDER, updateKeys: [key] }, state, sign: site.sign }));
    for (const [i, name] of names.entries()) site.keys[i].id = `${site.did}#${name}`;
    return site;
  }

  private get sign() {
    return signWith(this.control, { cryptosuite: "eddsa-jcs-2022", verificationMethod: `did:key:${this.control.publicKeyMultibase}#${this.control.publicKeyMultibase}` });
  }

  get did(): string {
    return (this.entries[0].state as JsonObject).id as string;
  }

  get versionId(): string {
    return this.entries[this.entries.length - 1].versionId;
  }

  /** A new version. With no change it says the same as the one before. */
  async add(change: (document: JsonObject) => void = () => {}): Promise<void> {
    const last = this.entries[this.entries.length - 1];
    const state = structuredClone(last.state) as JsonObject;
    change(state);
    this.entries.push(await appendEntry(last, { versionTime: new Date(Date.parse(last.versionTime) + 1000).toISOString().replace(".000", ""), parameters: {}, state, sign: this.sign }));
  }

  get log(): Uint8Array {
    return utf8(serializeLog(this.entries));
  }
}

/** Sign an entry without any check. */
export async function signRaw(body: JsonObject, keys: readonly AuthorKey[]): Promise<JsonObject> {
  const proof: JsonObject[] = [];
  for (const { id, suite, sign } of keys) {
    const start = { type: "DataIntegrityProof", cryptosuite: suite, verificationMethod: id, proofPurpose: "assertionMethod" } as const;
    proof.push({ ...start, proofValue: proofValueOf(suite, await sign(signedBytes(body, start))) });
  }
  return { ...body, proof };
}

/** An entry after `previous`, or the first one, with its time in the past. */
export async function entry(author: Website, previous: OriginalEntry | undefined, change: JsonObject = {}): Promise<OriginalEntry> {
  const file = utf8("Harbor");
  const resource = { mediaType: "text/plain", size: file.length, digest: digestOf(file) };
  const number = previous ? Number(previous.versionId.split("-")[0]) + 1 : 1;
  const state = { ...((previous?.state as unknown as JsonObject | undefined) ?? { id: `did:og:${SCID_PLACEHOLDER}`, name: "Harbor", resource }), author: { did: author.did, versionId: author.versionId }, ...change } as JsonObject;
  let body: JsonObject = { versionId: previous?.versionId ?? SCID_PLACEHOLDER, versionTime: at(number), parameters: previous ? {} : { method: METHOD, scid: SCID_PLACEHOLDER }, state };
  if (!previous) body = fillScid(body, vhHash(body));
  body.versionId = `${number}-${vhHash(body)}`;
  return (await signRaw(body, author.keys)) as unknown as OriginalEntry;
}

export const logOf = (entries: readonly (OriginalEntry | JsonValue)[]): Uint8Array => utf8(entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
export const copyOf = (value: OriginalEntry): JsonObject => parseEntry(JSON.stringify(value)) as JsonObject;

/** What Bitcoin holds: each log in one inscription, in this order. */
export function bitcoinWith(...claims: { sat: string; entries: readonly OriginalEntry[] }[]): BitcoinEvidence {
  const inscriptions = claims.map(({ sat, entries }, i): Inscription => ({
    sat,
    block: 900_000 + i,
    tx: 1,
    index: 0,
    metaprotocol: "og",
    contentType: null,
    metadata: writeCbor({ entries: entries as unknown as JsonObject[] }),
    body: null,
    others: [],
  }));
  return { tip: 900_100, index: "test", searched: true, unread: [], holders: {}, inscriptions };
}
