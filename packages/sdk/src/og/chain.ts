/**
 * Chain access for the did:og anchoring command. Transactions go through a
 * `ChainBackend`: mempool.space's Esplora API by default (mainnet, signet or
 * a URL you give), or Bitcoin Core's RPC on regtest. Inscriptions are read
 * from an ord 0.29.x explorer's JSON API (P9.31). No full node is needed on
 * mainnet or signet.
 */
import type { BitcoinNetwork } from "@originals/vh/og";

export interface Utxo {
  txid: string;
  vout: number;
  value: bigint;
  confirmations: number;
}

export interface ChainBackend {
  readonly name: string;
  utxos(address: string): Promise<Utxo[]>;
  /** Confirm this exact outpoint is unspent, including pending spends when known. */
  isOutpointUnspent?(txid: string, vout: number): Promise<boolean>;
  /** Outputs spent from this address in the backend's active chain and current mempool. */
  addressSpentCount?(address: string): Promise<number>;
  txHex(txid: string): Promise<string>;
  /** Confirmations of a transaction: 0 in the mempool, null when the backend does not see it. */
  txConfirmations(txid: string): Promise<number | null>;
  broadcast(hex: string): Promise<string>;
  tip(): Promise<{ height: number; hash: string }>;
  /** The txids of a block, in order (the transaction index of chain order, P9.13). */
  blockTxids(height: number): Promise<string[]>;
  /** A fee rate in sat/vB for confirmation in about an hour. */
  feeRate(): Promise<number>;
}

export const MEMPOOL_SPACE: Readonly<Record<"mainnet" | "signet" | "testnet", string>> = {
  mainnet: "https://mempool.space/api",
  signet: "https://mempool.space/signet/api",
  testnet: "https://mempool.space/testnet4/api",
};

/**
 * The default ord explorer per network. Only mainnet has one: signet.ordinals.com and
 * testnet4.ordinals.com no longer resolve (checked 2 December 2026), so signet and testnet need
 * `--ord <url>` of an ord 0.29.x server run with --index-sats (OG-ANCHOR.md). ordinals.com itself
 * answers scripts with a Cloudflare challenge at times; `--ord` overrides it too.
 */
export const ORD_EXPLORER: Readonly<Partial<Record<BitcoinNetwork, string>>> = {
  mainnet: "https://ordinals.com",
};

async function ok(r: Response, what: string): Promise<Response> {
  if (!r.ok) {
    const body = await r.text();
    // A bot challenge is not ord's answer: say what to do instead of dumping its HTML.
    if (r.status === 403 && /just a moment|cf-chl|cloudflare/i.test(body)) {
      throw new Error(`${what}: HTTP 403 from a Cloudflare challenge at ${r.url || "the explorer"}, which refuses scripts; run your own ord 0.29.x with --index-sats and pass --ord <url>`);
    }
    throw new Error(`${what}: HTTP ${r.status} ${body.slice(0, 300)}`);
  }
  return r;
}

