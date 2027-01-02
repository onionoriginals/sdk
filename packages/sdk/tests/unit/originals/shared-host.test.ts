/**
 * Shared-host saves, client side (P6.4, P6.7, P6.8). The host here is a small
 * in-memory stand-in that applies P6.7's acceptance order; the real route and
 * durable store live in packages/host (@originals/host) and are exercised by
 * its tests and the landing's shared-host tests.
 * Rows cited are the section 12 matrix rows 131-137 (spec a432aa67).
 */
import { describe, expect, test } from "bun:test";
import { OriginalsError } from "@originals/vh";
import { parseJson } from "@originals/vh/json";
import { resourceDigest } from "@originals/vh/originals";
import { readEvidence, readZip } from "../../../src/originals/index.js";
import {
  MemoryStore,
  OriginalsSDK,
  type HostAnswer,
  type SharedHost,
  type SigningRequest,
  type Submission,
  type StoredPending,
} from "../../../src/originals/index.js";
import { Author, bytes, clock, seed } from "./helpers.js";

const KEY = seed(21);
const B1 = bytes("harbor at dawn, first crop");
const MINE = bytes("harbor at dawn, device B's crop");
const THEIRS = bytes("harbor at dawn, device A's crop");

/** One accepted log per Original; byte-identical retries first, then exact parent (P6.7). */
class FakeHost implements SharedHost {
  readonly submissions: Submission[] = [];
  constructor(private readonly source: OriginalsSDK, public lines: string[]) {}

  submit(s: Submission): Promise<HostAnswer> {
    this.submissions.push(s);
    const head = (this.lines[this.lines.length - 1] ? (parseJson(this.lines[this.lines.length - 1]) as { versionId: string }).versionId : "");
    const entry = parseJson(s.entry) as { versionId: string };
    if (this.lines.includes(s.entry)) return Promise.resolve({ status: "already-accepted", checkpoint: entry.versionId, head });
    const n = Number(entry.versionId.split("-")[0]);
    if (n !== this.lines.length + 1) return Promise.resolve({ status: "stale-parent", head });
    this.lines.push(s.entry);
    return Promise.resolve({ status: "accepted", checkpoint: entry.versionId, head: entry.versionId });
  }

  async accepted(): Promise<ReturnType<typeof readEvidence>> {
    // The source device's package carries the evidence; the log is the host's.
    const did = (parseJson(this.lines[0]) as { state: { id: string } }).state.id;
    const contents = readEvidence((await this.source.package(did)).bytes);
    const head = (parseJson(this.lines[this.lines.length - 1]) as { versionId: string }).versionId;
    return { ...contents, log: `${this.lines.join("\n")}\n`, manifest: { ...contents.manifest, checkpoint: head, head } };
  }
}

test("historical authority refusal becomes durable before pending cleanup; transient failures remain pending", async () => {
  class InterruptCleanup extends MemoryStore {
    failCleanup = true;
    override putPending(did: string, pending: StoredPending | null): Promise<void> {
      return pending === null && this.failCleanup ? Promise.reject(new Error("interrupted pending cleanup")) : super.putPending(did, pending);
    }
  }
  const store = new InterruptCleanup();
  const { author, signer, b, did, parent, host } = await twoDevices(store);
  const mine = await b.sign(await b.prepareEdit(did, { parent, name: "Harbor, revised", author }), signer);
  const reason = "key-removed-since";
  const historical: SharedHost = {
    accepted: () => host.accepted(),
    async submit() { return { status: "historical-authority", head: parent, reason }; },
  };
  const unavailable: SharedHost = {
    accepted: () => host.accepted(),
    async submit() { throw new Error("transport unavailable"); },
  };
  await expect(b.submit(mine, unavailable)).rejects.toThrow("transport unavailable");
  expect((await b.pending(did))?.line).toBe(mine.line);
  expect(await b.refused(did)).toHaveLength(0);
  await expect(b.submit(mine, historical)).rejects.toThrow("interrupted pending cleanup");
  // A fresh SDK sees persisted refusal even if power failed before pending cleanup.
  const restarted = OriginalsSDK.create({ store });
  expect((await store.getPending(did))?.entry).toBe(mine.line);
  expect(await restarted.pending(did)).toBeUndefined();
  expect((await restarted.refused(did))[0]).toMatchObject({ line: mine.line, historicalAuthorityReason: reason, hostHead: parent });
  await rejects(restarted.submit(mine, historical), "unauthorized-key", "CANDIDATE_REFUSED");
});

async function rejects(promise: Promise<unknown>, category: string, code?: string) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, "expected a rejection").toBeInstanceOf(OriginalsError);
  expect((caught as OriginalsError).category).toBe(category as never);
  if (code) expect((caught as OriginalsError).code).toBe(code);
}

/** Two devices of one author with the same Original at the same checkpoint, and a host holding it. */
async function twoDevices(storeB = new MemoryStore()) {
  const alice = await Author.create([{ fragment: "orig", secret: KEY }]);
  const author = alice.ref("orig");
  const signer = alice.signer("orig", KEY);
  const a = OriginalsSDK.create({ store: new MemoryStore(), authors: [alice.evidence()], clock: clock() });
  const b = OriginalsSDK.create({ store: storeB, authors: [alice.evidence()], clock: clock(Date.parse("2026-10-18T12:00:00.100Z")) });
  const created = await a.create({ name: "Harbor at dawn", resource: { mediaType: "image/jpeg", bytes: B1 }, author, signer });
  if (created.kind !== "original") throw new Error("expected an Original");
  await b.import((await a.package(created.original.did)).bytes);
  const did = created.original.did;
  const parent = created.original.checkpoint;
  const store = (await a.package(did)).bytes;
  const host = new FakeHost(a, readEvidence(store).log.trimEnd().split("\n"));
  return { alice, author, signer, a, b, storeB, did, parent, host };
}

