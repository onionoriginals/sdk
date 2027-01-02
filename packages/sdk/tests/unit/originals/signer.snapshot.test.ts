/**
 * Security review (Subq Savant, finding 3): keySigner checks, shows and signs one frozen snapshot of
 * the request, so a caller that changes the request while `confirm` is awaited, or through a getter,
 * cannot change what is signed (P5.11).
 */
import { describe, expect, test } from "bun:test";
import { localSigner, proofHashData } from "@originals/vh/crypto";
import type { UnsignedEntry } from "@originals/vh/log";
import { MemoryStore, OriginalsSDK, describeEntry, keySigner, summarize, type SigningRequest } from "../../../src/originals/index.js";
import { Author, bytes, clock, seed } from "./helpers.js";

const KA = seed(31);

async function request() {
  const alice = await Author.create([{ fragment: "orig", secret: KA }]);
  const sdk = OriginalsSDK.create({ store: new MemoryStore(), authors: async (did) => (did === alice.did ? alice.evidence() : undefined), clock: clock() });
  const created = await sdk.create({ name: "Harbor at dawn", resource: { mediaType: "image/jpeg", bytes: bytes("harbor") }, author: alice.ref("orig"), signer: alice.signer("orig", KA) });
  if (created.kind !== "original") throw new Error("expected an Original");
  const draft = await sdk.prepareEdit(created.original.did, { parent: created.original.checkpoint, author: alice.ref("orig"), name: "Harbor at dusk" });
  const vm = alice.ref("orig").verificationMethod;
  const proofOptions = { type: "DataIntegrityProof" as const, cryptosuite: "eddsa-jcs-2022" as const, verificationMethod: vm, proofPurpose: "assertionMethod" };
  const entry = structuredClone(draft.entry) as UnsignedEntry;
  const summary = summarize(entry);
  return { vm, proofOptions: structuredClone(proofOptions), original: structuredClone(entry) as UnsignedEntry, req: { entry, proofOptions, summary, display: describeEntry(summary) } as SigningRequest };
}

/** The signature the key gives over exactly `entry` (Ed25519 is deterministic). */
const expected = (entry: UnsignedEntry, proofOptions: SigningRequest["proofOptions"]) =>
  localSigner("Ed25519", KA).sign(proofHashData(entry, proofOptions));

describe("keySigner signs a snapshot of the request (finding 3)", () => {
  test("a request changed while confirm is awaited: the signature covers the original entry", async () => {
    const { vm, proofOptions, original, req } = await request();
    const signer = keySigner({
      keyType: "Ed25519", secretKey: KA, verificationMethod: vm,
      confirm: async () => {
        (req.entry.state as unknown as { name: string }).name = "Something else entirely";
        (req.proofOptions as { proofPurpose: string }).proofPurpose = "authentication";
        return true;
      },
    });
    const signature = await signer.sign(req);
    expect(Buffer.from(signature)).toEqual(Buffer.from(await expected(original, proofOptions)));
    // The caller's object did change: the signature is over the snapshot, not over it.
    expect(Buffer.from(signature)).not.toEqual(Buffer.from(await expected(req.entry, req.proofOptions)));
  });

  test("a getter that returns different state on later reads cannot change what is signed", async () => {
    const { vm, proofOptions, original, req } = await request();
    const changed = { ...(original.state as object), name: "Changed by a getter" };
    let reads = 0;
    const tricky = { ...original } as Record<string, unknown>;
    Object.defineProperty(tricky, "state", { enumerable: true, get: () => (reads++ === 0 ? original.state : changed) });
    const signer = keySigner({ keyType: "Ed25519", secretKey: KA, verificationMethod: vm, confirm: () => true });
    const signature = await signer.sign({ ...req, entry: tricky as unknown as UnsignedEntry });
    expect(reads).toBe(1);
    expect(Buffer.from(signature)).toEqual(Buffer.from(await expected(original, proofOptions)));
  });
});