/** Esplora, as mempool.space serves it. */
export class EsploraBackend implements ChainBackend {
  readonly name: string;
  constructor(private readonly base: string, private readonly fetcher: typeof fetch = fetch) {
    this.name = `esplora:${base}`;
  }
  private get = (path: string) => this.fetcher(`${this.base}${path}`).then((r) => ok(r, `GET ${path}`));
  async utxos(address: string): Promise<Utxo[]> {
    const [list, tip] = await Promise.all([this.get(`/address/${address}/utxo`).then((r) => r.json() as Promise<Array<{ txid: string; vout: number; value: number; status: { confirmed: boolean; block_height?: number } }>>), this.tip()]);
    return list.map((u) => ({ txid: u.txid, vout: u.vout, value: BigInt(u.value), confirmations: u.status.confirmed && u.status.block_height ? tip.height - u.status.block_height + 1 : 0 }));
  }
  async isOutpointUnspent(txid: string, vout: number): Promise<boolean> {
    const outspend = await this.get(`/tx/${txid}/outspend/${vout}`).then((r) => r.json()) as { spent?: unknown };
    return outspend.spent === false;
  }
  async addressSpentCount(address: string): Promise<number> {
    const a = (await this.get(`/address/${address}`).then((r) => r.json())) as { chain_stats?: { spent_txo_count?: unknown }; mempool_stats?: { spent_txo_count?: unknown } };
    const chain = a.chain_stats?.spent_txo_count, mempool = a.mempool_stats?.spent_txo_count;
    const valid = (count: unknown): count is number => typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
    if (!valid(chain) || !valid(mempool) || !Number.isSafeInteger(chain + mempool)) throw new Error(`invalid spent_txo_count for ${address}`);
    return chain + mempool;
  }
  txHex = (txid: string) => this.get(`/tx/${txid}/hex`).then((r) => r.text()).then((t) => t.trim());
  async txConfirmations(txid: string): Promise<number | null> {
    // Not /tx/<txid>/status: mempool.space answers it 200 {"confirmed":false} for a txid it has never seen
    // (mainnet, testnet4 and signet, checked 3 December 2026), which reads as "in the mempool", so broadcast
    // would skip sending. /tx/<txid> is 404 for an unknown transaction and carries the same status.
    const r = await this.fetcher(`${this.base}/tx/${txid}`);
    if (r.status === 404) return null;
    const s = ((await (await ok(r, "tx")).json()) as { status: { confirmed: boolean; block_height?: number } }).status;
    if (!s.confirmed) return 0;
    return (await this.tip()).height - s.block_height! + 1;
  }
  async broadcast(hex: string): Promise<string> {
    const r = await this.fetcher(`${this.base}/tx`, { method: "POST", body: hex, headers: { "content-type": "text/plain" } });
    return (await (await ok(r, "broadcast")).text()).trim();
  }
  async tip() {
    const height = Number(await this.get("/blocks/tip/height").then((r) => r.text()));
    const hash = (await this.get(`/block-height/${height}`).then((r) => r.text())).trim();
    return { height, hash };
  }
  async blockTxids(height: number): Promise<string[]> {
    const hash = (await this.get(`/block-height/${height}`).then((r) => r.text())).trim();
    return this.get(`/block/${hash}/txids`).then((r) => r.json() as Promise<string[]>);
  }
  async feeRate(): Promise<number> {
    const usable = (rate: unknown): rate is number => typeof rate === "number" && Number.isFinite(rate) && rate > 0;
    const recommended = await this.getRecommendedFees();
    if (usable(recommended?.hourFee)) return recommended.hourFee;
    const estimates = await this.get("/fee-estimates").then((r) => r.json()).catch(() => null) as Record<string, unknown> | null;
    const rate = estimates?.["6"];
    if (usable(rate)) return rate;
    throw new Error("STOP: no usable live fee estimate for the six-block target");
  }
  private async getRecommendedFees(): Promise<{ hourFee?: unknown } | null> {
    try {
      const r = await this.fetcher(`${this.base.replace(/\/api$/, "/api/v1")}/fees/recommended`);
      return r.ok ? await r.json() as { hourFee?: unknown } : null;
    } catch {
      return null;
    }
  }
}

