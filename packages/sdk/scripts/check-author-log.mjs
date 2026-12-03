// READ-ONLY pre-flight for Print: is the author DID's log served (HTTP 200, no redirects) and does it verify?
// Optionally, is it byte-for-byte the log in a state directory (the one the CLI will sign with)?
//   node packages/sdk/scripts/check-author-log.mjs <log URL> [<state dir>]
// Exit 0: OK. Exit 2: a stop sign. It reads the URL and, if given, <state dir>/anchor-state.json; it writes nothing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkAuthorLog } from "../dist/og/index.js";

const [url, state] = process.argv.slice(2);
if (!url) { console.error("usage: check-author-log.mjs <log URL> [<state dir>]"); process.exit(1); }
const stop = (why) => { console.error(`STOP: ${why}`); process.exit(2); };
const r = await fetch(url, { redirect: "error" }).catch((e) => stop(`${url} could not be fetched (${e.message})`));
if (r.status !== 200) stop(`${url} answered HTTP ${r.status}, not 200`);
const text = await r.text();
let did;
try { did = JSON.parse(text.split("\n")[0]).state.id; } catch { stop("the served file is not a did:webvh log"); }
const c = await checkAuthorLog(did, text);
if (!c.ok) stop(`the served log does not verify: ${c.reason}`);
console.log(`OK: ${did}\n    served at ${url} (HTTP 200, ${r.headers.get("content-type")}), verifies, latest version ${c.latestVersionId}`);
if (state) {
  const author = JSON.parse(readFileSync(join(state, "anchor-state.json"), "utf8")).author;
  if (!author) stop(`${state} has no author yet: run the author step first`);
  if (author.did !== did) stop(`the served DID is ${did}, but ${state} signs as ${author.did}`);
  if (author.log !== text) stop(`the served log is not byte-for-byte the one in ${state}/did.jsonl`);
  console.log(`OK: it is exactly the author log in ${state}, which the CLI signs with`);
}
