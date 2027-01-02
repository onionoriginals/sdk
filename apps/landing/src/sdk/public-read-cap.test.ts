/**
 * Security review (Subq Savant, finding 6a): a public read of a hosted file never buffers more than
 * `maxBytes`. An oversize Content-Length is refused before reading, and a stream that goes past the
 * limit is cancelled as soon as it does (FETCH_TOO_LARGE).
 */
import { describe, expect, test } from "bun:test";
import { readCappedBody } from "./engine";

/** A stream of `count` chunks of `size` bytes that records how many were pulled and whether it was cancelled. */
function counted(count: number, size: number) {
  const seen = { pulled: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.pulled >= count) return controller.close();
      seen.pulled++;
      controller.enqueue(new Uint8Array(size).fill(seen.pulled));
    },
    cancel() {
      seen.cancelled = true;
    },
  }, { highWaterMark: 0 });
  return { body, seen };
}

describe("readCappedBody (finding 6a)", () => {
  test("a stream larger than maxBytes is cancelled without being read to the end", async () => {
    const { body, seen } = counted(1_000, 1024);
    const error = await readCappedBody(new Response(body), "https://host.example/big", 4096).then(() => undefined, (e: unknown) => e);
    expect(error).toMatchObject({ code: "FETCH_TOO_LARGE" });
    expect(seen.cancelled).toBe(true);
    expect(seen.pulled).toBeLessThanOrEqual(6);
  });

  test("an oversize Content-Length is refused before any of the body is read", async () => {
    const { body, seen } = counted(1_000, 1024);
    const res = new Response(body, { headers: { "content-length": "1048576" } });
    const error = await readCappedBody(res, "https://host.example/big", 4096).then(() => undefined, (e: unknown) => e);
    expect(error).toMatchObject({ code: "FETCH_TOO_LARGE" });
    expect(seen.pulled).toBe(0);
  });

  test("a body within the limit is returned byte for byte; a null body is empty", async () => {
    const bytes = new Uint8Array(3000).map((_, i) => i % 251);
    const { body } = (() => {
      let sent = false;
      return { body: new ReadableStream<Uint8Array>({ pull(c) { if (sent) return c.close(); sent = true; c.enqueue(bytes.slice(0, 1000)); c.enqueue(bytes.slice(1000)); } }) };
    })();
    expect(await readCappedBody(new Response(body), "https://host.example/ok", 4096)).toEqual(bytes);
    expect(await readCappedBody(new Response(null), "https://host.example/empty", 4096)).toEqual(new Uint8Array(0));
    // Exactly at the limit is allowed.
    expect((await readCappedBody(new Response(new Uint8Array(4096)), "https://host.example/edge", 4096)).length).toBe(4096);
  });
});