/** Bitcoin Core's JSON-RPC, for regtest (txindex=1). */
export class CoreRpcBackend implements ChainBackend {
  readonly name: string;
  private id = 0;
  constructor(private readonly url: string, private readonly auth: string, private readonly fixedFeeRate = 2) {
    this.name = `core-rpc:${url}`;
  }
  async rpc<T>(method: string, params: unknown[] = []): Promise<T> {
    const r = await fetch(this.url, { method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${btoa(this.auth)}` }, body: JSON.stringify({ jsonrpc: "1.0", id: ++this.id, method, params }) });
    const j = (await r.json().catch(() => ({ error: { message: `HTTP ${r.status}` } }))) as { result: T; error?: { message: string } };
    if (j.error) throw new Error(`${method}: ${j.error.message}`);
    return j.result;
  }
  async utxos(address: string): Promise<Utxo[]> {
    const height = await this.rpc<number>("getblockcount");
    const scan = await this.rpc<{ unspents: Array<{ txid: string; vout: number; amount: number; height: number }> }>("scantxoutset", ["start", [`addr(${address})`]]);
    const confirmed = scan.unspents.map((u) => ({ txid: u.txid, vout: u.vout, value: BigInt(Math.round(u.amount * 1e8)), confirmations: height - u.height + 1 }));
    return confirmed;
  }
  async isOutpointUnspent(txid: string, vout: number): Promise<boolean> {
    const out = await this.rpc<{ confirmations?: number } | null>("gettxout", [txid, vout, true]);
    return typeof out?.confirmations === "number" && out.confirmations > 0;
  }
  /**
   * Core has no address index, so this scans every block and the mempool for inputs spending from `address`.
   * Regtest only (a short chain); on any other chain it fails, and a sweep refuses (use --esplora).
   */
  async addressSpentCount(address: string): Promise<number> {
    const info = await this.rpc<{ chain: string; blocks: number }>("getblockchaininfo");
    if (info.chain !== "regtest") throw new Error(`Bitcoin Core RPC counts spends by scanning every block, which is supported on regtest only, not ${info.chain}; use --esplora`);
    type Tx = { vin: Array<{ prevout?: { scriptPubKey?: { address?: string } } }> };
    let n = 0;
    const count = (tx: Tx) => { for (const i of tx.vin) if (i.prevout?.scriptPubKey?.address === address) n++; };
    for (let h = 0; h <= info.blocks; h++) {
      const block = await this.rpc<{ tx: Tx[] }>("getblock", [await this.rpc<string>("getblockhash", [h]), 3]);
      block.tx.forEach(count);
    }
    for (const txid of await this.rpc<string[]>("getrawmempool")) count(await this.rpc<Tx>("getrawtransaction", [txid, 2]));
    return n;
  }
  txHex = (txid: string) => this.rpc<string>("getrawtransaction", [txid, false]);
  async txConfirmations(txid: string): Promise<number | null> {
    try {
      const t = await this.rpc<{ confirmations?: number }>("getrawtransaction", [txid, true]);
      return t.confirmations ?? 0;
    } catch {
      return null;
    }
  }
  broadcast = (hex: string) => this.rpc<string>("sendrawtransaction", [hex]);
  async tip() {
    const height = await this.rpc<number>("getblockcount");
    return { height, hash: await this.rpc<string>("getblockhash", [height]) };
  }
  async blockTxids(height: number): Promise<string[]> {
    const hash = await this.rpc<string>("getblockhash", [height]);
    return (await this.rpc<{ tx: string[] }>("getblock", [hash, 1])).tx;
  }
  feeRate = () => Promise.resolve(this.fixedFeeRate);
}

/** An ord 0.29.x explorer's JSON API (P9.31). */
export class OrdExplorer {
  constructor(readonly base: string, private readonly fetcher: typeof fetch = fetch) {}
  private async json<T>(path: string): Promise<T> {
    const r = await ok(await this.fetcher(`${this.base}${path}`, { headers: { accept: "application/json" } }), `ord ${path}`);
    return r.json() as Promise<T>;
  }
  version = () => this.json<{ version?: string }>("/status").then((s) => s.version ?? "unknown").catch(() => "unknown");
  height = () => this.json<number>("/blockheight");
  async blockhash(height: number): Promise<string> {
    const r = await ok(await this.fetcher(`${this.base}/blockhash/${height}`), "ord blockhash");
    return (await r.text()).trim().replace(/^"|"$/g, "");
  }
  /** The first sat of an output (ord needs --index-sats). */
  async firstSat(outpoint: string): Promise<bigint> {
    const o = await this.json<{ sat_ranges?: Array<[number, number]> | null }>(`/output/${outpoint}`);
    if (!o.sat_ranges?.length) throw new Error(`ord reports no sat ranges for ${outpoint}: is it indexing sats, and has it reached that block?`);
    return BigInt(o.sat_ranges[0][0]);
  }
  output = (outpoint: string) => this.json<{ address?: string | null; outpoint?: string; spent?: boolean; sat_ranges?: Array<[number, number]> | null; inscriptions?: string[] | null }>(`/output/${outpoint}`);
  /** Every inscription on a sat, in ord's order. */
  async satInscriptions(sat: bigint | string): Promise<string[]> {
    const out: string[] = [];
    for (let page = 0; ; page++) {
      const r = await this.json<{ ids: string[]; more: boolean }>(`/r/sat/${sat}/${page}`).catch(async () => ({ ids: (await this.json<{ inscriptions: string[] }>(`/sat/${sat}`)).inscriptions, more: false }));
      out.push(...r.ids);
      if (!r.more) return out;
    }
  }
  inscription = (id: string) => this.json<{ id: string; height: number; sat: number | null; satpoint: string; metaprotocol?: string | null; content_type?: string | null }>(`/inscription/${id}`);
}
