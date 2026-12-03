#!/usr/bin/env node
/**
 * originals-og: anchor a new did:og Original on Bitcoin (plan 051, the
 * mainnet release gate's step b). The owner runs it; it never broadcasts
 * without an explicit confirmation, and never prints the author's keys.
 *
 *   originals-og keygen --out <key file>
 *   originals-og anchor <author|prepare|fund|broadcast|verify|run|sweep> --state <dir> --key <key file> --network <mainnet|signet|testnet|regtest> [options]   (testnet is testnet4)
 *   originals-og alias <inspect|unsigned|verify> --bundle <bundle.zip> [options]
 *   originals-og buyer --original <did:og> --sat <did:btco> --expected-outpoint <txid:vout> [--read-sats <comma list>] [--signer-logs <comma-separated paths>] [--json]
 *
 * Alias (a did:webvh alias for an existing did:og, from logs signed elsewhere; P3.6, P14.29). Takes no key,
 * signs nothing, writes nothing and reads no network; a verified check is not a hosted alias:
 *   alias inspect  --bundle <zip>                                   the bundle's verification and checkpoint
 *   alias unsigned --bundle <zip> --alias <did:webvh> [--time <ISO>] the exact entry for the existing author key to sign
 *   alias verify   --bundle <zip> --entry <one-line .jsonl> --alias-log <did.jsonl> [--json]   exit 0 only when verified
 * See OG-ALIAS.md.
 *
 * Options:
 *   --name <author name>          path segment: did:webvh:<SCID>:<domain>:authors:<name>   (author, run)
 *   --adopt <did.jsonl URL>       author: use a DID already published at that URL instead of creating one;
 *                                 the key file's assertion key must be that DID's assertion key
 *   --domain <domain>             default originals.build                                     (author, run)
 *   --file <path> --media-type <type> [--title <name>] [--body preview|full|none] [--preview <file>]
 *   --holder <address>            the ordinals-capable address that receives the sat      (prepare, run)
 *   --fee-rate <sat/vB> --postage <sats>   default: the live rate (mempool.space hourFee) at prepare
 *   --max-fee-rate <sat/vB>       stop, before signing or sending, when the rate is above this: prepare checks the
 *                                 rate it locks in; fund and broadcast check that locked rate and the live rate
 *                                 again (required on mainnet)
 * Flags are `--flag value`; `--flag=value` and unknown flags are refused. `anchor run` is refused on mainnet.
 *   --esplora <url>               default mempool.space for the network
 *   --rpc-url <url> --rpc-auth <user:pass>   Bitcoin Core RPC instead of Esplora (regtest)
 *   --ord <url>                   ord 0.29.x explorer (--index-sats); default ordinals.com on mainnet, required elsewhere
 *   --out <path>                  where verify writes last-run.json (default <state>/last-run.json)
 *   --min-confirmations <n>       confirmations of the final reveal verify waits for (default 6, so the publication
 *                                 history meets the transfer check's depth, P7.22; the sat transfer is not checked)
 *   --yes                         do not ask before signing (never used for mainnet by default)
 *   --to <address> [--send]       sweep (recovery): send what the funding address holds to <address>; without
 *                                 --send it only shows the transaction. Refused once a commit was sent.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseBtco, presentationWarnings, type BitcoinNetwork, type BodyMode } from "@originals/vh/og";
import { CoreRpcBackend, EsploraBackend, MEMPOOL_SPACE, ORD_EXPLORER, OrdExplorer, type ChainBackend } from "./chain.js";
import { generateKeyFile } from "./keys.js";
import { stepAdoptAuthor, stepAuthor, stepBroadcast, stepFund, stepPrepare, stepSweep, stepVerify, type Ctx } from "./anchor.js";
import { checkBuyer, type BuyerCheck } from "./buyer.js";
import { aliasSigningRequest, bundleEvidence, checkBundleAlias, describeAliasCheck, inspectBundle } from "./alias.js";

/**
 * Every flag this command reads. Anything else stops the command before it does anything: a misspelt
 * safety flag (e.g. `--max-feerate`) must never be silently ignored.
 */
export const KNOWN_FLAGS: ReadonlySet<string> = new Set([
  // anchor
  "state", "key", "network", "name", "adopt", "domain", "file", "media-type", "title", "body", "preview", "holder",
  "fee-rate", "postage", "max-fee-rate", "esplora", "rpc-url", "rpc-auth", "ord", "out", "min-confirmations", "yes",
  "to", "send", "poll-ms",
  // buyer
  "original", "sat", "expected-outpoint", "read-sats", "signer-logs", "json",
  // alias
  "bundle", "alias", "entry", "alias-log", "time",
]);

