/**
 * Originals draft 4. The rules themselves are tested by the specification's
 * own suite, run with `interop/draft4.mjs`. These tests are for the module as
 * an app uses it, and for what that suite does not ask about.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { OG_METHOD } from "../src/og/rules.js";
import {
  carryLog, checkBundle, checkOriginal, compareFile, digestOf, judgeOriginal, LIMITS, METHOD, openLog, parseEntry, planInscriptions, prepareEntry, readWebsiteHistory, readZip,
  servedFolder, signEntry, splitFile, visitOriginal, writeBundle, writeCbor, writeEntry, type BitcoinEvidence, type Evidence, type OriginalEntry, type WriteRequest,
} from "../src/draft4/index.js";
import { inflate } from "../src/draft4/inflate.js";
import { isPublicAddress, type FetchTransport } from "../src/fetch/index.js";
import type { JsonObject } from "../src/json/index.js";
import { bitcoinWith, copyOf, entry, logOf, utf8, Website } from "./helpers/draft4.js";

const FILE = utf8("Harbor");
const SAT = "did:btco:1000001000";
const OTHER_SAT = "did:btco:1000002000";
const wallet = (...sats: string[]) => ({ outputs: sats.map((sat) => [sat]) });
const identity = (site: Website) => ({ log: site.log, from: "test" });
const check = (site: Website, more: Partial<Evidence>) => checkOriginal({ identities: [identity(site)], bitcoin: null, ...more });

let harbor: Website;
beforeAll(async () => {
  harbor = await Website.at("harbor.example");
});
const request = (more: Partial<WriteRequest> = {}): WriteRequest => ({
  log: null,
  author: { did: harbor.did, identity: { log: harbor.log } },
  change: { name: "Harbor", file: FILE, mediaType: "text/plain" },
  bitcoin: null,
  wallet: null,
  ...more,
});

describe("an Original, from the first entry to a check", () => {
  test("is written, changed and checked", async () => {
    const first = await writeEntry(request(), harbor.keys);
    expect(first.draft.shown.changes).toEqual(["name", "resource"]);
    await Bun.sleep(3);
    const second = await writeEntry(request({ log: first.log, change: { name: "Harbour" } }), harbor.keys);
    expect(second.draft.shown.changes).toEqual(["name"]);
    const report = await check(harbor, { log: second.log, files: [FILE, utf8("other")] });
    expect(report.result).toBe("verified");
    expect(report.state?.name).toBe("Harbour");
    expect(report.files).toEqual(["latest", "no-match"]);
  });

  test("goes along inside its own file", async () => {
    const { log } = await writeEntry(request({ change: { name: "Note", file: utf8("# Note\n"), mediaType: "text/markdown" } }), harbor.keys);
    const { file } = carryLog(utf8("# Note\n"), "text/markdown", log);
    expect(splitFile(file).file).toEqual(utf8("# Note\n"));
    const report = await check(harbor, { file });
    expect(report.result).toBe("verified");
    expect(report.file?.status).toBe("latest");
  });

  test("goes along inside a picture, when the picture has its end", async () => {
    const base64 = (text: string) => Uint8Array.from(Buffer.from(text, "base64"));
    const pictures: Record<string, Uint8Array> = {
      "image/png": base64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
      "image/gif": base64("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
      // The first end mark is inside a comment, and is not the picture's own.
      "image/jpeg": Uint8Array.of(0xff, 0xd8, 0xff, 0xfe, 0, 4, 0xff, 0xd9, 0xff, 0xda, 0, 2, 1, 0xff, 0, 0xff, 0xd0, 2, 0xff, 0xd9),
    };
    for (const [mediaType, whole] of Object.entries(pictures)) {
      for (const picture of [whole, whole.slice(0, -1)]) {
        const { log } = await writeEntry(request({ change: { name: "Dot", file: picture, mediaType } }), harbor.keys);
        if (picture !== whole) {
          expect(() => carryLog(picture, mediaType, log), mediaType).toThrow("end mark");
          continue;
        }
        const { file } = carryLog(picture, mediaType, log);
        expect(splitFile(file).file, mediaType).toEqual(picture);
        expect(carryLog(file, mediaType, log).file, mediaType).toEqual(file);
        expect((await check(harbor, { file })).file?.status, mediaType).toBe("latest");
      }
    }
  });

  test("goes into a bundle, and onto a website", async () => {
    const { log } = await writeEntry(request(), harbor.keys);
    const contents = { log, identity: harbor.log, files: [FILE] };
    const report = await checkBundle({ bundle: writeBundle(contents), bitcoin: null });
    expect(report.result).toBe("verified");
    expect(report.bundle).toEqual({ refused: false, files: { [digestOf(FILE)]: "latest" } });
    expect(servedFolder(contents).get(`files/${digestOf(FILE)}`)?.headers["Content-Type"]).toBe("text/plain");
  });

  test("goes on Bitcoin", async () => {
    const first = await entry(harbor, undefined, { btc: SAT });
    const plan = await planInscriptions({ log: logOf([first]), identities: [identity(harbor)], bitcoin: bitcoinWith(), wallet: wallet(SAT) });
    expect(plan.inscriptions.length).toBe(1);
    const report = await check(harbor, { log: logOf([first]), bitcoin: bitcoinWith({ sat: SAT, entries: [first] }) });
    expect(report.result).toBe("verified");
    expect(report.bitcoin).not.toBeNull();
  });

  test("is not one of draft 1, nor the other way round", async () => {
    const first = await entry(harbor, undefined);
    expect(METHOD).not.toBe(OG_METHOD);
    const old = copyOf(first);
    (old.parameters as JsonObject).method = OG_METHOD;
    expect((await check(harbor, { log: logOf([old]) })).result).toBe("unsupported");
  });
});

describe("a check", () => {
  test("gives a result for any log, and never throws", async () => {
    const first = await entry(harbor, undefined, { resource: { mediaType: "text/markdown", size: FILE.length, digest: digestOf(FILE) } });
    const carried = new TextDecoder().decode(carryLog(FILE, "text/markdown", logOf([first])).file);
    const odd = carried.replace('"mediaType":"text/markdown"', '"mediaType":{"toString":1}');
    expect(odd).not.toBe(carried);
    expect((await check(harbor, { file: utf8(odd) })).result).toBe("invalid");

    const onSat = await entry(harbor, undefined, { btc: SAT });
    const noId = { ...copyOf(onSat), versionId: { toString: 1 } };
    const report = await check(harbor, { log: logOf([onSat, noId]), bitcoin: bitcoinWith({ sat: SAT, entries: [onSat] }) });
    expect(report.result).toBe("verified");
    expect(report.warnings.map((w) => w.code)).toContain("copy-not-counted");
  });

  test("compares a file that carries a log without its log (6.2)", async () => {
    const note = utf8("# Note\n");
    const first = await entry(harbor, undefined, { resource: { mediaType: "text/markdown", size: note.length, digest: digestOf(note) } });
    const log = logOf([first]);
    const carried = carryLog(note, "text/markdown", log).file;
    expect((await check(harbor, { log, files: [note, carried] })).files).toEqual(["latest", "latest"]);
  });

  test("refuses a very long entry at once (part 10)", () => {
    const line = `{"a":"${"\\n".repeat(20_000_000)}"}`;
    const start = performance.now();
    expect(() => parseEntry(line)).toThrow("over 65536 bytes");
    expect(performance.now() - start).toBeLessThan(500);
  });

  test("finds another way to write a number, but not in text (3.2)", () => {
    for (const line of ['{"a":1.0}', '{"a":1e3}', '{"a":[0,1E3]}', '{"\\\\":1.0}', '{"\\"":1.0}']) expect(() => parseEntry(line), line).toThrow("3.2");
    for (const line of ['{"a":"1.0"}', '{"1e3":1}', '{"a":"\\"1.0"}', '{"a":"\\\\","b":"2e1"}', '{"a":"\\u00221.0"}']) expect(() => parseEntry(line), line).not.toThrow();
  });

  test("compares many files with a long log in little time", async () => {
    const first = await entry(harbor, undefined);
    const judged = await judgeOriginal({ log: logOf([first]), identities: [identity(harbor)], bitcoin: null });
    const about = Array.from({ length: 200_000 }, () => first);
    const start = performance.now();
    for (let i = 0; i < 2_000; i++) expect(compareFile({ ...judged, about }, utf8(`file ${i}`)).status).toBe("no-match");
    expect(performance.now() - start).toBeLessThan(700);
  });

  test("reads an identity's history only so far, and then does not say that its keys are in use", async () => {
    const site = await Website.at("long.example");
    const first = await entry(site, undefined);
    for (let i = 0; i < 18; i++) await site.add((document) => void (document.note = `${i}${"x".repeat(1_000_000)}`));
    expect((await readWebsiteHistory({ log: site.log })).length).toBe(17);
    const report = await check(site, { log: logOf([first]) });
    expect([report.result, report.reason]).toEqual(["incomplete", expect.stringContaining("goes on after the 17 versions")]);
    await expect(prepareEntry({ log: null, author: { did: site.did, identity: { log: site.log } }, change: { name: "A", file: FILE, mediaType: "text/plain" }, bitcoin: null, wallet: null })).rejects.toThrow("too long to read");
    // With a fault before the cut, nothing that counts was left out.
    site.entries[3] = site.entries[2];
    expect((await readWebsiteHistory({ log: site.log })).length).toBe(3);
    expect((await check(site, { log: logOf([first]) })).result).toBe("verified");
  });
});

describe("the writer", () => {
  test("names no sat on which a claim to the same Original waits to be checked (8.1)", async () => {
    // The first entry names no sat, and its first inscription cannot be checked without a newer history of the author.
    const site = await Website.at("two-sats.example");
    const first = await entry(site, undefined);
    const before = site.log;
    await site.add();
    const named = await entry(site, first, { btc: OTHER_SAT });
    const bitcoin = bitcoinWith({ sat: OTHER_SAT, entries: [first, named] });
    const ask = prepareEntry({ log: logOf([first]), author: { did: site.did, identity: { log: before } }, change: { btc: SAT }, bitcoin, wallet: wallet(SAT) });
    await expect(ask).rejects.toThrow("on another sat too");
  });

  test("counts the size of the proofs with the author's own key ids (part 10)", async () => {
    const site = await Website.at("long-ids.example", [`ed-${"x".repeat(3_000)}`, `pq-${"x".repeat(3_000)}`]);
    const entries: OriginalEntry[] = [await entry(site, undefined)];
    for (let i = 0; i < 5; i++) entries.push(await entry(site, entries[i], { metadata: { text: "x".repeat(50_000) } }));
    const size = (length: number) => writeCbor({ entries: entries as unknown as JsonObject[] }).length + length;
    let refused = 0;
    let fits = 0;
    for (const length of [20_000, 24_000, 26_000, 28_000, 30_000, 32_000, 34_000, 36_000, 38_000, 40_000]) {
      try {
        const { entry: last } = await writeEntry({ log: logOf(entries), author: { did: site.did, identity: { log: site.log } }, change: { btc: SAT, metadata: { text: "x".repeat(length) } }, bitcoin: bitcoinWith(), wallet: wallet(SAT) }, site.keys);
        expect(writeCbor({ entries: [...entries, last] as unknown as JsonObject[] }).length).toBeLessThanOrEqual(LIMITS.inscriptionBytes);
        fits++;
      } catch (error) {
        expect(String(error)).toContain("no longer fits in one inscription");
        refused++;
      }
    }
    expect(size(0)).toBeLessThan(LIMITS.inscriptionBytes);
    expect([fits > 0, refused > 0]).toEqual([true, true]);
  });

  test("says when it is too late to name a sat, and not to do it soon", async () => {
    const tells = async (count: number) => {
      const entries: OriginalEntry[] = [await entry(harbor, undefined)];
      for (let i = 0; i < count; i++) entries.push(await entry(harbor, entries[i], { metadata: { text: "x".repeat(55_000) } }));
      return (await prepareEntry(request({ log: logOf(entries), change: { name: "New" } }))).tells;
    };
    expect(await tells(1)).toEqual([]);
    expect(await tells(3)).toEqual(["name-a-sat-soon"]);
    expect(await tells(6)).toEqual(["too-late-for-bitcoin"]);
  });

  test("does not sign a draft that waited (3.3)", async () => {
    const draft = await prepareEntry(request());
    const asked: string[] = [];
    const keys = harbor.keys.map((key) => ({ ...key, sign: (message: Uint8Array) => (asked.push(key.id), key.sign(message)) }));
    const late = { ...draft, body: { ...draft.body, versionTime: new Date(Date.now() - 3_600_000).toISOString() } };
    await expect(signEntry(late, keys)).rejects.toThrow("prepare it again");
    expect(asked).toEqual([]);
    await signEntry(draft, keys);
    expect(asked.length).toBe(2);
  });

  test("refuses what is nested too deep before anyone is asked to sign (3.2)", async () => {
    const nested = (levels: number): JsonObject => (levels === 0 ? {} : { a: nested(levels - 1) });
    await expect(prepareEntry(request({ change: { name: "Deep", file: FILE, mediaType: "text/plain", metadata: nested(62) } }))).rejects.toThrow("nested deeper");
    const { log } = await writeEntry(request({ change: { name: "Deep", file: FILE, mediaType: "text/plain", metadata: nested(61) } }), harbor.keys);
    expect((await check(harbor, { log })).result).toBe("verified");
  });

  test("shows that the identity version changed (4.6)", async () => {
    const site = await Website.at("newer.example");
    const first = await entry(site, undefined);
    const before = site.versionId;
    await site.add();
    const { shown } = await prepareEntry({ log: logOf([first]), author: { did: site.did, identity: { log: site.log } }, change: { name: "New" }, bitcoin: null, wallet: null });
    expect(shown.changes).toEqual(["name"]);
    expect(shown.identityVersion).toEqual({ before, after: site.versionId });
  });
});

describe("a visit to a website", () => {
  const net = (pages: Record<string, Uint8Array | (() => AsyncGenerator<Uint8Array>)>) => {
    const seen: string[] = [];
    const transport = (async ({ url }: { url: URL }) => {
      const name = `${url.hostname}${url.pathname}`;
      seen.push(name);
      const page = Object.hasOwn(pages, name) ? pages[name] : undefined;
      return { status: page ? 200 : 404, headers: {}, body: typeof page === "function" ? page() : (async function* () { if (page) yield page; })() };
    }) as unknown as FetchTransport;
    return { seen, options: { resolve: async () => ["93.184.216.34"], transport } };
  };
  const ownLog = (domain: string) => `${domain}/.well-known/did.jsonl`;
  const visit = (pages: Parameters<typeof net>[0], evidence: { bitcoin?: BitcoinEvidence; identities?: { log: Uint8Array }[]; copies?: Uint8Array[] } = {}) => visitOriginal({ address: "https://evil.example/o/", bitcoin: null, ...evidence }, net(pages).options);

  test("confirms the author's own website", async () => {
    const first = await entry(harbor, undefined);
    const report = await visit({ "evil.example/o/did.jsonl": logOf([first]), [`evil.example/o/files/${digestOf(FILE)}`]: FILE, [ownLog("harbor.example")]: harbor.log });
    expect([report.result, report.confirmed]).toEqual(["verified", true]);
    expect(report.bundle.files).toEqual({ [digestOf(FILE)]: "latest" });
  });

  test("does not confirm one author with another's website (7.5)", async () => {
    const attacker = await Website.at("attacker.example");
    const first = await entry(harbor, undefined, { btc: SAT });
    const forged = copyOf(first);
    (forged.state as JsonObject).author = { did: attacker.did, versionId: attacker.versionId };
    const report = await visit({ "evil.example/o/did.jsonl": logOf([forged]), [ownLog("attacker.example")]: attacker.log }, { bitcoin: bitcoinWith({ sat: SAT, entries: [first] }), identities: [identity(harbor)] });
    expect([report.result, report.author?.did, report.confirmed]).toEqual(["verified", harbor.did, false]);
  });

  test("does not confirm a version that the website does not have yet (7.5)", async () => {
    const site = await Website.at("behind.example");
    const first = await entry(site, undefined, { btc: SAT });
    const old = site.log;
    await site.add();
    const second = await entry(site, first, { name: "New" });
    const report = await visit({ "evil.example/o/did.jsonl": logOf([first]), [ownLog("behind.example")]: old }, { bitcoin: bitcoinWith({ sat: SAT, entries: [first, second] }), identities: [identity(site)] });
    expect([report.result, report.confirmed]).toEqual(["verified", false]);
  });

  test("counts what it was sent, also when it refused it (7.3)", async () => {
    let sent = 0;
    const piece = new Uint8Array(1 << 20);
    async function* flood() {
      for (;;) {
        sent += piece.length;
        yield piece;
      }
    }
    const first = copyOf(await entry(harbor, undefined));
    const more = Array.from({ length: 20 }, (_, i) => ({ state: { resource: { size: 1, digest: digestOf(utf8(`${i}`)) } } }));
    const pages = Object.fromEntries(more.map(({ state }) => [`evil.example/o/files/${state.resource.digest}`, flood]));
    await visit({ ...pages, "evil.example/o/did.jsonl": logOf([first, ...more]) });
    expect(sent).toBeLessThanOrEqual(LIMITS.bundleBytes + 32 * piece.length);
  });

  test("stops in the end (7.3)", async () => {
    const first = copyOf(await entry(harbor, undefined));
    const more = Array.from({ length: 200 }, (_, i) => ({ state: { resource: { size: 1, digest: digestOf(utf8(`${i}`)) } } }));
    const { options, seen } = net({ "evil.example/o/did.jsonl": logOf([first, ...more]) });
    const slow = { ...options, resolve: async () => (await Bun.sleep(10), ["93.184.216.34"]), timeoutMs: 200 };
    const report = await visitOriginal({ address: "https://evil.example/o/", bitcoin: null }, slow);
    expect(seen.length).toBeLessThan(100);
    expect(Object.values(report.bundle.files)).toContain("missing");
  });
});

describe("a bundle", () => {
  const u16 = (n: number) => [n & 255, n >> 8];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  /** A bundle of one stored file, whose headers can say what they like. */
  const zip = ({ mode = 0, host = 3, flags = 0, header = {} as { crc?: number; size?: number } }) => {
    const name = [...utf8("a")];
    const data = [...utf8("hello")];
    const crc = 0x3610a686;
    const sums = [...u32(crc), ...u32(data.length), ...u32(data.length)];
    const own = [...u32(header.crc ?? crc), ...u32(header.size ?? data.length), ...u32(header.size ?? data.length)];
    const local = [...u32(0x04034b50), ...u16(20), ...u16(flags), ...u16(0), ...u32(0), ...own, ...u16(1), ...u16(0), ...name, ...data, ...(flags & 8 ? [...u32(0x08074b50), ...sums] : [])];
    const list = [...u32(0x02014b50), 20, host, ...u16(20), ...u16(flags), ...u16(0), ...u32(0), ...sums, ...u16(1), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32((mode << 16) >>> 0), ...u32(0), ...name];
    return Uint8Array.from([...local, ...list, ...u32(0x06054b50), ...u32(0), ...u16(1), ...u16(1), ...u32(list.length), ...u32(local.length), ...u16(0)]);
  };

  /** "AAAA", packed with a single code for distances that has `bits` bits. 3.2.7 of RFC 1951 allows that only for one bit. */
  const oneDistanceCode = (bits: number) => {
    const out: number[] = [];
    const put = (value: number, count: number) => {
      for (let i = 0; i < count; i++) out.push((value >> i) & 1);
    };
    const code = (value: number, count: number) => {
      for (let i = count - 1; i >= 0; i--) out.push((value >> i) & 1);
    };
    put(1, 1); // the last block
    put(2, 2); // with its own codes
    put(1, 5); // 258 codes for bytes and lengths
    put(0, 5); // one for distances
    put(15, 4); // 19 codes for code lengths: 0 to 15 have four bits each, 16 to 18 none
    for (let i = 0; i < 19; i++) put(i < 3 ? 0 : 4, 3);
    for (let i = 0; i < 258; i++) code(i === 65 ? 1 : i >= 256 ? 2 : 0, 4);
    code(bits, 4);
    code(0, 1); // "A"
    code(3, 2); // three more
    code(0, bits); // from one back
    code(2, 2); // the end
    while (out.length % 8) out.push(0);
    return Uint8Array.from({ length: out.length / 8 }, (_, i) => out.slice(8 * i, 8 * i + 8).reduce((n, bit, k) => n | (bit << k), 0));
  };

  test("opens with ordinary files", () => {
    for (const mode of [0, 0o644, 0o100644]) expect(readZip(zip({ mode })).get("a")).toEqual(utf8("hello"));
    expect(readZip(zip({ flags: 8, header: { crc: 0, size: 0 } })).size).toBe(1);
    expect(readZip(zip({ flags: 8 })).size).toBe(1);
  });

  test("is refused with a link or a device in it, whatever system packed it (6.6)", () => {
    for (const host of [0, 3, 19]) for (const mode of [0o120777, 0o020666, 0o060666, 0o010666, 0o140666]) expect(() => readZip(zip({ mode, host }))).toThrow("6.6");
  });

  test("is refused when a file's own header says something else (6.6)", () => {
    expect(() => readZip(zip({ flags: 8, header: { crc: 1, size: 9 } }))).toThrow("6.6");
    expect(() => readZip(zip({ header: { crc: 0, size: 0 } }))).toThrow("6.6");
  });

  test("unpacks what zlib packs, and refuses a code that is not complete", () => {
    for (const text of ["", "a", "ab".repeat(5_000), Array.from({ length: 3_000 }, (_, i) => String.fromCharCode(33 + ((i * i) % 90))).join("")]) {
      expect(inflate(new Uint8Array(deflateRawSync(utf8(text))), text.length)).toEqual(utf8(text));
    }
    expect(inflate(oneDistanceCode(1), 4)).toEqual(utf8("AAAA"));
    expect(() => inflate(oneDistanceCode(2), 4)).toThrow("not complete");
  });
});

test("only global addresses are fetched from (7.3)", () => {
  for (const address of ["3fff::1", "5f00::1", "100:0:0:1::1", "4000::1", "fec0::1", "::1", "fd00::1", "2001:db8::1", "64:ff9b::a00:1", "::ffff:10.0.0.1"]) expect(isPublicAddress(address), address).toBe(false);
  for (const address of ["2606:4700::1", "2a00:1450::1", "93.184.216.34", "64:ff9b::5db8:d822"]) expect(isPublicAddress(address), address).toBe(true);
});
