/**
 * What counts on Bitcoin: part 8 and 12.1. This works on what a Bitcoin index
 * returned. It reaches no index itself.
 */
import { isJsonObject, type JsonObject, type JsonValue } from "../json/index.js";
import { decodeCbor } from "../originals/cbor.js";
import { readCbor } from "./cbor.js";
import { checkEntries, checkSize, digestOf, type OriginalEntry } from "./entries.js";
import { checkAuthor, historiesOf, notInUse, type IdentityHistory, type IdentityVersion, type SignedBy } from "./identity.js";
import { caught, LIMITS, reject } from "./rules.js";

/** One inscription on a sat, as the index gives it. */
export interface Inscription {
  /** The sat it is on, as `did:btco`. */
  sat: string;
  block: number;
  /** The place of its transaction in the block. */
  tx: number;
  /** Its own place in the transaction. */
  index: number;
  metaprotocol: string | null;
  contentType: string | null;
  /** The metadata, with its pushes joined. */
  metadata: Uint8Array | null;
  body: Uint8Array | null;
  /** The names of any other fields it has, such as `pointer`, `parent`, `delegate` or `contentEncoding`. */
  others: readonly string[];
}

/** What was read from Bitcoin. A sat that is not in `unread` has been read in full. */
export interface BitcoinEvidence {
  /** The block that was read up to. */
  tip: number;
  /** The name of the Bitcoin index that was used (9.2). */
  index: string;
  /** Whether every Originals inscription through `tip` was looked for (8.5). */
  searched: boolean;
  /** Sats that could not be read. */
  unread: readonly string[];
  /** Who holds each sat. */
  holders: Readonly<Record<string, string>>;
  inscriptions: readonly Inscription[];
}

type Place = Pick<Inscription, "block" | "tx" | "index">;
/** Chain order: block, then transaction, then place in the transaction. */
export const chainOrder = (a: Place, b: Place): number => a.block - b.block || a.tx - b.tx || a.index - b.index;

/** The log that has counted on one sat, and where reading stopped. */
export interface Claim {
  sat: string;
  /** The entries that counted. */
  log: OriginalEntry[];
  /** Their size, as part 10 counts it. */
  size: number;
  /** The inscriptions that counted, in chain order. */
  counted: Inscription[];
  /** Who signed the last entry that counted. */
  signedBy?: SignedBy;
  /** 8.6: the inscription that could not be checked yet, and why. Nothing after it was read. */
  stopped?: { at: Inscription; why: string };
}

/** A DID document on a Bitcoin identity's sat. Any CBOR that did:btco allows is read, so that no later version is overlooked. */
function identityDocument(metadata: Uint8Array | null, did: string): JsonObject | undefined {
  if (!metadata) return undefined;
  let value: JsonValue;
  try {
    value = decodeCbor(metadata, { shortest: false });
  } catch (error) {
    caught(error);
    return undefined;
  }
  return isJsonObject(value) && value.id === did ? value : undefined;
}

/** The evidence of one check, indexed. Everything worked out from it is worked out once. */
export class World {
  private readonly sats = new Map<string, Inscription[]>();
  private readonly unread: ReadonlySet<string>;
  private readonly claims = new Map<string, Claim>();
  private readonly identities = new Map<string, { versions: IdentityHistory; places: Place[]; starts: Map<number, IdentityHistory> }>();
  private readonly websitesOf = new Map<string, IdentityHistory[]>();

  constructor(
    public readonly bitcoin: BitcoinEvidence | null,
    public readonly websites: readonly IdentityHistory[],
  ) {
    this.unread = new Set(bitcoin?.unread);
    for (const inscription of [...(bitcoin?.inscriptions ?? [])].sort(chainOrder)) {
      if (inscription.block > bitcoin!.tip) continue;
      const list = this.sats.get(inscription.sat);
      if (list) list.push(inscription);
      else this.sats.set(inscription.sat, [inscription]);
    }
  }

  /** True when a sat could not be read. With nothing from Bitcoin, that is every sat. */
  isUnread(sat: string): boolean {
    return this.bitcoin === null || this.unread.has(sat);
  }

  get unreadSats(): string[] {
    return [...this.unread].sort();
  }

  /** The Originals inscriptions on a sat, in chain order. */
  originalsOn(sat: string): Inscription[] {
    return (this.sats.get(sat) ?? []).filter((i) => i.metaprotocol === "og");
  }

  /** The versions of a Bitcoin identity (4.1), or only those before a place in the chain. */
  bitcoinIdentity(did: string, before?: Place): IdentityHistory {
    let held = this.identities.get(did);
    if (!held) {
      const versions: IdentityVersion[] = [];
      const places: Place[] = [];
      for (const [number, inscription] of (this.sats.get(did) ?? []).entries()) {
        const document = identityDocument(inscription.metadata, did);
        if (!document) continue;
        const ended = document.deactivated === true;
        versions.push({ versionId: `${did}/${number}`, document, ended, controlKeys: [] });
        places.push(inscription);
        if (ended) break;
      }
      this.identities.set(did, (held = { versions, places, starts: new Map() }));
    }
    const { versions, places, starts } = held;
    let count = versions.length;
    while (before && count > 0 && chainOrder(places[count - 1], before) >= 0) count--;
    if (count === versions.length) return versions;
    // The same start is given back each time, so that what was worked out from it is not worked out again.
    let start = starts.get(count);
    if (!start) starts.set(count, (start = versions.slice(0, count)));
    return start;
  }

