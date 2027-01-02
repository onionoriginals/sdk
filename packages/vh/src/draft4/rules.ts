/**
 * Originals draft 4 (`og:1.0-draft.4`): the method value, the limits of part
 * 10, and the two errors a check can raise. A broken rule is a fault; evidence
 * that the reader was not given is a gap. The two never turn into each other
 * (9.5), so they have different categories. Rule numbers such as 3.6 are the
 * specification's own.
 */
import { OriginalsError } from "../errors.js";

/** The only `method` this module reads and writes (3.3). */
export const METHOD = "og:1.0-draft.4";

/** Part 10, with the nesting of 3.2 and the confirmations of 8.8. */
export const LIMITS = Object.freeze({
  /** One entry, in JCS form. */
  entryBytes: 65_536,
  /** One log, with its entries in JCS form. */
  logBytes: 16 * 1024 * 1024,
  /** One Originals inscription, metadata and body together. */
  inscriptionBytes: 350_000,
  /** Versions of one author identity, counted up to the version an entry names. */
  identityVersions: 1_000,
  fetchedBytes: 64 * 1024 * 1024,
  fetchMs: 15_000,
  bundleFiles: 20_000,
  bundleBytes: 512 * 1024 * 1024,
  depth: 64,
  /** 12.1: the largest push of metadata. */
  pushBytes: 520,
  buyerConfirmations: 6,
});

/** A check that failed, or that could not be made, with the rule it belongs to. */
export class RuleError extends OriginalsError {
  constructor(
    public readonly rule: string,
    code: string,
    message: string,
    missing = false,
  ) {
    super(missing ? "incomplete-evidence" : "invalid-evidence", code, `${message} (${rule})`, { rule });
    this.name = "RuleError";
  }
}

/** A rule is broken: the log is `invalid`, the inscription does not count, or a writer refuses. */
export function reject(rule: string, code: string, message: string): never {
  throw new RuleError(rule, code, message);
}

/** Something the check needs was not given: the result can be no better than `incomplete`. */
export function lacking(rule: string, code: string, message: string): never {
  throw new RuleError(rule, code, message, true);
}

/** What a check raised: a gap in the evidence, or a broken rule. Anything else is a bug and is thrown on. */
export function caught(error: unknown): { gap: boolean; code: string; message: string } {
  if (!(error instanceof OriginalsError)) throw error;
  return { gap: error.category === "incomplete-evidence", code: error.code, message: error.message };
}
