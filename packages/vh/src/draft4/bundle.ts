/**
 * Bundles: 6.5 and 6.6. A bundle and a folder on a website hold the same
 * things (7.1), so both are checked by `checkFolder`.
 */
import { crc32, writePackageZip } from "../og/package.js";
import { compareFile, judgeOriginal, type Evidence, type FileStatus, type HeldIdentity, type Judged, type Report } from "./check.js";
import { digestOf, openLog, type OriginalEntry } from "./entries.js";
import { inflate } from "./inflate.js";
import { caught, LIMITS, reject } from "./rules.js";

export const LOG_NAME = "did.jsonl";
export const IDENTITY_NAME = "author/did.jsonl";
export const WITNESS_NAME = "author/did-witness.json";
export const FILES_NAME = "files/";

/** What a bundle or a folder holds, by name. */
export type Folder = ReadonlyMap<string, Uint8Array>;

const refuse = (why: string): never => reject("6.6", "BUNDLE_REFUSED", `the bundle was refused: ${why}`);

interface Listed {
  name: string;
  start: number;
  /** Where the next file begins. */
  end: number;
  method: number;
  data: Uint8Array;
  size: number;
  crc: number;
}

/**
 * Open a ZIP file as 6.6 asks: by the list at its end, which has to account
 * for every byte and agree with what stands before each file. Only stored and
 * deflated files are read, and no ZIP64, which nothing within the limits
 * needs. At a limit it stops, and the rest counts as missing (part 10).
 */
export function readZip(bytes: Uint8Array): Folder {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  let end = bytes.length - 22;
  while (end >= 0 && !(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length)) end = end > bytes.length - 65_558 ? end - 1 : -1;
  if (end < 0) refuse("it has no list at its end");
  const count = u16(end + 10);
  const listStart = u32(end + 16);
  if (u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== count) refuse("it is one part of several");
  if (listStart + u32(end + 12) !== end) refuse("its list is not where it says");

  const listed: Listed[] = [];
  const names = new Set<string>();
  let at = listStart;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50) refuse("its list is damaged");
    const [flags, method, crc, packed, size] = [u16(at + 8), u16(at + 10), u32(at + 16), u32(at + 20), u32(at + 24)];
    const nameLength = u16(at + 28);
    const start = u32(at + 42);
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
    const name = nameOf(nameBytes);
    if (names.has(name)) refuse(`the name ${JSON.stringify(name)} is there twice`);
    names.add(name);
    // The kind that Unix gives it, whichever system the list says it was packed on.
    if (![0, 0o100000, 0o040000].includes((u32(at + 38) >>> 16) & 0o170000)) refuse(`${JSON.stringify(name)} is a link, or another thing that is not a file`);
    if (flags & 1) refuse("a file in it is locked");
    if (method !== 0 && method !== 8) refuse("a file in it is packed in a way that is not read");
    at += 46 + nameLength + u16(at + 30) + u16(at + 32);

    // The header that stands before the file has to say the same.
    if (start + 30 > listStart || u32(start) !== 0x04034b50) return refuse("its list points at something that is not a file");
    const from = start + 30 + u16(start + 26) + u16(start + 28);
    let next = from + packed;
    if (next > listStart) refuse("a file in it is cut short");
    const same = u16(start + 26) === nameLength && nameBytes.every((b, k) => bytes[start + 30 + k] === b) && u16(start + 6) === flags && u16(start + 8) === method;
    const agrees = (where: number) => where + 12 <= listStart && u32(where) === crc && u32(where + 4) === packed && u32(where + 8) === size;
    let sizes = agrees(start + 14);
    if (flags & 8 && (sizes || [14, 18, 22].every((k) => u32(start + k) === 0))) {
      // The sizes follow the file, with or without a mark of their own.
      const marked = next + 4 <= listStart && u32(next) === 0x08074b50 && agrees(next + 4);
      sizes = marked || agrees(next);
      next += marked ? 16 : 12;
    }
    if (!same || !sizes) refuse(`its list describes ${JSON.stringify(name)} differently`);
    listed.push({ name, start, end: next, method, data: bytes.subarray(from, from + packed), size, crc });
  }
  if (at !== end) refuse("its list is damaged");
  let covered = 0;
  for (const file of [...listed].sort((a, b) => a.start - b.start)) {
    if (file.start !== covered) refuse("its list leaves something out");
    covered = file.end;
  }
  if (covered !== listStart) refuse("its list leaves something out");

  const folder = new Map<string, Uint8Array>();
  let total = 0;
  for (const { name, method, data, size, crc } of listed) {
    if (name.endsWith("/")) {
      if (size !== 0 || data.length > 2) refuse("a folder in it holds bytes");
      continue;
    }
    total += size;
    if (folder.size === LIMITS.bundleFiles || total > LIMITS.bundleBytes) break;
    if (method === 0 && data.length !== size) refuse("a file in it has another size than its list says");
    const file = method === 0 ? data : inflate(data, size);
    if (crc32(file) !== crc) refuse(`${JSON.stringify(name)} is damaged`);
    folder.set(name, file);
  }
  return folder;
}

function nameOf(bytes: Uint8Array): string {
  let name: string;
  try {
    name = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return refuse("a name in it is not UTF-8");
  }
  if (name === "" || /^(?:\/|[A-Za-z]:)|\\|\0/.test(name) || name.split("/").includes("..")) refuse(`the name ${JSON.stringify(name)} leads outside it`);
  return name;
}