/**
 * `--flag value` or a bare `--flag`. A word after a flag is its value; `--flag=value` is refused (it would
 * otherwise read as an unknown flag named "flag=value"), and so is any flag not in KNOWN_FLAGS.
 */
export function args(argv: string[]): { positional: string[]; flags: Map<string, string | true> } {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const name = a.slice(2);
      if (name.includes("=")) throw new Error(`${a}: write --${name.slice(0, name.indexOf("="))} <value> (a space, not "=")`);
      if (!KNOWN_FLAGS.has(name)) throw new Error(`unknown flag ${a}`);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) flags.set(a.slice(2), true);
      else {
        flags.set(a.slice(2), next);
        i++;
      }
    } else positional.push(a);
  }
  return { positional, flags };
}

function need(flags: Map<string, string | true>, name: string): string {
  const v = flags.get(name);
  if (typeof v !== "string") throw new Error(`--${name} is required`);
  return v;
}

function positiveNumber(v: string | true | undefined, name: string): number {
  const n = Number(v);
  if (typeof v !== "string" || !Number.isFinite(n) || n <= 0) throw new Error(`${name} needs a positive number of sat/vB`);
  return n;
}

export function backendsFrom(flags: Map<string, string | true>, network: BitcoinNetwork): { chain: ChainBackend; ord: OrdExplorer } {
  const rpc = flags.get("rpc-url");
  let chain: ChainBackend;
  if (typeof rpc === "string") chain = new CoreRpcBackend(rpc, need(flags, "rpc-auth"), flags.has("fee-rate") ? positiveNumber(flags.get("fee-rate"), "--fee-rate") : 2);
  else {
    const esplora = flags.get("esplora");
    const base = typeof esplora === "string" ? esplora : network === "regtest" ? undefined : MEMPOOL_SPACE[network];
    if (!base) throw new Error("regtest needs --rpc-url and --rpc-auth, or --esplora");
    chain = new EsploraBackend(base);
  }
  const ordUrl = flags.get("ord");
  const ordBase = typeof ordUrl === "string" ? ordUrl : ORD_EXPLORER[network];
  if (!ordBase) throw new Error(`${network} needs --ord <url of an ord 0.29.x server run with --index-sats>; there is no public default for it`);
  return { chain, ord: new OrdExplorer(ordBase.replace(/\/$/, "")) };
}