/** Device A saves first; device B's save from the same parent is refused. */
async function refusedOnB() {
  const env = await twoDevices();
  const { a, b, did, parent, author, signer, host } = env;
  const theirs = await a.submit(await a.sign(await a.prepareEdit(did, { parent, resource: { bytes: THEIRS }, author }), signer), host);
  const mine = await b.sign(await b.prepareEdit(did, { parent, resource: { bytes: MINE }, author }), signer);
  const refused = await b.submit(mine, host);
  return { ...env, theirs, mine, refused };
}

describe("shared-host saves (P6.7, P6.8)", () => {
  test("a signed candidate is verified against the exact parent and is not history until the host accepts it (P6.1, P6.4)", async () => {
    const { a, did, parent, author, signer, host } = await twoDevices();
    const candidate = await a.sign(await a.prepareEdit(did, { parent, resource: { bytes: THEIRS }, author }), signer);
    expect(candidate.kind).toBe("candidate");
    expect(candidate.parent).toBe(parent);
    expect(candidate.line).toBe(JSON.stringify(candidate.entry));
    expect((await a.get(did)).checkpoint).toBe(parent);
    const result = await a.submit(candidate, host);
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") return;
    expect(result.checkpoint).toBe(candidate.versionId);
    expect(result.behind).toBe(false);
    expect(result.original.checkpoint).toBe(candidate.versionId);
    // The submission carries the exact signed line, the new bytes and the signer's DID history.
    const sent = host.submissions[0];
    expect(sent.entry).toBe(candidate.line);
    expect(Object.keys(sent.resources)).toEqual([resourceDigest(THEIRS)]);
    expect(sent.identities.map((i) => i.did)).toEqual([author.did]);
  });

  test("C12-125: a stale-parent answer keeps the draft and the refused candidate, labelled refused; local history does not advance (P6.8)", async () => {
    const { b, did, parent, mine, refused } = await refusedOnB();
    expect(refused.status).toBe("stale-parent");
    if (refused.status !== "stale-parent") return;
    expect(refused.hostHead).not.toBe(parent);
    expect(refused.refused.label).toBe("refused");
    expect(refused.refused.versionId).toBe(mine.versionId);
    expect(refused.refused.entry).toEqual(mine.entry);
    expect(refused.refused.draft.signed).toBe(false);
    expect(refused.refused.draft.entry.versionId).toBe(mine.versionId);
    expect(refused.refused.draft.bytes.get(resourceDigest(MINE))).toEqual(MINE);
    const kept = await b.refused(did);
    expect(kept.map((r) => [r.label, r.versionId, r.hostHead])).toEqual([["refused", mine.versionId, refused.hostHead]]);
    // Local history stays at the parent; nothing the SDK packages carries the refused entry.
    expect((await b.get(did)).checkpoint).toBe(parent);
    const pkg = await b.package(did);
    const log = new TextDecoder().decode(readZip(pkg.bytes).get("asset/did.jsonl"));
    expect(log).not.toContain(mine.versionId);
    expect([...readZip(pkg.bytes).keys()]).not.toContain(`resources/${resourceDigest(MINE)}`);
  });

  test("C12-125: the refused candidate is never submitted again, committed or re-signed as history (P6.8)", async () => {
    const { b, did, mine, signer, host, refused } = await refusedOnB();
    if (refused.status !== "stale-parent") throw new Error("expected a refusal");
    const before = host.submissions.length;
    await rejects(b.submit(mine, host), "stale-parent", "CANDIDATE_REFUSED");
    await rejects(b.commit(refused.refused.draft, signer), "stale-parent", "CANDIDATE_REFUSED");
    await rejects(b.sign(refused.refused.draft, signer), "stale-parent", "CANDIDATE_REFUSED");
    expect(host.submissions.length).toBe(before);
    expect((await b.refused(did)).length).toBe(1);
  });

  test("C12-126: reconcile fetches the new head, shows the signer the change from it, and the reconciled candidate is accepted (P6.8, P5.11)", async () => {
    const { b, did, author, signer, host, refused, theirs } = await refusedOnB();
    if (refused.status !== "stale-parent" || theirs.status !== "accepted") throw new Error("expected one acceptance and one refusal");
    const requests: SigningRequest[] = [];
    const watching = { ...signer, sign: (r: SigningRequest) => (requests.push(r), signer.sign(r)) };
    const result = await b.reconcile(did, {
      host,
      refused: refused.refused.versionId,
      author,
      signer: watching,
      change: ({ head, refused: kept }) => {
        expect(head.checkpoint).toBe(theirs.checkpoint);
        return { resource: { bytes: kept!.draft.bytes.get(resourceDigest(MINE))! } };
      },
    });
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") return;
    // Signed against the new head, and the signer was shown the change from it.
    expect(requests).toHaveLength(1);
    expect(requests[0].summary.changes).toEqual([{ from: resourceDigest(THEIRS), to: resourceDigest(MINE) }]);
    expect(result.original.checkpoint).toBe(host.lines.length === 3 ? (parseJson(host.lines[2]) as { versionId: string }).versionId : "");
    expect(result.original.report.history.entries).toBe(3);
    // The refused candidate is kept, labelled with the entry that carried its change; it is still never history (P6.8).
    const kept = await b.refused(did);
    expect(kept.map((r) => [r.label, r.reconciledAs])).toEqual([["refused", result.original.checkpoint]]);
    await rejects(b.sign(kept[0].draft, signer), "stale-parent", "CANDIDATE_REFUSED");
  });

  test("C12-126: reconcile never merges or signs on its own (P6.8)", async () => {
    const { b, did, author, signer, host, refused } = await refusedOnB();
    if (refused.status !== "stale-parent") throw new Error("expected a refusal");
    await rejects(b.reconcile(did, { host, author, signer, change: undefined as never }), "invalid-evidence", "RECONCILE_CHANGE_REQUIRED");
    await rejects(b.reconcile(did, { host, author, signer: undefined as never, change: { name: "x" } }), "unauthorized-key", "SIGNER_REQUIRED");
    const refusing = { ...signer, sign: () => Promise.reject(new Error("the signer declined")) };
    let caught: unknown;
    try {
      await b.reconcile(did, { host, author, signer: refusing, change: { name: "Harbor, reconciled" } });
    } catch (error) {
      caught = error;
    }
    expect(String(caught)).toContain("declined");
    // The host's head was fetched (it extends local history), nothing else was committed or sent.
    expect(host.lines.length).toBe(2);
    expect((await b.refused(did)).length).toBe(1);
    await rejects(b.reconcile(did, { host, refused: "9-unknown", author, signer, change: { name: "x" } }), "invalid-evidence", "REFUSED_NOT_FOUND");
  });

  test("C12-128: a retry after a lost acknowledgement returns the existing checkpoint and the current head; no second append (P6.4, P6.7)", async () => {
    const { a, b, did, parent, author, signer, host } = await twoDevices();
    const candidate = await b.sign(await b.prepareEdit(did, { parent, resource: { bytes: MINE }, author }), signer);
    // The host accepts, but the answer never reaches device B.
    await host.submit({ original: did, entry: candidate.line, resources: {}, identities: [] });
    expect((await b.get(did)).checkpoint).toBe(parent);
    // Device A syncs and saves on top, moving the head on.
    await a.sync(did, host);
    const later = await a.submit(await a.sign(await a.prepareEdit(did, { parent: candidate.versionId, name: "Harbor at noon", author }), signer), host);
    if (later.status !== "accepted") throw new Error("expected acceptance");
    const retry = await b.submit(candidate, host);
    expect(retry.status).toBe("already-accepted");
    if (retry.status !== "already-accepted") return;
    expect(retry.checkpoint).toBe(candidate.versionId);
    expect(retry.hostHead).toBe(later.checkpoint);
    expect(retry.behind).toBe(true);
    expect(retry.original.checkpoint).toBe(candidate.versionId);
    expect(host.lines.length).toBe(3);
    expect(await b.refused(did)).toEqual([]);
    // Retrying once more locally is still the same answer.
    expect((await b.submit(candidate, host)).status).toBe("already-accepted");
  });

  test("sync keeps a host branch that diverges from local history as a fork, never replacing it (P6.6)", async () => {
    const { b, did, parent, author, signer, host, refused } = await refusedOnB();
    if (refused.status !== "stale-parent") throw new Error("expected a refusal");
    // Device B commits locally anyway (a different edit), so its history diverges from the host's.
    await b.edit(did, { parent, name: "Harbor, local only", author, signer });
    const synced = await b.sync(did, host);
    expect(synced.status).toBe("conflict");
    expect(synced.original.report.fork).not.toBeNull();
    expect(synced.original.current).toBe(false);
    await rejects(b.reconcile(did, { host, author, signer, change: { name: "x" } }), "fork", "HOST_DIVERGES");
  });

  test("a host answer that does not name the candidate is refused, and nothing is committed", async () => {
    const { b, did, parent, author, signer } = await twoDevices();
    const candidate = await b.sign(await b.prepareEdit(did, { parent, name: "x", author }), signer);
    const liar: SharedHost = { submit: () => Promise.resolve({ status: "accepted", checkpoint: "2-other", head: "2-other" }), accepted: () => Promise.reject(new Error("unused")) };
    await rejects(b.submit(candidate, liar), "invalid-evidence", "HOST_ANSWER_INVALID");
    const odd: SharedHost = { submit: () => Promise.resolve({ status: "weird" } as never), accepted: () => Promise.reject(new Error("unused")) };
    await rejects(b.submit(candidate, odd), "invalid-evidence", "HOST_ANSWER_INVALID");
    expect((await b.get(did)).checkpoint).toBe(parent);
  });

  test("a candidate whose parent is no longer the local head is a conflict before anything is sent (P6.4)", async () => {
    const { b, did, parent, author, signer, host } = await twoDevices();
    const candidate = await b.sign(await b.prepareEdit(did, { parent, name: "one", author }), signer);
    await b.edit(did, { parent, name: "two", author, signer });
    await rejects(b.submit(candidate, host), "stale-parent", "STALE_PARENT");
    expect(host.submissions).toHaveLength(0);
  });
});