export interface FolderContents {
  log: Uint8Array;
  /** The history of a website identity, and its witness file when it has one. */
  identity?: Uint8Array | null;
  witness?: Uint8Array | null;
  files?: readonly Uint8Array[];
}

/**
 * The names and bytes of a bundle, or of a folder on a website (6.5, 7.1).
 * Refuses a file that the log does not name, and a website author without the
 * history. The signatures are not checked here: check the log first.
 */
export function folderOf({ log, identity, witness, files = [] }: FolderContents): Map<string, Uint8Array> {
  const entries = openLog(log);
  const website = entries[0].state.author.did.startsWith("did:webvh:");
  if (website !== Boolean(identity)) reject("6.5", "BUNDLE_IDENTITY", website ? "the history of the author's website identity is not there" : "a Bitcoin identity is read from Bitcoin and not from a bundle");
  const folder = new Map([[LOG_NAME, log]]);
  if (identity) folder.set(IDENTITY_NAME, identity);
  if (identity && witness) folder.set(WITNESS_NAME, witness);
  const known = new Set(entries.map((e) => `${e.state.resource.digest} ${e.state.resource.size}`));
  for (const file of files) {
    const digest = digestOf(file);
    if (!known.has(`${digest} ${file.length}`)) reject("6.5", "BUNDLE_FILE", "the log does not name one of the files");
    folder.set(FILES_NAME + digest, file);
  }
  return folder;
}

/** Make a bundle. The same contents always give the same bytes. */
export function writeBundle(contents: FolderContents): Uint8Array {
  const folder = folderOf(contents);
  const total = [...folder.values()].reduce((n, file) => n + file.length, 0);
  if (folder.size > LIMITS.bundleFiles || total > LIMITS.bundleBytes) reject("part 10", "BUNDLE_TOO_LARGE", "the bundle would be over 20,000 files or 512 MiB");
  return writePackageZip(Object.fromEntries(folder));
}

export interface BundleReport extends Report {
  bundle: {
    /** 6.6: the bundle was refused, and nothing in it was used. */
    refused: boolean;
    /** Every file that is there or should be, by its digest. */
    files: Record<string, FileStatus | "missing">;
  };
}

/** Evidence without the log, which the bundle or the website holds. */
export type FolderEvidence = Omit<Evidence, "log" | "file">;

/** True for text that can stand in `files/`. Anything else is never looked up. */
const isDigest = (value: unknown): value is string => typeof value === "string" && /^z[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(value);

/** What there is when no log was found. */
export const nothing = (evidence: FolderEvidence, reason: string, refused = false): BundleReport => ({
  result: null, reason, version: null, state: null, author: null, identity: { version: null }, warnings: [], file: null, files: [], bitcoin: null,
  buyer: evidence.sale === undefined || evidence.sale === null ? null : false,
  bundle: { refused, files: {} },
});

const fileStatus = (judged: Judged, name: string, bytes: Uint8Array): FileStatus => {
  const digest = digestOf(bytes);
  return digest === name ? compareFile(judged, bytes, digest).status : "no-match";
};

/** Check what a folder holds. */
export const checkFolder = async (folder: Folder, evidence: FolderEvidence): Promise<BundleReport> => (await judgeFolder(folder, evidence)).report;

/**
 * As `checkFolder`, with the entries that the result is about. `fetchFile`
 * gets a file that is not in the folder yet, by its digest. `identity` says
 * where the author's history in it came from.
 */
export async function judgeFolder(
  folder: Folder,
  evidence: FolderEvidence,
  identity: Omit<HeldIdentity, "log" | "witness"> = {},
  fetchFile?: (digest: string) => Promise<Uint8Array | undefined>,
): Promise<{ report: BundleReport; about: readonly OriginalEntry[] }> {
  const log = folder.get(LOG_NAME);
  if (!log) return { report: nothing(evidence, "there is no log in it"), about: [] };
  const identities = [...(evidence.identities ?? [])];
  const history = folder.get(IDENTITY_NAME);
  if (history) identities.push({ ...identity, log: history, witness: folder.get(WITNESS_NAME) });
  const judged = await judgeOriginal({ ...evidence, log, identities });

  const files: Record<string, FileStatus | "missing"> = {};
  for (const [name, bytes] of folder) {
    if (!name.startsWith(FILES_NAME) || name.length === FILES_NAME.length) continue;
    const digest = name.slice(FILES_NAME.length);
    Object.defineProperty(files, digest, { value: fileStatus(judged, digest, bytes), enumerable: true, configurable: true, writable: true });
  }
  for (const { state: { resource: { digest } } } of judged.about) {
    if (!isDigest(digest) || Object.hasOwn(files, digest)) continue;
    const bytes = await fetchFile?.(digest);
    files[digest] = bytes ? fileStatus(judged, digest, bytes) : "missing";
  }
  return { report: { ...judged.report, bundle: { refused: false, files } }, about: judged.about };
}

/** Open a bundle and check what it holds. It replaces no history that is already held (6.6). */
export async function checkBundle({ bundle, ...evidence }: FolderEvidence & { bundle: Uint8Array }): Promise<BundleReport> {
  let folder: Folder;
  try {
    folder = readZip(bundle);
  } catch (error) {
    return nothing(evidence, caught(error).message, true);
  }
  return checkFolder(folder, evidence);
}