export async function main(argv: string[]): Promise<number> {
  const { positional, flags } = args(argv);
  const [command, step] = positional;
  if (command === "keygen") {
    const out = need(flags, "out");
    generateKeyFile(out);
    console.log(`Wrote a new author key file to ${out} (mode 0600). Keep it out of any repository; it is never printed.`);
    return 0;
  }
  if (command === "alias") return aliasCommand(step, flags);
  if (command === "buyer") return buyerCommand(flags);
  if (command !== "anchor" || !step) {
    console.error("usage: originals-og keygen --out <file> | originals-og buyer --original <did:og> --sat <did:btco> --expected-outpoint <txid:vout> ... | originals-og anchor <author|prepare|fund|broadcast|verify|run|sweep> --state <dir> --key <file> --network <network> ... | originals-og alias <inspect|unsigned|verify> --bundle <zip> ...");
    return 2;
  }
  const network = need(flags, "network") as BitcoinNetwork;
  if (!["mainnet", "signet", "testnet", "regtest"].includes(network)) throw new Error(`unknown network ${network}`);
  // Mainnet: checked before any network read, key read or state change.
  if (network === "mainnet") {
    if (step === "run") throw new Error("anchor run is refused on mainnet: run author, prepare, fund, broadcast and verify one at a time (docs/release/print-mainnet-runbook.md)");
    if (!flags.has("max-fee-rate")) throw new Error("--max-fee-rate <sat/vB> is required on mainnet");
    positiveNumber(flags.get("max-fee-rate"), "--max-fee-rate");
  }
  const answers = confirmations(process.stdin, process.stdout, { mainnet: network === "mainnet" });
  const yes = flags.get("yes") === true;
  const ctx: Ctx = {
    stateDir: need(flags, "state"),
    keyFile: need(flags, "key"),
    network,
    ...backendsFrom(flags, network),
    io: {
      say: (l) => console.log(l),
      confirm: async (q) => {
        if (yes && network !== "mainnet") return true;
        return answers.confirm(q);
      },
      // D24: never answered by --yes or by anything typed before the warning was shown. A terminal holds
      // an unfinished line until Enter, so only a code printed with the warning can confirm it.
      confirmRouteWarning: (q) => answers.confirm(q, { fresh: true, expect: randomBytes(3).toString("hex") }),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
    pollMs: Number(flags.get("poll-ms") ?? 15_000),
    ...(flags.has("max-fee-rate") ? { maxFeeRate: positiveNumber(flags.get("max-fee-rate"), "--max-fee-rate") } : {}),
  };
  // --fee-rate with no value (or not a positive number) is an error, never Number(true) === 1.
  const feeRateFlag = () => (flags.has("fee-rate") ? positiveNumber(flags.get("fee-rate"), "--fee-rate") : undefined);
  const prepare = () => stepPrepare(ctx, {
    file: need(flags, "file"), mediaType: need(flags, "media-type"), name: flags.get("title") as string | undefined,
    body: flags.get("body") as BodyMode | undefined, previewFile: flags.get("preview") as string | undefined,
    holder: need(flags, "holder"), feeRate: feeRateFlag(),
    postage: flags.has("postage") ? BigInt(flags.get("postage") as string) : undefined,
  });
  const verifyOpts = () => ({ out: flags.get("out") as string | undefined, minConfirmations: flags.has("min-confirmations") ? Number(flags.get("min-confirmations")) : undefined });
  // --adopt <did.jsonl URL>: sign as an author DID already published (its key file must hold its assertion key).
  const author = () => typeof flags.get("adopt") === "string"
    ? stepAdoptAuthor(ctx, flags.get("adopt") as string)
    : stepAuthor(ctx, { name: need(flags, "name"), domain: flags.get("domain") as string | undefined });
  try {
    if (step === "author") await author();
    else if (step === "prepare") await prepare();
    else if (step === "fund") await stepFund(ctx, { yes: yes && network !== "mainnet" });
    else if (step === "broadcast") await stepBroadcast(ctx);
    else if (step === "sweep") await stepSweep(ctx, { to: need(flags, "to"), feeRate: feeRateFlag(), send: flags.get("send") === true });
    else if (step === "verify") return (await stepVerify(ctx, verifyOpts())).passed ? 0 : 1;
    else if (step === "run") {
      await author();
      await prepare();
      await stepFund(ctx, { yes: yes && network !== "mainnet" });
      await stepBroadcast(ctx);
      return (await stepVerify(ctx, verifyOpts())).passed ? 0 : 1;
    } else throw new Error(`unknown step ${step}`);
    return 0;
  } finally {
    answers.close();
  }
}

/** Read-only buyer path. Exit zero requires both the history policy and exact purchase output. */
export async function buyerCommand(
  flags: Map<string, string | true>,
  out: (line: string) => void = (l) => console.log(l),
  openBackends: typeof backendsFrom = backendsFrom,
): Promise<number> {
  const sat = need(flags, "sat");
  const parsed = parseBtco(sat);
  if (!parsed) throw new Error("--sat must be a canonical did:btco");
  const list = (name: string): string[] => flags.has(name) ? need(flags, name).split(",") : [];
  const result = await checkBuyer({
    original: need(flags, "original"),
    sat,
    expectedOutpoint: need(flags, "expected-outpoint"),
    extraSats: list("read-sats"),
    signerHistories: list("signer-logs").map((path, index) => ({
      kind: "signer-history", source: `supplied-signer:${index + 1}`, bytes: new Uint8Array(readFileSync(path)),
    })),
    ...openBackends(flags, parsed.network),
  });
  out(flags.get("json") === true ? JSON.stringify(result, null, 2) : describeBuyerCheck(result));
  return result.publicationHistory.status === "passes" && result.purchaseOutput.result === "matches" ? 0 : 1;
}

export function describeBuyerCheck(result: BuyerCheck): string {
  const history = result.publicationHistory;
  const output = result.purchaseOutput;
  const lifecycle = result.report && "lifecycle" in result.report.axes && result.report.axes.lifecycle === "deactivated"
    ? "\nThe Original is deactivated." : "";
  const bitcoin = result.report?.bitcoin;
  const warnings = [
    ...result.signerWarnings.map((did) => `Warning: signer ${did} shares the holder output.`),
    ...(result.report ? presentationWarnings(result.report).map((w) => w.message) : []),
    ...(bitcoin?.unverifiable ?? []).map((u) => `Unverifiable publication: ${u.inscription}.`),
    ...(bitcoin?.waiting ?? []).map((w) => `Waiting publication: ${w.inscription}.`),
  ];
  return [
    `Publication history: ${history.status}${history.status === "unavailable" ? ` (${history.reason})` : ""}.${lifecycle}`,
    `Expected purchase output: ${output.result}${"reason" in output ? ` (${output.reason})` : ""}.`,
    ...(bitcoin ? [
      `Observed holder output: ${bitcoin.holder.outpoint ?? "not observed"}; holder uniqueness: ${JSON.stringify(bitcoin.holder.uniqueness)}.`,
    ] : []),
    ...(history.status === "passes" || history.status === "fails" ? [] : ["No purchase report was produced when classification was unavailable."]),
    "These checks do not establish settlement of the transfer transaction or completeness beyond the supplied reads.",
    ...warnings,
  ].filter(Boolean).join("\n");
}

/** `originals-og alias …`: read-only, key-free checks of a did:webvh alias for an existing did:og (alias.ts). */
export async function aliasCommand(step: string | undefined, flags: Map<string, string | true>, out: (line: string) => void = (l) => console.log(l)): Promise<number> {
  const bundlePath = need(flags, "bundle");
  const evidence = bundleEvidence(new Uint8Array(readFileSync(bundlePath)), bundlePath.split("/").pop());
  if (step === "inspect") {
    const b = await inspectBundle(evidence);
    out(JSON.stringify({ original: evidence.original, axes: b.report.axes, entries: b.report.entries.map((e) => `${e.versionId} ${e.status}`), checkpoint: b.checkpoint, author: b.author, aliases: b.aliases, resource: b.resource, aliasable: b.problem ?? true }, null, 2));
    return b.report.axes.outcome === "invalid" || b.report.axes.outcome === "unsupported" ? 1 : 0;
  }
  if (step === "unsigned") {
    const time = flags.get("time");
    const req = await aliasSigningRequest(evidence, need(flags, "alias"), typeof time === "string" ? () => new Date(time) : undefined);
    console.error(`# extends ${req.checkpoint}; the existing author key signs it as ${req.verificationMethod}`);
    out(JSON.stringify(req.unsigned));
    return 0;
  }
  if (step === "verify") {
    const r = await checkBundleAlias({ evidence, entry: readFileSync(need(flags, "entry")), aliasLog: readFileSync(need(flags, "alias-log")) });
    const { report: _r, ...summary } = r;
    out(flags.get("json") === true ? JSON.stringify(summary, null, 2) : describeAliasCheck(r));
    return r.status === "verified" ? 0 : 1;
  }
  throw new Error("usage: originals-og alias <inspect|unsigned|verify> --bundle <zip> [--alias <did:webvh>] [--entry <file> --alias-log <file>]");
}

/**
 * Answers to the command's confirmations, one line each. Lines that arrive while a step is still
 * waiting (for the funding output, say) are kept for the next question, and the end of input is a
 * "no", never an error. On mainnet every answer has to be typed at a terminal after its question is
 * shown: piped input and lines typed ahead are refused, so nothing confirms a mainnet broadcast but a
 * person reading the question. A question asked with `{fresh: true}` (a routing warning, P5.13) gets
 * the same treatment on every network. With `expect`, only that exact text answers it: a code printed
 * with the question cannot have been typed before it, even at a terminal that holds an unfinished line.
 */
export function confirmations(input: NodeJS.ReadableStream & { isTTY?: boolean }, output: NodeJS.WritableStream, options: { mainnet: boolean }) {
  const rl = createInterface({ input, terminal: false });
  const queued: string[] = [];
  let waiting: ((line: string | null) => void) | undefined;
  let ended = false;
  // Whether input holds a partial line (text after the last line feed). Readline keeps it and emits it
  // later as a line, so a question that must not take earlier input also discards that line (D24).
  let partial = false;
  let skipPartial = false;
  input.on("data", (chunk: Buffer | string) => {
    const text = String(chunk);
    const nl = Math.max(text.lastIndexOf("\n"), text.lastIndexOf("\r"));
    partial = nl === -1 ? partial || text.length > 0 : nl < text.length - 1;
  });
  rl.on("line", (line) => {
    if (skipPartial) {
      skipPartial = false;
      partial = false;
      return;
    }
    if (waiting) {
      const w = waiting;
      waiting = undefined;
      w(line);
    } else queued.push(line);
  });
  rl.on("close", () => {
    ended = true;
    waiting?.(null);
    waiting = undefined;
  });
  return {
    async confirm(question: string, ask: { fresh?: boolean; expect?: string } = {}): Promise<boolean> {
      if (options.mainnet && !input.isTTY) {
        output.write(`${question}\nOn mainnet the answer has to be typed at a terminal; standard input is not one, so this is a no.\n`);
        return false;
      }
      if (options.mainnet || ask.fresh) {
        // Typed ahead of the question, whole lines or a partial one: not an answer to it.
        queued.length = 0;
        skipPartial = partial;
      }
      const expected = ask.expect ?? "yes";
      output.write(`${question} Type "${expected}" to continue: `);
      const line = queued.length > 0 ? queued.shift()! : ended ? null : await new Promise<string | null>((r) => { waiting = r; });
      if (line === null) output.write("\n(no answer: input ended)\n");
      return line?.trim() === expected;
    },
    close: () => rl.close(),
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("/og/cli.js") || process.argv[1]?.endsWith("/og/cli.ts")) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error: Error) => {
    console.error(`originals-og: ${error.message}`);
    process.exit(1);
  });
}