  /** Every history held of an author's identity, or undefined when its sat could not be read. */
  histories(did: string, before?: Place): IdentityHistory[] | undefined {
    if (did.startsWith("did:btco:")) return this.isUnread(did) ? undefined : [this.bitcoinIdentity(did, before)];
    let found = this.websitesOf.get(did);
    if (!found) this.websitesOf.set(did, (found = historiesOf(did, this.websites)));
    return found;
  }

  /** Part 4 for entries that are not on Bitcoin, or that were inscribed at `place`. */
  author(entries: readonly OriginalEntry[], earlier: readonly OriginalEntry[] = [], place?: Place): SignedBy {
    const { did } = [...earlier, ...entries][0].state.author;
    const histories = this.histories(did, place);
    // 8.6: on Bitcoin, a version that is not on a sat that was read in full does not exist.
    return checkAuthor(entries, earlier, histories, place !== undefined && histories !== undefined && did.startsWith("did:btco:"));
  }

  /** 8.3: what has counted on a sat. */
  claim(sat: string): Claim {
    let claim = this.claims.get(sat);
    if (!claim) {
      claim = this.readSat(sat);
      this.claims.set(sat, claim);
    }
    return claim;
  }

  /** The claims of every sat that holds an Originals inscription and could be read. */
  allClaims(): Claim[] {
    return [...this.sats.keys()].filter((sat) => !this.isUnread(sat) && this.originalsOn(sat).length > 0).map((sat) => this.claim(sat));
  }

  /** Refuse a log that has fallen behind, or gone another way than, what has counted for it on Bitcoin. */
  assertCarriesOn(log: readonly OriginalEntry[]): void {
    for (const { sat, log: counted } of this.allClaims()) {
      if (counted[0]?.state.id !== log[0].state.id) continue;
      if (counted.some((e, i) => log[i]?.versionId !== e.versionId)) reject("8.3", "NOT_CARRYING_ON", `the log does not carry on from what has counted on ${sat}`);
    }
  }

  private readSat(sat: string): Claim {
    const claim: Claim = { sat, log: [], size: 0, counted: [] };
    for (const inscription of this.originalsOn(sat)) {
      try {
        const { entries, signedBy, size } = this.checkInscription(inscription, claim.log, claim.size);
        claim.log.push(...entries);
        claim.size = size;
        claim.counted.push(inscription);
        claim.signedBy = signedBy;
      } catch (error) {
        const { gap, message } = caught(error);
        if (!gap) continue;
        claim.stopped = { at: inscription, why: message };
        break;
      }
    }
    return claim;
  }

  /** 8.3 and 12.1 for one inscription that would carry on from `log`, which has the size `before`. */
  private checkInscription(inscription: Inscription, log: readonly OriginalEntry[], before: number): { entries: OriginalEntry[]; signedBy: SignedBy; size: number } {
    const { sat, metadata, body, contentType } = inscription;
    if (inscription.others.length > 0) reject("12.1", "INSCRIPTION_FIELD", `it has a field that is not allowed: ${inscription.others.join(", ")}`);
    if (!metadata) return reject("12.1", "INSCRIPTION_METADATA", "it has no metadata");
    if (metadata.length + (body?.length ?? 0) > LIMITS.inscriptionBytes) reject("part 10", "INSCRIPTION_TOO_LARGE", "it is over 350,000 bytes");
    const value = readCbor(metadata);
    if (!isJsonObject(value) || !Array.isArray(value.entries) || Object.keys(value).length !== 1) return reject("12.1", "INSCRIPTION_METADATA", "its metadata is not a list of entries");
    const entries = checkEntries(value.entries, log.at(-1));
    const { btc, resource } = entries[entries.length - 1].state;
    if (btc !== sat) reject("8.3", "OTHER_SAT", "its last entry does not name this sat");
    if (contentType !== (body ? resource.mediaType : null)) reject("12.1", "CONTENT_TYPE", "its content type is not that of the file in it");
    if (body && (body.length !== resource.size || digestOf(body) !== resource.digest)) reject("12.1", "BODY", "its body is not the file that the last entry names");
    const size = checkSize(entries as unknown as JsonObject[], before);
    const signedBy = this.author(entries, log, inscription);
    if (entries[0].state.author.did.startsWith("did:btco:")) {
      const why = notInUse(signedBy);
      if (why) reject("8.4", "KEY_NOT_IN_USE", why);
    }
    return { entries, signedBy, size };
  }

  /**
   * 8.5: where reading a sat stopped before anything counted, the first
   * inscription from there on that starts the Original `id` and is not known
   * to fail.
   */
  uncheckedClaim(sat: string, id: string): Inscription | undefined {
    const { stopped, log } = this.claim(sat);
    if (!stopped || log.length > 0) return undefined;
    return this.originalsOn(sat).find((inscription) => {
      if (chainOrder(inscription, stopped.at) < 0) return false;
      try {
        this.checkInscription(inscription, [], 0);
      } catch (error) {
        if (!caught(error).gap) return false;
      }
      const { entries } = readCbor(inscription.metadata!) as { entries: unknown };
      return (entries as OriginalEntry[])[0].state.id === id;
    });
  }
}
