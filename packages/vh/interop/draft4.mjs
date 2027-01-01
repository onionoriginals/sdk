/**
 * Runs `@originals/vh/draft4` under the conformance suite of originals-spec,
 * which has its own protocol (conformance/README.md there). Build first, then:
 *
 *   node conformance/run.mjs --adapter <this file>
 */
import { createServer } from "node:http";
import https from "node:https";
import { OriginalsError } from "../dist/index.js";
import * as og from "../dist/draft4/index.js";

const WARNINGS = ["branches", "copy-not-used", "copy-not-counted", "copy-fault", "histories-disagree", "key-removed", "claim-unchecked", "not-searched", "sat-taken", "sat-unread", "test-network", "ended", "not-on-bitcoin"];

const held = (identities) => (identities ?? []).map((log) => ({ log, from: "the suite" }));
const evidence = ({ identities, ...rest }) => ({ ...rest, identities: held(identities) });
const report = (r) => ({ ...r, warnings: r.warnings.map((w) => w.code).filter((code) => WARNINGS.includes(code)) });

const bundled = ({ confirmed, ...r }) => ({ ...report(r), ...(r.author && { author: { ...r.author, ...(confirmed !== undefined && { confirmed }) } }) });

/** The made-up internet of a case: every address is checked as usual, and only then led to a port on this machine. */
function network({ authority, lookup, connect }) {
  const asked = {};
  return {
    resolve: async (name) => {
      const answers = Object.hasOwn(lookup, name) ? lookup[name] : [[]];
      const n = (asked[name] = (asked[name] ?? -1) + 1);
      return answers[Math.min(n, answers.length - 1)];
    },
    transport: ({ url, address, signal }) =>
      new Promise((done, failed) => {
        if (!connect[address]) return failed(new Error(`nothing answers at ${address}`));
        const literal = /^[\d.]+$|^\[/.test(url.hostname);
        const request = https.request(
          { host: "127.0.0.1", port: connect[address], servername: literal ? "" : url.hostname, ca: authority, path: url.pathname + url.search, headers: { host: url.host }, signal, agent: false },
          (response) => done({ status: response.statusCode, headers: response.headers, body: response }),
        );
        request.on("error", failed);
        request.end();
      }),
  };
}

/** What a program will not do is an answer here, and not a fault of the program. */
const orRefused = (call) => async (request) => {
  try {
    return await call(request);
  } catch (error) {
    if (error instanceof OriginalsError) return { refused: error.message };
    throw error;
  }
};

const SUITE_OF = { Ed25519: "eddsa-jcs-2022", "ML-DSA-44": "mldsa44-jcs-2024" };

export default () => ({
  name: "@originals/vh/draft4",
  tells: ["name-a-sat-soon", "whole-history", "cost", "public-for-good", "same-output"],
  check: async (e) => report(await og.checkOriginal(evidence(e))),
  document: (entry) => og.didDocument(entry.state),
  bundle: async (e) => bundled(await og.checkBundle(evidence(e))),
  visit: async ({ fetch, network: net, ...e }) => bundled(await og.visitOriginal(evidence(e), { fetch, ...network(net) })),
  folder: (did) => ({ url: og.folderUrl(did) }),
  serve: async (contents) => {
    const files = og.servedFolder(contents);
    const server = createServer((request, response) => {
      const file = files.get(request.url.slice(1));
      if (!file) return response.writeHead(404).end();
      response.writeHead(200, { ...file.headers, "Content-Length": file.body.length }).end(request.method === "HEAD" ? undefined : file.body);
    });
    await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
    server.unref();
    return { url: `http://127.0.0.1:${server.address().port}/` };
  },
  write: orRefused(async ({ author: { did, history, keys }, ...request }) => {
    const draft = await og.prepareEntry({ ...request, author: { did, identity: history && { log: history } } });
    const { log } = await og.signEntry(draft, keys.map(({ id, type, seed }) => og.keyFromSeed(id, SUITE_OF[type], seed)));
    return { log, tells: draft.tells, shown: { original: draft.shown.original, changes: draft.shown.changes } };
  }),
  carry: orRefused(({ file, mediaType, log }) => og.carryLog(file, mediaType, log)),
  pack: orRefused((contents) => ({ bundle: og.writeBundle(contents) })),
  inscribe: orRefused(async ({ identities, ...request }) => {
    const { inscriptions, tells } = await og.planInscriptions({ ...request, identities: held(identities) });
    return { inscriptions: inscriptions.map((i) => ({ ...i, others: [] })), tells };
  }),
});
