// READ-ONLY pre-flight for Print: is the author DID's log served (HTTP 200, no redirects), is it the
// expected DID at the expected latest version, and does it verify? Optionally, is it byte-for-byte the log
// in a state directory (the one the CLI will sign with)?
//   node packages/sdk/scripts/check-author-log.mjs --did <expected DID> --version <expected latest versionId> <log URL> [<state dir>]
// --did and --version are required: they pin what the operator expects, so a swapped or updated log stops.
// Exit 0: OK. Exit 1: usage. Exit 2: a stop sign. It reads the URL and, if given,
// <state dir>/anchor-state.json; it writes nothing.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkAuthorLog } from "../dist/og/index.js";
import { didWebvhLogUrl } from "@originals/vh/webvh";

const usage = "usage: check-author-log.mjs --did <expected DID> --version <expected latest versionId> <log URL> [<state dir>]";
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const [, v] = args.splice(i, 2);
  return v;
};
const expectedDid = flag("--did");
const expectedVersion = flag("--version");
const [url, state] = args;
if (!url || !expectedDid || !expectedVersion) { console.error(usage); process.exit(1); }
const stop = (why) => { console.error(`STOP: ${why}`); process.exit(2); };

let expectedUrl;
try { expectedUrl = didWebvhLogUrl(expectedDid); } catch { stop(`${expectedDid} is not a did:webvh`); }
if (url !== expectedUrl) stop(`${expectedDid} is served at ${expectedUrl}, not ${url}`);
// Read the state first, so a wrong path stops before any network read.
let author;
if (state) {
  const file = join(state, "anchor-state.json");
  if (!existsSync(file)) stop(`${file} does not exist: check $STATE, or run steps 2 and 2b first`);
  try { author = JSON.parse(readFileSync(file, "utf8")).author; } catch (e) { stop(`${file} could not be read (${e.message})`); }
  if (!author) stop(`${state} has no author yet: run the author step first`);
}

const r = await fetch(url, { redirect: "error" }).catch((e) => stop(`${url} could not be fetched (${e.message})`));
if (r.status !== 200) stop(`${url} answered HTTP ${r.status}, not 200`);
const text = await r.text();
let did;
try { did = JSON.parse(text.split("\n")[0]).state.id; } catch { stop("the served file is not a did:webvh log"); }
if (did !== expectedDid) stop(`the served DID is ${did}, not the expected ${expectedDid}`);
const c = await checkAuthorLog(did, text);
if (!c.ok) stop(`the served log does not verify: ${c.reason}`);
if (c.latestVersionId !== expectedVersion) stop(`the served log's latest version is ${c.latestVersionId}, not the expected ${expectedVersion} (was the DID updated?)`);
console.log(`OK: ${did}\n    served at ${url} (HTTP 200, ${r.headers.get("content-type")}), verifies, latest version ${c.latestVersionId} as expected`);
if (author) {
  if (author.did !== did) stop(`the served DID is ${did}, but ${state} signs as ${author.did}`);
  if (author.versionId !== expectedVersion) stop(`${state} signs at version ${author.versionId}, not the expected ${expectedVersion}`);
  if (author.log !== text) stop(`the served log is not byte-for-byte the author log adopted into ${state}/anchor-state.json`);
  console.log(`OK: it is exactly the author log in ${state}, which the CLI signs with`);
}
