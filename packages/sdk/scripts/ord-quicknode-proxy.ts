// ord 0.29 JSON API -> QuickNode Ordinals & Runes add-on (ord_* JSON-RPC), for `originals-og anchor --ord http://127.0.0.1:8787`.
// Run: bun packages/sdk/scripts/ord-quicknode-proxy.ts  (listens on 127.0.0.1 only; PORT to change the port).
// ordinals.com sits behind a Cloudflare challenge for scripts; QuickNode serves the same ord JSON.
// The endpoint URL (it contains the token) is read from a 0600 file and never printed.
import { readFileSync } from "node:fs";

// The endpoint URL contains its token: read it from a file (mode 0600), never an argument or a log line.
const endpointFile = process.env.QUICKNODE_ENDPOINT_FILE ?? `${process.env.HOME}/originals-keys/quicknode-endpoint`;
const endpoint = readFileSync(endpointFile, "utf8").trim();
let id = 0;
async function rpc(method: string, params: unknown[]): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
  } catch {
    // Never echo the error: a fetch error can carry the URL, and the URL carries the token.
    throw new Error("the QuickNode endpoint could not be reached");
  }
  const j = (await r.json()) as { result?: unknown; error?: { message?: string } };
  if (j.error || !r.ok) throw new Error(`${method}: ${j.error?.message ?? r.status}`);
  return j.result;
}

const routes: Array<[RegExp, (m: RegExpMatchArray) => [string, unknown[]], boolean?]> = [
  [/^\/status$/, () => ["ord_getStatus", []]],
  [/^\/blockheight$/, () => ["ord_getCurrentBlockHeight", []]],
  [/^\/blockhash\/(\d+)$/, (m) => ["ord_getBlockHash", [Number(m[1])]], true],
  [/^\/output\/([0-9a-f]{64}:\d+)$/, (m) => ["ord_getOutput", [m[1]]]],
  [/^\/r\/sat\/(\d+)\/(\d+)$/, (m) => ["ord_getSatRecursive", [m[1], Number(m[2])]]],
  [/^\/sat\/(\d+)$/, (m) => ["ord_getSat", [m[1]]]],
  [/^\/inscription\/([0-9a-f]{64}i\d+)$/, (m) => ["ord_getInscription", [m[1]]]],
];

Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 8787),
  async fetch(req) {
    const path = new URL(req.url).pathname;
    for (const [re, to, text] of routes) {
      const m = path.match(re);
      if (!m) continue;
      const [method, params] = to(m);
      try {
        const result = await rpc(method, params);
        console.log(`${path} -> ${method} ok`);
        return text ? new Response(String(result)) : Response.json(result);
      } catch (e) {
        console.log(`${path} -> ${method} ERROR ${(e as Error).message}`);
        return new Response((e as Error).message, { status: 502 });
      }
    }
    console.log(`${path} -> 404`);
    return new Response("not found", { status: 404 });
  },
});
console.log("ord proxy on 127.0.0.1:" + (process.env.PORT ?? 8787));