describe("review of the shared-host PR (C3, P2, committed candidates)", () => {
  /** B's candidate refused by the host after A saved first. */
  async function refusedOnB() {
    const env = await twoDevices();
    const theirs = await env.a.sign(await env.a.prepareEdit(env.did, { parent: env.parent, resource: { bytes: THEIRS }, author: env.author }), env.signer);
    expect((await env.a.submit(theirs, env.host)).status).toBe("accepted");
    const mine = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, resource: { bytes: MINE }, author: env.author }), env.signer);
    expect((await env.b.submit(mine, env.host)).status).toBe("stale-parent");
    return { ...env, theirs, mine };
  }

  test("C12-129: a package carrying a refused candidate is kept as a branch, never committed as history (P6.8)", async () => {
    const env = await refusedOnB();
    // B's other device packages the refused branch: B's committed log plus the refused entry.
    const pkg = readEvidence((await env.b.package(env.did)).bytes);
    const log = `${pkg.log}${env.mine.line}\n`;
    const contents = { ...pkg, log, manifest: { ...pkg.manifest, checkpoint: env.mine.versionId, head: env.mine.versionId }, bytes: { ...pkg.bytes, [resourceDigest(MINE)]: MINE } };
    const { writeEvidence } = await import("../../../src/originals/index.js");
    const imported = await env.b.import(writeEvidence(contents));
    expect(imported.status).toBe("conflict");
    expect((await env.b.get(env.did)).checkpoint).toBe(env.parent);
    expect(new TextDecoder().decode((await env.b.package(env.did)).bytes)).not.toContain(env.mine.versionId);
    expect((await env.b.refused(env.did)).map((r) => r.versionId)).toEqual([env.mine.versionId]);
  });

  test("C12-128: a candidate is kept as pending before it is sent, so a lost acknowledgement is retried byte-identical (P6.4)", async () => {
    const env = await twoDevices();
    const candidate = await env.a.sign(await env.a.prepareEdit(env.did, { parent: env.parent, resource: { bytes: THEIRS }, author: env.author }), env.signer);
    // The host accepts, but the acknowledgement is lost.
    const lossy: SharedHost = { submit: async (s) => { await env.host.submit(s); throw new Error("connection reset"); }, accepted: () => env.host.accepted() };
    await expect(env.a.submit(candidate, lossy)).rejects.toThrow("connection reset");
    const pending = await env.a.pending(env.did);
    expect(pending?.line).toBe(candidate.line);
    expect(pending?.bytes.get(resourceDigest(THEIRS))).toEqual(THEIRS);
    // A fresh SDK on the same store (after a crash) retries the same bytes; the host recognises them.
    const retried = await env.a.submit(pending!, env.host);
    expect(retried.status).toBe("already-accepted");
    expect((await env.a.get(env.did)).checkpoint).toBe(candidate.versionId);
    expect(await env.a.pending(env.did)).toBeUndefined();
    expect(env.host.lines.filter((l) => l === candidate.line)).toHaveLength(1);
  });

  test("a candidate already committed locally that the host refuses is a fork with the host, not a refused candidate (P6.6, P6.8)", async () => {
    const env = await twoDevices();
    const theirs = await env.a.sign(await env.a.prepareEdit(env.did, { parent: env.parent, resource: { bytes: THEIRS }, author: env.author }), env.signer);
    expect((await env.a.submit(theirs, env.host)).status).toBe("accepted");
    // B commits its own change locally first, then shares that same entry.
    const mine = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, resource: { bytes: MINE }, author: env.author }), env.signer);
    const draft = await env.b.prepareEdit(env.did, { parent: env.parent, resource: { bytes: MINE }, author: env.author });
    const committed = await env.b.commit(draft, env.signer);
    const storedLine = readEvidence((await env.b.package(env.did)).bytes).log.trimEnd().split("\n").at(-1)!;
    const entry = parseJson(storedLine) as unknown as typeof mine.entry;
    const candidate = { ...mine, entry, line: storedLine, versionId: entry.versionId };
    await rejects(env.b.submit(candidate, env.host), "fork", "HOST_DIVERGES");
    expect(await env.b.refused(env.did)).toEqual([]);
    expect((await env.b.get(env.did)).checkpoint).toBe(committed.original.checkpoint);
  });

  /** B commits X and then Y locally; a host then refuses X for historical authority (T6-032). */
  async function committedRefusal() {
    const env = await twoDevices();
    const x = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, resource: { bytes: MINE }, author: env.author }), env.signer);
    await env.b.commit(await env.b.prepareEdit(env.did, { parent: env.parent, resource: { bytes: MINE }, author: env.author }), env.signer);
    const xLine = (await env.b.committedLog(env.did)).trimEnd().split("\n").at(-1)!;
    const xEntry = parseJson(xLine) as unknown as typeof x.entry;
    const committedX = { ...x, entry: xEntry, line: xLine, versionId: (xEntry as unknown as { versionId: string }).versionId };
    const y = await env.b.edit(env.did, { parent: committedX.versionId, name: "Harbor, after X", author: env.author, signer: env.signer });
    let sent = 0;
    const refusing: SharedHost = {
      accepted: (did) => env.host.accepted(did),
      async submit() { sent++; return { status: "historical-authority", head: env.parent!, reason: "key-removed-since" }; },
    };
    const answer = await env.b.submit(committedX, refusing);
    return { ...env, x: committedX, yId: y.original.checkpoint, refusing, answer, sent: () => sent };
  }

  test("T6-032: a committed entry refused for historical authority stays local, labelled refused, and is not presented as accepted (P6.8, D25)", async () => {
    const r = await committedRefusal();
    expect(r.answer).toMatchObject({ status: "historical-authority", hostHead: r.parent, reason: "key-removed-since" });
    const [kept] = await r.b.refused(r.did);
    expect(kept).toMatchObject({ versionId: r.x.versionId, line: r.x.line, historicalAuthorityReason: "key-removed-since", blocked: [r.yId] });
    // Only the submitted entry is refused by the host; its descendant is blocked by that refusal.
    expect((await r.b.refused(r.did)).map((k) => k.versionId)).toEqual([r.x.versionId]);
    // Preserved in local history with unchanged bytes: X in its refusal record, Y beside it as blocked.
    const [record] = await r.storeB.getRefused(r.did);
    expect(record.entry).toBe(r.x.line);
    expect(record.descendants?.length).toBe(1);
    expect(JSON.parse(record.descendants![0]).versionId).toBe(r.yId);
    // Not an ordinary fork branch: P6.6 reporting is unchanged.
    expect((await r.storeB.getBranches(r.did)).some((log) => log.includes(r.x.line))).toBe(false);
    expect((await r.b.get(r.did)).report.fork).toBeNull();
    expect((await r.b.get(r.did)).report.validAsOf).not.toBeNull();
    // The main line is the host's head: X and Y are not presented as accepted.
    expect((await r.b.get(r.did)).checkpoint).toBe(r.parent);
    expect(await r.b.pending(r.did)).toBeUndefined();
  });

  test("T6-032: a refused committed entry is left out of bundles and publication, and nothing is built on it (P6.8, D25)", async () => {
    const r = await committedRefusal();
    const packaged = readEvidence((await r.b.package(r.did)).bytes).log;
    expect(packaged.includes(r.x.line)).toBe(false);
    expect(packaged.includes(r.yId)).toBe(false);
    expect((await r.b.committedLog(r.did)).includes(r.x.line)).toBe(false);
    await rejects(r.b.package(r.did, { checkpoint: r.x.versionId }), "incomplete-evidence");
    await rejects(r.b.package(r.did, { checkpoint: r.yId }), "incomplete-evidence");
    await rejects(r.b.prepareEdit(r.did, { parent: r.yId, name: "on Y", author: r.author }), "stale-parent");
    await rejects(r.b.prepareEdit(r.did, { parent: r.x.versionId, name: "on X", author: r.author }), "stale-parent");
  });

  test("T6-032: the refused entry is never sent again, and reconciliation starts from the host's head (P6.8, D25)", async () => {
    const r = await committedRefusal();
    await rejects(r.b.submit(r.x, r.refusing), "unauthorized-key", "CANDIDATE_REFUSED");
    expect(r.sent()).toBe(1);
    const reconciled = await r.b.reconcile(r.did, { host: r.host, refused: r.x.versionId, author: r.author, signer: r.signer, change: { resource: { bytes: MINE } } });
    expect(reconciled.status).toBe("accepted");
    const head = (await r.b.get(r.did)).checkpoint;
    const headEntry = parseJson((await r.b.committedLog(r.did)).trimEnd().split("\n").at(-1)!) as unknown as { versionId: string; parameters?: unknown };
    expect(headEntry.versionId).toBe(head);
    expect((await r.b.committedLog(r.did)).includes(r.x.line)).toBe(false);
    expect((await r.b.refused(r.did))[0].reconciledAs).toBe(head);
    // The refused line is not a competing branch of the reconciled history (P6.6 unchanged).
    const view = await r.b.get(r.did);
    expect(view.report.fork).toBeNull();
    expect(view.report.validAsOf).not.toBeNull();
  });

  test("T6-032: the refusal persists, and a store a crash left with the refused entry on its main line is repaired on read (P6.8, D25)", async () => {
    const r = await committedRefusal();
    const reopened = OriginalsSDK.create({ store: r.storeB, authors: [r.alice.evidence()] });
    const [again] = await reopened.refused(r.did);
    expect(again.historicalAuthorityReason).toBe("key-removed-since");
    // The refused entry's held resource bytes stay retrievable (D25).
    for (const [digest, bytes] of again.draft.bytes) expect(await reopened.resourceBytes(digest)).toEqual(bytes);
    expect(again.draft.bytes.size).toBeGreaterThan(0);
    // The descendant too: its exact signed line, naming the refused entry as its blocker (T6-032).
    expect(again.blocked).toEqual([r.yId]);
    expect(JSON.parse(again.blockedLines[0]).versionId).toBe(r.yId);
    expect((await reopened.get(r.did)).checkpoint).toBe(r.parent);
    // As if the process stopped after recording the refusal, before the main line moved.
    const [record] = await r.storeB.getRefused(r.did);
    const full = `${(await r.b.committedLog(r.did))}${record.entry}\n${record.descendants!.join("\n")}\n`;
    await r.storeB.commit(r.did, { expectedHead: r.parent, log: full });
    const afterCrash = OriginalsSDK.create({ store: r.storeB, authors: [r.alice.evidence()] });
    // Committing the refused draft again is a refusal, never a duplicate.
    const [kept] = await afterCrash.refused(r.did);
    await rejects(afterCrash.commit(kept.draft, r.signer), "unauthorized-key", "CANDIDATE_REFUSED");
    await r.storeB.commit(r.did, { expectedHead: (await afterCrash.get(r.did)).checkpoint, log: full });
    const afterCrash2 = OriginalsSDK.create({ store: r.storeB, authors: [r.alice.evidence()] });
    expect((await afterCrash2.get(r.did)).checkpoint).toBe(r.parent);
    expect(readEvidence((await afterCrash2.package(r.did)).bytes).log.includes(r.x.line)).toBe(false);
  });

  test("review: overlapping submits of one candidate never leave it both refused and committed (P6.8)", async () => {
    const { b, did, parent, author, signer, host } = await twoDevices();
    const mine = await b.sign(await b.prepareEdit(did, { parent, name: "Harbor, overlapping", author }), signer);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const refusing: SharedHost = {
      accepted: () => host.accepted(),
      async submit() { await gate; return { status: "historical-authority", head: parent, reason: "key-removed-since" }; },
    };
    const accepting: SharedHost = {
      accepted: () => host.accepted(),
      async submit() { return { status: "accepted", checkpoint: mine.versionId, head: mine.versionId }; },
    };
    const first = b.submit(mine, refusing);
    const second = b.submit(mine, accepting);
    release();
    const results = await Promise.allSettled([first, second]);
    expect(results[0].status).toBe("fulfilled");
    expect(results[1].status).toBe("rejected");
    expect((await b.get(did)).checkpoint).toBe(parent);
    expect(await b.refused(did)).toHaveLength(1);
  });

  test("review: an acceptance naming the candidate's parent as the head is refused, and nothing is committed", async () => {
    const { b, did, parent, author, signer } = await twoDevices();
    const candidate = await b.sign(await b.prepareEdit(did, { parent, name: "x", author }), signer);
    const impossible: SharedHost = { submit: () => Promise.resolve({ status: "accepted", checkpoint: candidate.versionId, head: parent! }), accepted: () => Promise.reject(new Error("unused")) };
    await rejects(b.submit(candidate, impossible), "invalid-evidence", "HOST_ANSWER_INVALID");
    expect((await b.get(did)).checkpoint).toBe(parent);
  });

  test("review: a host that commits to the same Original while answering cannot deadlock the SDK", async () => {
    const { b, did, parent, author, signer, host } = await twoDevices();
    const mine = await b.sign(await b.prepareEdit(did, { parent, name: "Harbor, sent", author }), signer);
    const other = await b.prepareEdit(did, { parent, name: "Harbor, local", author });
    const reentrant: SharedHost = {
      accepted: (d) => host.accepted(d),
      async submit() {
        const local = await b.commit(other, signer);
        return { status: "stale-parent", head: local.original.checkpoint };
      },
    };
    const timeout = new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 2_000));
    const result = await Promise.race([b.submit(mine, reentrant).then((x) => x.status), timeout]);
    expect(result).toBe("stale-parent");
  });

  test("review: reconcile refuses to build on the host's head while local history is ahead of it (P6.8)", async () => {
    const r = await committedRefusal();
    await r.b.edit(r.did, { parent: r.parent, name: "Harbor, local only", author: r.author, signer: r.signer });
    await rejects(r.b.reconcile(r.did, { host: r.host, refused: r.x.versionId, author: r.author, signer: r.signer, change: { name: "Harbor, reconciled" } }), "stale-parent", "LOCAL_AHEAD_OF_HOST");
  });

  test("review: a later stale-parent answer never replaces a historical refusal, and pending is cleared only for its own entry", async () => {
    const { b, did, parent, author, signer, host } = await twoDevices();
    const mine = await b.sign(await b.prepareEdit(did, { parent, name: "Harbor, twice", author }), signer);
    const historical: SharedHost = { accepted: (d) => host.accepted(d), async submit() { return { status: "historical-authority", head: parent!, reason: "key-removed-since" }; } };
    expect((await b.submit(mine, historical)).status).toBe("historical-authority");
    const [first] = await b.refused(did);
    expect(first.historicalAuthorityReason).toBe("key-removed-since");
    // A second copy already in flight gets a stale-parent answer: the historical record stays.
    const other = await b.sign(await b.prepareEdit(did, { parent, name: "Harbor, other", author }), signer);
    await (b as unknown as { store: { putPending(d: string, p: unknown): Promise<void> } }).store.putPending(did, { parent, entry: other.line });
    const decided = await (await (b as unknown as { decideSubmission(c: unknown, a: unknown): Promise<() => Promise<{ status: string }>> }).decideSubmission(mine, { status: "stale-parent", head: "9-elsewhere" }))();
    expect(decided.status).toBe("historical-authority");
    expect((await b.refused(did))[0].historicalAuthorityReason).toBe("key-removed-since");
    expect((await b.pending(did))?.line).toBe(other.line);
  });

  test("review: a second historical refusal of the same entry keeps the descendants it blocks (D25)", async () => {
    const r = await committedRefusal();
    if (r.answer.status !== "historical-authority") throw new Error("expected a refusal");
    expect(r.answer.refused.blocked).toEqual([r.yId]);
    const decide = (r.b as unknown as { decideSubmission(c: unknown, a: unknown): Promise<() => Promise<{ status: string; refused?: { blocked: string[] } }>> }).decideSubmission.bind(r.b);
    const again = await (await decide(r.x, { status: "historical-authority", head: r.parent, reason: "did-deactivated-since" }))();
    expect(again.status).toBe("historical-authority");
    expect(again.refused?.blocked).toEqual([r.yId]);
    const [record] = await r.storeB.getRefused(r.did);
    expect(record.historicalAuthorityReason).toBe("key-removed-since");
    expect(JSON.parse(record.descendants![0]).versionId).toBe(r.yId);
  });

  test("review: a draft prepared on an entry later refused cannot be signed, even after a crash left it on the main line (D25)", async () => {
    const env = await twoDevices();
    const x = await env.b.edit(env.did, { parent: env.parent, name: "Harbor, X", author: env.author, signer: env.signer });
    const onX = await env.b.prepareEdit(env.did, { parent: x.original.checkpoint, name: "Harbor, on X", author: env.author });
    const xLine = (await env.b.committedLog(env.did)).trimEnd().split("\n").at(-1)!;
    const candidate = { ...(await env.b.sign(await env.b.prepareEdit(env.did, { parent: x.original.checkpoint, name: "unused", author: env.author }), env.signer)), entry: parseJson(xLine) as never, line: xLine, versionId: x.original.checkpoint, parent: env.parent };
    const refusing: SharedHost = { accepted: (d) => env.host.accepted(d), async submit() { return { status: "historical-authority", head: env.parent!, reason: "key-removed-since" }; } };
    expect((await env.b.submit(candidate as never, refusing)).status).toBe("historical-authority");
    // As if a crash left X on the main line.
    await env.storeB.commit(env.did, { expectedHead: env.parent, log: `${await env.b.committedLog(env.did)}${xLine}\n` });
    const reopened = OriginalsSDK.create({ store: env.storeB, authors: [env.alice.evidence()] });
    await rejects(reopened.sign(onX, env.signer), "stale-parent");
  });

  test("review: re-importing a copy made before the refusal does not bring the refused entries back into fork or freshness checks (D25)", async () => {
    const env = await twoDevices();
    const x = await env.b.edit(env.did, { parent: env.parent, name: "Harbor, X", author: env.author, signer: env.signer });
    await env.b.edit(env.did, { parent: x.original.checkpoint, name: "Harbor, Y", author: env.author, signer: env.signer });
    const before = (await env.b.package(env.did)).bytes;
    const xLine = (await env.b.committedLog(env.did)).trimEnd().split("\n").at(-2)!;
    const candidate = { kind: "candidate", original: env.did, parent: env.parent, versionId: x.original.checkpoint, line: xLine, entry: parseJson(xLine), bytes: new Map() };
    const refusing: SharedHost = { accepted: (d) => env.host.accepted(d), async submit() { return { status: "historical-authority", head: env.parent!, reason: "key-removed-since" }; } };
    expect((await env.b.submit(candidate as never, refusing)).status).toBe("historical-authority");
    // Nothing new to it: not reported as a conflict to the caller.
    expect((await env.b.import(before)).status).toBe("already-current");
    const view = await env.b.get(env.did);
    expect(view.checkpoint).toBe(env.parent);
    expect(view.report.fork).toBeNull();
    expect(view.report.validAsOf).not.toBeNull();
    // The refused branch is not a newer copy: local history is not reported stale behind it.
    expect(view.report.assetFreshness.status).not.toBe("stale");
    expect(view.report.assetFreshness.copies.every((c) => c.status !== "behind")).toBe(true);
    expect(readEvidence((await env.b.package(env.did)).bytes).log.includes(xLine)).toBe(false);
  });

  test("review: an entry blocked by a refusal is never sent to another host (D25)", async () => {
    const r = await committedRefusal();
    const [kept] = await r.b.refused(r.did);
    const yLine = kept.blockedLines[0];
    const y = { kind: "candidate", original: r.did, parent: r.x.versionId, versionId: r.yId, line: yLine, entry: parseJson(yLine), bytes: new Map() };
    let sent = 0;
    const other: SharedHost = { accepted: (d) => r.host.accepted(d), async submit() { sent++; return { status: "accepted", checkpoint: r.yId, head: r.yId }; } };
    await rejects(r.b.submit(y as never, other), "unauthorized-key", "CANDIDATE_REFUSED");
    expect(sent).toBe(0);
  });

  test("review: a refusal of one signed copy of a version withholds any other copy of it (D25)", async () => {
    const env = await twoDevices();
    const x = await env.b.edit(env.did, { parent: env.parent, name: "Harbor, X", author: env.author, signer: env.signer });
    const xLine = (await env.b.committedLog(env.did)).trimEnd().split("\n").at(-1)!;
    // Another valid copy of the same version (a non-deterministic signature): same versionId, other bytes.
    const other = xLine.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    expect(other).not.toBe(xLine);
    await env.storeB.putRefused(env.did, { label: "refused", parent: env.parent!, entry: other, hostHead: env.parent!, historicalAuthorityReason: "key-removed-since" });
    expect((await env.b.get(env.did)).checkpoint).toBe(env.parent);
    expect((await env.b.committedLog(env.did)).includes(x.original.checkpoint)).toBe(false);
  });

  test("review: entries after a refused one are blocked even before the refusal record lists them (D25)", async () => {
    const env = await twoDevices();
    const x = await env.b.edit(env.did, { parent: env.parent, name: "Harbor, X", author: env.author, signer: env.signer });
    const y = await env.b.edit(env.did, { parent: x.original.checkpoint, name: "Harbor, Y", author: env.author, signer: env.signer });
    const xLine = (await env.storeB.get(env.did))!.log.trimEnd().split("\n").at(-2)!;
    // As if the write adding Y to the record failed after the refusal itself was recorded.
    await env.storeB.putRefused(env.did, { label: "refused", parent: env.parent!, entry: xLine, hostHead: env.parent!, historicalAuthorityReason: "key-removed-since" });
    const withheld = await (env.b as unknown as { withheldVersions(d: string): Promise<Set<string>> }).withheldVersions(env.did);
    expect(withheld.has(x.original.checkpoint)).toBe(true);
    expect(withheld.has(y.original.checkpoint)).toBe(true);
  });

  test("review: two signed copies of one version: a historical refusal after a stale-parent one stands and keeps both copies' bytes (D25)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, copies", author: env.author }), env.signer);
    const bLine = a.line.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    const b = { ...a, line: bLine, entry: parseJson(bLine) as never };
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<{ status: string }>> }).decideSubmission.bind(env.b);
    expect((await (await decide(a, { status: "stale-parent", head: "2-elsewhere" }))()).status).toBe("stale-parent");
    expect((await (await decide(b, { status: "historical-authority", head: env.parent, reason: "key-removed-since" }))()).status).toBe("historical-authority");
    const [kept] = await env.b.refused(env.did);
    expect(kept.historicalAuthorityReason).toBe("key-removed-since");
    expect([kept.line, ...kept.copies].sort()).toEqual([a.line, bLine].sort());
  });

  test("review: two stale-parent answers for two signed copies of one version keep both copies' bytes (D25)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, two stale", author: env.author }), env.signer);
    const bLine = a.line.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    const b = { ...a, line: bLine, entry: parseJson(bLine) as never };
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<{ status: string }>> }).decideSubmission.bind(env.b);
    expect((await (await decide(a, { status: "stale-parent", head: "2-elsewhere" }))()).status).toBe("stale-parent");
    expect((await (await decide(b, { status: "stale-parent", head: "2-elsewhere" }))()).status).toBe("stale-parent");
    const [kept] = await env.b.refused(env.did);
    expect([kept.line, ...kept.copies].sort()).toEqual([a.line, bLine].sort());
  });

  test("review: refusal records merge, so no write order loses a copy, a descendant or a historical reason (D25)", async () => {
    const store = new MemoryStore();
    const base = { label: "refused" as const, parent: "1-p", hostHead: "1-p" };
    const a = '{"versionId":"2-x","proof":[{"proofValue":"zA"}]}';
    const b = '{"versionId":"2-x","proof":[{"proofValue":"zB"}]}';
    await store.putRefused("did:vh:z", { ...base, entry: a, historicalAuthorityReason: "key-removed-since", descendants: ['{"versionId":"3-y"}'] });
    await store.putRefused("did:vh:z", { ...base, entry: a });
    await store.putRefused("did:vh:z", { ...base, entry: b });
    const [r] = await store.getRefused("did:vh:z");
    expect(r.entry).toBe(a);
    expect(r.copies).toEqual([b]);
    expect(r.descendants).toEqual(['{"versionId":"3-y"}']);
    expect(r.historicalAuthorityReason).toBe("key-removed-since");
  });

  test("review: a stale-parent answer for a copy of a version another copy of which was accepted keeps its bytes and does not refuse the version (P6.8)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, accepted copy", author: env.author }), env.signer);
    const bLine = a.line.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    const b = { ...a, line: bLine, entry: parseJson(bLine) as never };
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<{ status: string }>> }).decideSubmission.bind(env.b);
    expect((await (await decide(a, { status: "accepted", checkpoint: a.versionId, head: a.versionId }))()).status).toBe("accepted");
    expect((await (await decide(b, { status: "stale-parent", head: a.versionId }))()).status).toBe("stale-parent");
    const [kept] = await env.b.refused(env.did);
    expect([kept.line, ...kept.copies]).toContain(bLine);
    // The accepted version stays accepted local history.
    expect((await env.b.get(env.did)).checkpoint).toBe(a.versionId);
    await (env.b as unknown as { notRefused(d: string, v: string): Promise<void> }).notRefused(env.did, a.versionId);
  });

  test("review: a refused copy of an accepted version is never sent again, and a host log extending the accepted copy still imports (P6.8)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, accepted copy", author: env.author }), env.signer);
    const bLine = a.line.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    const b = { ...a, line: bLine, entry: parseJson(bLine) as never };
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<{ status: string }>> }).decideSubmission.bind(env.b);
    await (await decide(a, { status: "accepted", checkpoint: a.versionId, head: a.versionId }))();
    await (await decide(b, { status: "stale-parent", head: a.versionId }))();
    let sent = 0;
    const counting: SharedHost = { accepted: (d) => env.host.accepted(d), async submit() { sent++; return { status: "stale-parent", head: a.versionId }; } };
    await rejects(env.b.submit(b as never, counting), "stale-parent", "CANDIDATE_REFUSED");
    expect(sent).toBe(0);
    // Another device extends the accepted copy; importing that history is not a conflict.
    const other = OriginalsSDK.create({ store: new MemoryStore(), authors: [env.alice.evidence()], clock: clock(Date.parse("2026-10-18T12:00:05Z")) });
    await other.import((await env.b.package(env.did)).bytes);
    await other.edit(env.did, { parent: a.versionId, name: "Harbor, C", author: env.author, signer: env.signer });
    expect((await env.b.import((await other.package(env.did)).bytes)).status).toBe("imported");
  });

  test("review: a log carrying the exact refused copy is never imported as history, even when its version is (P6.8)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, accepted copy", author: env.author }), env.signer);
    const bLine = a.line.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    const b = { ...a, line: bLine, entry: parseJson(bLine) as never };
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<{ status: string }>> }).decideSubmission.bind(env.b);
    await (await decide(a, { status: "accepted", checkpoint: a.versionId, head: a.versionId }))();
    await (await decide(b, { status: "stale-parent", head: a.versionId }))();
    const storeImport = (env.b as unknown as { storeImportLocked(c: unknown, r: unknown, f: string, d: string, ids: string[], m: boolean): Promise<string> }).storeImportLocked.bind(env.b);
    const local = await env.b.committedLog(env.did);
    // B followed by a further entry C, as a host log extending the refused copy would be.
    const withB = `${local.replace(a.line, bLine)}{"versionId":"3-QmC","state":{}}\n`;
    // The same refused entry re-encoded (an escaped character): still the refused copy.
    const reencoded = withB.replace(bLine, bLine.replace(/"name":"Harbor, accepted copy"/, '"name":"Harbor\\u002c accepted copy"'));
    expect(reencoded).not.toBe(withB);
    const ids = withB.trimEnd().split("\n").map((l) => JSON.parse(l).versionId as string);
    for (const log of [withB, reencoded]) {
      const status = await storeImport({ log, authors: [], bytes: new Map() }, { original: env.did, retain: { authors: {} } }, "host", env.did, ids, false).catch((e: Error) => `threw: ${e.message}`);
      expect(status).not.toBe("imported");
    }
    expect((await env.b.committedLog(env.did)).includes(bLine)).toBe(false);
  });

  test("review: a stale-parent answer for an entry local history holds in another encoding is not recorded as a refused copy (P14.2, P6.8)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, encoded", author: env.author }), env.signer);
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<unknown>> }).decideSubmission.bind(env.b);
    await (await decide(a, { status: "accepted", checkpoint: a.versionId, head: a.versionId }))();
    const local = (await env.storeB.get(env.did))!.log;
    expect(local.includes(a.line)).toBe(true);
    const reencoded = local.replace(a.line, a.line.replace('"name":"Harbor, encoded"', '"name":"Harbor\\u002c encoded"'));
    expect(reencoded).not.toBe(local);
    await env.storeB.commit(env.did, { expectedHead: a.versionId, log: reencoded });
    await rejects(decide(a, { status: "stale-parent", head: "9-elsewhere" }), "fork", "HOST_DIVERGES");
    expect(await env.b.refused(env.did)).toHaveLength(0);
  });

  test("review: an acceptance of a copy already refused by another host is never reported as accepted (P6.8)", async () => {
    const env = await twoDevices();
    const a = await env.b.sign(await env.b.prepareEdit(env.did, { parent: env.parent, name: "Harbor, two hosts", author: env.author }), env.signer);
    const bLine = a.line.replace(/"proofValue":"z(.)/, (_m, c: string) => `"proofValue":"z${c === "A" ? "B" : "A"}`);
    const b = { ...a, line: bLine, entry: parseJson(bLine) as never };
    const decide = (env.b as unknown as { decideSubmission(c: unknown, ans: unknown): Promise<() => Promise<unknown>> }).decideSubmission.bind(env.b);
    // Copy A becomes local history; copy B is refused by one host and then acknowledged by another.
    await (await decide(a, { status: "accepted", checkpoint: a.versionId, head: a.versionId }))();
    await (await decide(b, { status: "stale-parent", head: a.versionId }))();
    await rejects((async () => (await decide(b, { status: "accepted", checkpoint: a.versionId, head: a.versionId }))())(), "stale-parent", "CANDIDATE_REFUSED");
  });
});
