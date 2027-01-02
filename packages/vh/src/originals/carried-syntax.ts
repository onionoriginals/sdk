/**
 * P14.16 (originals-spec PR 64 at 940c6d4; owner decision, 13 November
 * 2026): a writer places a text block only where the host format's parser
 * reads it as a comment. Parsed under the version's own syntax, the appended
 * block must be a separate comment and nothing else; the writer refuses
 * otherwise, or when it has no parser for that syntax (`no-parser`).
 * `text/plain` has no comment and no such check. The test is the parse of the
 * resulting file, not a search for particular text, and no list of refusals
 * stands in for it.
 *
 * The parser here is one lexer per comment family, which reads exactly what
 * decides the test: where the version ends, relative to comments, strings,
 * tags and raw-text contexts. It errs towards refusing: a refusal costs the
 * user a separate log file, a wrong carrier costs them visible content. The
 * spec's non-normative examples it refuses, among others:
 *
 * - HTML (and the HTML inside Markdown): an ending inside a comment, an open
 *   tag, a processing instruction, or an element whose content is not parsed
 *   as markup (`script`, `style`, `iframe`, `noembed`, `noframes`,
 *   `textarea`, `title`, `xmp`, `plaintext`, `noscript`). An unclosed `pre`
 *   is no reason to refuse: its content is markup.
 * - Markdown: an unclosed code fence.
 * - XML, XHTML and SVG: a comment, a CDATA section, a processing instruction
 *   or an open tag.
 * - CSS: an unterminated comment or string.
 * - YAML: a last node that is a block scalar.
 * - the line-comment types: an unterminated string, heredoc or block comment,
 *   or a last line ending in a line continuation.
 *
 * Which media types take a text block is P14.14's provisional list (D4).
 * Everything here is pure and browser-safe.
 */

/** Why a text block cannot be added, or undefined when it can. */
export type TextBlockRefusal =
  | "yaml-block-scalar"
  | "unclosed-fence"
  | "unclosed-element"
  | "unclosed-comment"
  | "unclosed-cdata"
  | "unclosed-tag"
  | "unterminated-string"
  | "unterminated-heredoc"
  | "line-continuation"
  /** P14.16: the writer has no parser for the version's syntax, so it cannot show the block is a comment. */
  | "no-parser";

const lower = (s: string) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

/**
 * P14.16: elements whose content an HTML parser does not parse as markup, so
 * a `<!--` inside them is text (P14.16's examples, from 1b5c484 including
 * `iframe`, `noembed` and `noframes`). `pre` is not among them: its content is
 * markup.
 */
const RAW_ELEMENTS = ["script", "style", "textarea", "title", "xmp", "noscript", "iframe", "noembed", "noframes"];

/**
 * XML markup (`<!--` comments), refused when it ends inside a comment, a CDATA
 * section, a processing instruction or a tag. In XHTML (`html`) also when it
 * ends inside one of RAW_ELEMENTS, because some programs open it as HTML.
 */
function markupRefusal(text: string, dialect: "html" | "xml", selfClosing = false): TextBlockRefusal | undefined {
  const t = lower(text);
  let i = 0;
  while (i < t.length) {
    const lt = t.indexOf("<", i);
    if (lt < 0) return undefined;
    if (t.startsWith("<!--", lt)) {
      // HTML closes `<!-->` and `<!--->` at once, and a comment at `--!>` as well as `-->`.
      if (dialect === "html" && (t.startsWith("<!-->", lt) || t.startsWith("<!--->", lt))) {
        i = t.indexOf(">", lt) + 1;
        continue;
      }
      const ends = [t.indexOf("-->", lt + 4), dialect === "html" ? t.indexOf("--!>", lt + 4) : -1].filter((e) => e >= 0);
      if (ends.length === 0) return "unclosed-comment";
      const end = Math.min(...ends);
      i = end + (t.startsWith("--!>", end) ? 4 : 3);
      continue;
    }
    if (t.startsWith("<![cdata[", lt)) {
      const end = t.indexOf("]]>", lt + 9);
      if (end < 0) return "unclosed-cdata";
      i = end + 3;
      continue;
    }
    if (t.startsWith("<?", lt)) {
      const end = t.indexOf("?>", lt + 2);
      if (end < 0) return "unclosed-tag";
      i = end + 2;
      continue;
    }
    const name = /^<([a-z][a-z0-9-]*)/.exec(t.slice(lt, lt + 40));
    const closing = /^<\/[a-z]/.test(t.slice(lt, lt + 3)) || t.startsWith("<!", lt);
    if (!name && !closing) {
      i = lt + 1; // a bare `<` is text
      continue;
    }
    // Skip to the end of the tag, honouring quoted attribute values.
    let j = lt + 1;
    let quote: string | null = null;
    for (; j < t.length; j++) {
      const c = t[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
    }
    if (j >= t.length) return "unclosed-tag";
    i = j + 1;
    if (name && dialect === "html") {
      const element = name[1];
      if (element === "plaintext") return "unclosed-element";
      // An HTML parser ignores the `/` of `<script/>`: the element is still open and its content raw.
      // Only XHTML, parsed as XML, closes it there.
      if (RAW_ELEMENTS.includes(element) && !(selfClosing && t[j - 1] === "/")) {
        const end = t.indexOf(`</${element}`, i);
        if (end < 0) return "unclosed-element";
        i = end;
      }
    }
  }
  return undefined;
}

/** Just after the `>` that ends the tag which begins at `lt`, as an HTML parser reads it, or -1. A quote counts only where a value begins. */
function htmlTagEnd(t: string, lt: number): number {
  const isSpace = (c: string) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
  let i = lt + 1;
  while (i < t.length && !isSpace(t[i]) && t[i] !== "/" && t[i] !== ">") i++;
  while (i < t.length) {
    if (t[i] === ">") return i + 1;
    if (isSpace(t[i]) || t[i] === "/") {
      i++;
      continue;
    }
    // An attribute's name, which can begin with `=` and hold a quote.
    for (i++; i < t.length && !isSpace(t[i]) && !"/>=".includes(t[i]); ) i++;
    while (i < t.length && isSpace(t[i])) i++;
    if (t[i] !== "=") continue;
    for (i++; i < t.length && isSpace(t[i]); ) i++;
    if (t[i] === '"' || t[i] === "'") {
      const end = t.indexOf(t[i], i + 1);
      if (end < 0) return -1;
      i = end + 1;
    } else while (i < t.length && !isSpace(t[i]) && t[i] !== ">") i++;
  }
  return -1;
}

/** Just after the HTML comment that begins at `lt`, or -1. HTML closes `<!-->` and `<!--->` at once, and a comment at `--!>` as well as `-->`. */
function htmlCommentEnd(t: string, lt: number): number {
  if (t.startsWith("<!-->", lt)) return lt + 5;
  if (t.startsWith("<!--->", lt)) return lt + 6;
  const match = /--!?>/g;
  match.lastIndex = lt + 4;
  return match.exec(t) ? match.lastIndex : -1;
}

/** HTML, refused when it ends inside a comment, a tag or an element whose content is not parsed as markup. */
function htmlRefusal(text: string): TextBlockRefusal | undefined {
  const t = lower(text);
  /** The `svg` and `math` elements that are open. What is raw outside them is markup inside. */
  const foreign: string[] = [];
  /** In these two most tags are dropped, so what would be raw is markup. */
  const drops = /<(?:select|frameset)[\s/>]/.test(t);
  const frames = /<frameset[\s/>]/.test(t);
  for (let lt = t.indexOf("<"); lt >= 0; ) {
    let next = lt + 1; // a bare `<` is text
    if (t.startsWith("<!--", lt)) {
      next = htmlCommentEnd(t, lt);
      if (next < 0) return "unclosed-comment";
    } else if (/^<(?:[!?]|\/[^a-z])/.test(t.slice(lt, lt + 3))) {
      // `<?…`, any other `<!…` and `</` with no name are a DOCTYPE or a bogus comment, which ends at the first `>`, inside quotes or not.
      const end = t.indexOf(">", lt + 2);
      if (foreign.length > 0 && t.startsWith("<![cdata[", lt)) {
        // A real CDATA section there: refuse one that the two readings end in different places.
        if (end < 0 || t.slice(end - 2, end) !== "]]") return "unclosed-cdata";
      }
      if (end < 0) return "unclosed-tag";
      next = end + 1;
    } else if (/^<\/?[a-z]/.test(t.slice(lt, lt + 3))) {
      next = htmlTagEnd(t, lt);
      if (next < 0) return "unclosed-tag";
      const [, closing, name] = /^<(\/?)([^\s/>]*)/.exec(t.slice(lt, Math.min(next, lt + 40)))!;
      if (name === "svg" || name === "math") {
        if (!closing) {
          if (t[next - 2] !== "/") foreign.push(name);
        } else if (foreign[foreign.length - 1] === name) foreign.pop();
      }
      if (!closing && name === "plaintext") return "unclosed-element";
      // An HTML parser ignores the `/` of `<script/>`: the element is still open and its content raw.
      if (!closing && RAW_ELEMENTS.includes(name)) {
        const close = new RegExp(`</${name}[\\s/>]`, "g");
        close.lastIndex = next;
        const end = close.exec(t)?.index;
        if (end === undefined) return "unclosed-element";
        const content = t.slice(next, end);
        // In SVG the content is markup, so only content that reads the same either way is taken.
        if (foreign.length > 0 && content.includes("<")) return "unclosed-element";
        // After `<!--`, a second `<script` keeps the first `</script>` from ending the element.
        if (name === "script" && /<!--[^]*<script[\s/>]/.test(content)) return "unclosed-element";
        // With scripts turned off, the content of `noscript` is markup.
        if (drops && (frames || name !== "script") && content.includes("<")) return "unclosed-element";
        if (name === "noscript" && (/<(?:svg|math)/.test(content) || htmlRefusal(content))) return "unclosed-element";
        next = end;
      }
    }
    lt = t.indexOf("<", next);
  }
  return t.endsWith("</") ? "unclosed-tag" : undefined;
}

/**
 * The HTML inside Markdown. Which `<` a Markdown program leaves as HTML
 * depends on much more than is read here, so each of them has to end well by
 * itself, in a place that the program cannot take for something else.
 */
function inlineHtmlRefusal(text: string): TextBlockRefusal | undefined {
  const t = lower(text);
  // After a backslash, in a code span, in indented code and in a link definition, a tag is text and closes nothing.
  const closers = t.replaceAll("\\<", "  ");
  for (const name of [...RAW_ELEMENTS, "plaintext"]) {
    const last = [...t.matchAll(new RegExp(`<${name}(?=[\\s/>]|$)`, "g"))].at(-1);
    if (!last) continue;
    const tick = t.indexOf("`", last.index);
    const close = [...closers.slice(last.index, tick < 0 ? undefined : tick).matchAll(new RegExp(`</${name}\\s*>`, "g"))].some(({ index }) => {
      const at = last.index + index;
      const line = t.lastIndexOf("\n", at) + 1;
      const before = t.slice(line, at);
      return line <= last.index || (columnOf(before) < 4 && !/^[ \t]*(?:\[|(?:[-+*>]|\d+[.)]).*(?:\t| {4}))/.test(before));
    });
    if (name === "plaintext" || !close) return "unclosed-element";
  }

  const lastEnd = t.lastIndexOf(">");
  const lastComment = t.lastIndexOf("-->");
  /** Whether what stands from `lt` to `end` is over several lines that could be taken apart. */
  const parted = (lt: number, end: number, comment: boolean): boolean => {
    const newline = t.indexOf("\n", lt);
    if (newline < 0 || newline >= end) return false;
    const line = t.lastIndexOf("\n", lt - 1) + 1;
    const before = t.slice(line, lt);
    // A list item or a quote can end at any of the lines. So can a paragraph, which makes a comment in it text.
    if (LIST_MARKER.test(before) || before.trimStart().startsWith(">") || (comment && (before.trim() !== "" || before.length > 3))) return true;
    // Some programs read on after the end of an HTML block, and others begin a paragraph on the next line.
    if (!comment && (/^<[!?]/.test(t.slice(lt, lt + 2)) || /<[!?]|-->|\?>|\]\]>|<\/?(?:script|pre|style|textarea)/.test(before))) return true;
    // So can an HTML block, after one of these.
    if (/<\/(?:script|pre|style|textarea)>|\?>|\]\]>/.test(t.slice(lt, end)) || (!comment && t.indexOf("<", lt + 1) < end && t.indexOf("<", lt + 1) > 0)) return true;
    const rest = t.slice(newline + 1, end).split("\n");
    const indent = columnOf(before);
    if (rest.some((l) => l.trim() !== "" && columnOf(l) < indent)) return true;
    if (!rest.some((l) => l.trim() === "")) return false;
    // A blank line ends most HTML, but not a comment that begins after one.
    return !comment || (line > 0 && t.slice(t.lastIndexOf("\n", line - 2) + 1, line).trim() !== "");
  };
  let steps = 0;
  for (let lt = t.indexOf("<"); lt >= 0; lt = t.indexOf("<", lt + 1)) {
    let end = lt;
    if (t.startsWith("<!--", lt)) {
      end = lastComment < lt + 2 ? -1 : htmlCommentEnd(t, lt);
      if (end < 0 || parted(lt, end, true)) return "unclosed-comment";
    } else if (/^<(?:[!?]|\/[^a-z])/.test(t.slice(lt, lt + 3))) {
      end = lastEnd < lt ? -1 : t.indexOf(">", lt) + 1;
      if (end < 0 || parted(lt, end, false)) return "unclosed-tag";
    } else if (/^<\/?[a-z]/.test(t.slice(lt, lt + 3))) {
      end = htmlTagEnd(t, lt);
      if (end < 0 || parted(lt, end, false)) return "unclosed-tag";
    }
    steps += end - lt;
    if (steps > 20 * t.length + 1_000_000) return "unclosed-tag";
  }
  return undefined;
}

/** What a line of Markdown can be inside of. */
type Place =
  | { kind: "none" }
  /** A code fence at the top level. */
  | { kind: "fence"; char: string; length: number }
  /** A code fence in a list item, which ends with the item. `indent` is its own column. */
  | { kind: "item-fence"; char: string; length: number; indent: number }
  /** An HTML block, in which a fence is only text. It ends at a blank line, or after a line that matches `end`. */
  | { kind: "html"; end?: RegExp };

const NONE: Place = { kind: "none" };
const FENCE = /^([ \t]*)((?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*)(`{3,}(?=[^`]*$)|~{3,})/;
const LIST_MARKER = /^[ \t]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;
const HTML_BLOCKS: [RegExp, RegExp?][] = [
  [/^<(?:script|pre|style|textarea)(?:\s|>|$)/, /<\/(?:script|pre|style|textarea)>/],
  [/^<!--/, /-->/],
  [/^<\?/, /\?>/],
  [/^<!\[cdata\[/, /\]\]>/],
  [/^<![a-z]/, />/],
  [/^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/],
];

/** The column where the text of a line begins. */
function columnOf(line: string): number {
  let column = 0;
  for (const c of line) {
    if (c === " ") column++;
    else if (c === "\t") column += 4 - (column % 4);
    else break;
  }
  return column;
}

/**
 * Markdown: an unclosed fence, then the HTML outside fences. Where a line can
 * be read in two ways without following every rule on lists and paragraphs,
 * both are followed, and either one is a reason to refuse.
 */
function markdownRefusal(text: string): TextBlockRefusal | undefined {
  let places: Place[] = [NONE];
  let inList = false;
  let afterText = false;
  let follows = 0;
  /** Whether the line before begins a link definition, which some programs go on with in a fence. */
  let afterLink = false;
  /** The lines outside a fence in at least one reading, and in every reading. */
  const perhaps: string[] = [];
  const surely: string[] = [];

  const begin = (line: string): Place[] => {
    const indent = columnOf(line);
    const fence = FENCE.exec(line);
    if (fence) {
      const [head, space, markers, run] = fence;
      const open = { char: run[0], length: run.length };
      const inItem: Place = { kind: "item-fence", ...open, indent: columnOf(space + head.slice(space.length, head.length - run.length).replace(/[^\t]/g, " ")) };
      if (markers) {
        // Only a list that begins with 1 can follow text directly, and five spaces after a marker make the rest code.
        const clear = indent <= 3 && (inList || !afterText || /^(?:[-+*]|1[.)])/.test(markers)) && !/\t| {5}/.test(markers);
        return clear ? [inItem] : [NONE, inItem];
      }
      if (indent === 0) return [{ kind: "fence", ...open }];
      if (indent <= 3) return inList ? [{ kind: "fence", ...open }, inItem] : [{ kind: "fence", ...open }];
      return inList ? [NONE, inItem] : [NONE];
    }
    const words = lower(line.trim());
    if (indent > 3 || !words.startsWith("<")) return [NONE];
    const block = HTML_BLOCKS.find(([start]) => start.test(words));
    if (!block) return /^<\/?[a-z][^<]*>$/.test(words) ? [NONE, { kind: "html" }] : [NONE];
    if (block[1]?.test(words)) return ended(line, block[1]);
    const html: Place = { kind: "html", end: block[1] };
    return indent > 0 && inList ? [NONE, html] : [html];
  };

  /** After the line that ends an HTML block. Some programs read on in the same line, after any of its ends. */
  const ended = (line: string, end: RegExp): Place[] => {
    const words = lower(line);
    const all = new RegExp(end.source, "g");
    const found: Place[] = [NONE];
    for (let match = all.exec(words); match; match = all.exec(words)) {
      const at = match.index + match[0].length;
      all.lastIndex = match.index + 1;
      if (!/^\s*[`~<]/.test(words.slice(at, at + 200))) continue;
      // Each of these can hold more of them, so only a few are followed.
      if (--follows < 0) return [{ kind: "fence", char: "", length: 0 }];
      found.push(...begin(line.slice(at)));
    }
    return found;
  };

  for (const raw of text.split(/\r\n|\n|\r/)) {
    follows = 50;
    const blank = raw.trim() === "";
    const indent = columnOf(raw);
    const run = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(raw)?.[1];
    // Some programs do not take a fence with a tab after it for the end.
    const tab = raw.trimEnd() !== raw && raw.trimStart().includes("\t");
    const next: Place[] = [];
    /** In how many readings the line is outside a fence, and in how many it may be. */
    let outside = 0;
    let maybe = 0;
    for (const place of places) {
      const closes = "char" in place && run !== undefined && run[0] === place.char && run.length >= place.length;
      if (place.kind === "none" || (place.kind === "item-fence" && !blank && indent === 0)) {
        outside++;
        next.push(...begin(raw));
        if (afterLink) next.push(NONE);
      } else if (place.kind === "html") {
        outside++;
        if (place.end?.test(lower(raw))) next.push(...ended(raw, place.end));
        else next.push(!place.end && blank ? NONE : place);
      } else if (place.kind === "fence") {
        if (closes && indent <= 3) next.push(NONE);
        if (!closes || indent > 3 || tab) next.push(place);
      } else if (blank || indent >= place.indent) {
        if (closes) next.push(NONE);
        if (!closes || indent > place.indent || tab) next.push(place);
      } else {
        // Less far in than the fence: still in the item, or after it.
        maybe++;
        next.push(closes ? NONE : place, ...begin(raw));
      }
    }
    if (outside + maybe > 0) perhaps.push(raw);
    // What follows a fence in its own line is no HTML.
    if (outside === places.length) surely.push(FENCE.test(raw) ? "" : raw);
    places = [...new Map(next.map((place) => [Object.values(place).join(" "), place])).values()];
    inList ||= LIST_MARKER.test(raw);
    afterText = !blank;
    afterLink = /^ {0,3}\[.*\]:\s*$/.test(raw);
  }
  if (places.some((place) => place.kind === "fence")) return "unclosed-fence";
  return inlineHtmlRefusal(perhaps.join("\n")) ?? inlineHtmlRefusal(surely.join("\n"));
}

/**
 * YAML: the last node is a block scalar (`|` or `>`), whose content runs on
 * while lines are blank or more indented than its key, so an appended `#`
 * line can be part of it; also a quoted scalar still open at the end.
 */
function yamlRefusal(text: string): TextBlockRefusal | undefined {
  let scalarIndent: number | null = null; // the parent's indent; -1 for a top-level `--- |`
  let quote: string | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (scalarIndent !== null) {
      const indent = line.length - line.trimStart().length;
      if (line.trim() === "" || indent > scalarIndent) continue;
      scalarIndent = null;
    }
    // Quoted scalars may span lines; track them, ignoring comments outside quotes.
    for (let k = 0; k < line.length; k++) {
      const c = line[k];
      if (quote === '"') {
        if (c === "\\") k++;
        else if (c === '"') quote = null;
      } else if (quote === "'") {
        if (c === "'" && line[k + 1] === "'") k++;
        else if (c === "'") quote = null;
      } else if (c === "#" && (k === 0 || line[k - 1] === " " || line[k - 1] === "\t")) {
        break;
      } else if ((c === '"' || c === "'") && (k === 0 || /[\s:\-[{,]/.test(line[k - 1]))) {
        quote = c;
      }
    }
    if (quote) continue;
    // Node properties (a tag `!…`, an anchor `&…`) may precede the indicator.
    const block = /^(\s*)(?:(-\s+)*([^#\s][^#]*?:\s+)?|---\s+)(?:[!&]\S*\s+)*[|>][-+0-9]*\s*(#.*)?$/.exec(line);
    if (block) {
      // A root block scalar, under `---` or on its own with no key or sequence entry, has no parent:
      // its content may start at column 0, so every later line can be part of it.
      const root = line.startsWith("---") || (block[2] === undefined && block[3] === undefined);
      scalarIndent = root ? -1 : block[1].length;
    }
  }
  if (quote) return "unterminated-string";
  return scalarIndent !== null ? "yaml-block-scalar" : undefined;
}

interface Lexer {
  /** Line comment introducers. */
  line?: string[];
  /** Block comment delimiters, and whether they nest. */
  block?: { open: string; close: string; nest?: boolean };
  /** Quotes that end at an unescaped newline. */
  singleLine?: string[];
  /** Delimiters of strings that may span lines, with whether `\` escapes inside them. */
  multiLine?: Array<{ open: string; close: string; escapes: boolean }>;
  /** Raw strings with a delimiter: `R"x(`…`)x"` (C++), `r#"`…`"#` (Rust), `#"`…`"#` (Swift). */
  raw?: "cpp" | "rust" | "swift";
  /** `$tag$`…`$tag$` (SQL). */
  dollar?: boolean;
  /** Shell heredocs. */
  heredoc?: boolean;
  /** A line comment starts only at the start of a word (shell `#`). */
  wordComment?: boolean;
}

const C_LIKE: Lexer = { line: ["//"], block: { open: "/*", close: "*/" }, singleLine: ['"', "'"] };

/** P14.16: the parser each line- or block-comment media type of P14.14 is checked with. */
const LEXERS: Record<string, Lexer> = {
  "text/css": { block: { open: "/*", close: "*/" }, singleLine: ['"', "'"] },
  // Template literals span lines. Regular expression literals are not recognised: a quote inside one
  // can only make the lexer see an open string and refuse, never accept a block that is not a comment.
  "text/javascript": { ...C_LIKE, multiLine: [{ open: "`", close: "`", escapes: true }] },
  "application/typescript": { ...C_LIKE, multiLine: [{ open: "`", close: "`", escapes: true }] },
  "text/x-c": C_LIKE,
  "text/x-c++": { ...C_LIKE, raw: "cpp" },
  "text/x-java-source": { ...C_LIKE, multiLine: [{ open: '"""', close: '"""', escapes: true }] },
  "text/x-go": { line: ["//"], block: { open: "/*", close: "*/" }, singleLine: ['"', "'"], multiLine: [{ open: "`", close: "`", escapes: false }] },
  // Rust strings span lines; `'` is a lifetime as often as a char, so it is not treated as a quote.
  "text/x-rust": { line: ["//"], block: { open: "/*", close: "*/", nest: true }, multiLine: [{ open: '"', close: '"', escapes: true }], raw: "rust" },
  "text/x-swift": { line: ["//"], block: { open: "/*", close: "*/", nest: true }, singleLine: ['"'], multiLine: [{ open: '"""', close: '"""', escapes: true }], raw: "swift" },
  "text/x-kotlin": { line: ["//"], block: { open: "/*", close: "*/", nest: true }, singleLine: ['"', "'"], multiLine: [{ open: '"""', close: '"""', escapes: false }] },
  "text/x-python": {
    line: ["#"],
    singleLine: ['"', "'"],
    multiLine: [{ open: '"""', close: '"""', escapes: true }, { open: "'''", close: "'''", escapes: true }],
  },
  "text/x-shellscript": {
    line: ["#"],
    wordComment: true,
    multiLine: [{ open: "'", close: "'", escapes: false }, { open: '"', close: '"', escapes: true }, { open: "`", close: "`", escapes: true }],
    heredoc: true,
  },
  "application/toml": { line: ["#"], singleLine: ['"', "'"], multiLine: [{ open: '"""', close: '"""', escapes: true }, { open: "'''", close: "'''", escapes: false }] },
  "application/sql": {
    line: ["--"],
    block: { open: "/*", close: "*/" },
    multiLine: [{ open: "'", close: "'", escapes: false }, { open: '"', close: '"', escapes: false }],
    dollar: true,
  },
};

/** Run `lexer` over `text`; the refusal when the text ends inside a string, block comment or heredoc. */
function lexRefusal(text: string, lexer: Lexer): TextBlockRefusal | undefined {
  let i = 0;
  const n = text.length;
  const heredocs: Array<{ tag: string; strip: boolean }> = [];
  // Multi-line delimiters are tried longest first, so `"""` wins over `"`.
  const multi = [...(lexer.multiLine ?? [])].sort((a, b) => b.open.length - a.open.length);
  while (i < n) {
    const c = text[i];
    if (c === "\n") {
      i++;
      // Pending heredocs start after the line that opened them.
      while (heredocs.length > 0) {
        const { tag, strip } = heredocs[0];
        let found = false;
        while (i < n) {
          const end = text.indexOf("\n", i);
          const raw = text.slice(i, end < 0 ? n : end).replace(/\r$/, "");
          i = end < 0 ? n : end + 1;
          if ((strip ? raw.replace(/^\t+/, "") : raw) === tag) {
            found = true;
            break;
          }
        }
        if (!found) return "unterminated-heredoc";
        heredocs.shift();
      }
      continue;
    }
    if (lexer.block && text.startsWith(lexer.block.open, i)) {
      let depth = 1;
      i += lexer.block.open.length;
      while (i < n && depth > 0) {
        if (text.startsWith(lexer.block.close, i)) {
          depth--;
          i += lexer.block.close.length;
        } else if (lexer.block.nest && text.startsWith(lexer.block.open, i)) {
          depth++;
          i += lexer.block.open.length;
        } else i++;
      }
      if (depth > 0) return "unclosed-comment";
      continue;
    }
    const lineComment = lexer.line?.find((p) => text.startsWith(p, i));
    if (lineComment && (!lexer.wordComment || i === 0 || /\s/.test(text[i - 1]))) {
      const end = text.indexOf("\n", i);
      i = end < 0 ? n : end;
      continue;
    }
    if (lexer.raw === "cpp" && /^R"[^()\\\s]{0,16}\(/.test(text.slice(i, i + 20))) {
      const delim = /^R"([^()\\\s]{0,16})\(/.exec(text.slice(i, i + 20))![1];
      const end = text.indexOf(`)${delim}"`, i);
      if (end < 0) return "unterminated-string";
      i = end + delim.length + 2;
      continue;
    }
    if ((lexer.raw === "rust" && /^r#*"/.test(text.slice(i, i + 260)) && (i === 0 || !/[A-Za-z0-9_]/.test(text[i - 1]))) || (lexer.raw === "swift" && /^#+"/.test(text.slice(i, i + 260)))) {
      const hashes = /^r?(#*)"/.exec(text.slice(i, i + 260))![1];
      const start = text.indexOf('"', i) + 1;
      const end = text.indexOf(`"${hashes}`, start);
      if (end < 0) return "unterminated-string";
      i = end + 1 + hashes.length;
      continue;
    }
    if (lexer.dollar && c === "$") {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 64));
      if (tag) {
        const end = text.indexOf(tag[0], i + tag[0].length);
        if (end < 0) return "unterminated-string";
        i = end + tag[0].length;
        continue;
      }
    }
    if (lexer.heredoc && text.startsWith("<<", i) && !text.startsWith("<<<", i)) {
      const m = /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_][A-Za-z0-9_]*))/.exec(text.slice(i, i + 300));
      if (m) {
        heredocs.push({ tag: m[2] ?? m[3] ?? m[4], strip: m[1] === "-" });
        i += m[0].length;
        continue;
      }
    }
    const ml = multi.find((d) => text.startsWith(d.open, i));
    if (ml) {
      i += ml.open.length;
      let closed = false;
      while (i < n) {
        if (ml.escapes && text[i] === "\\") {
          i += 2;
          continue;
        }
        if (text.startsWith(ml.close, i)) {
          i += ml.close.length;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) return "unterminated-string";
      continue;
    }
    if (lexer.singleLine?.includes(c)) {
      i++;
      let closed = false;
      while (i < n) {
        if (text[i] === "\\") {
          i += 2; // an escaped newline continues the string
          continue;
        }
        if (text[i] === c) {
          i++;
          closed = true;
          break;
        }
        if (text[i] === "\n") break; // the string ends unterminated at the line end; the language rejects it, not a carrier issue
        i++;
      }
      if (!closed && i >= n) return "unterminated-string";
      continue;
    }
    i++;
  }
  if (heredocs.length > 0) return "unterminated-heredoc";
  return undefined;
}

/** P14.16: the media types whose text block is a line comment (`//`, `#`, `--`). */
const LINE_COMMENT_TYPES = [
  "text/javascript", "application/typescript", "text/x-c", "text/x-c++", "text/x-java-source", "text/x-go", "text/x-rust", "text/x-swift", "text/x-kotlin",
  "text/x-python", "text/x-shellscript", "application/yaml", "application/toml", "application/sql",
];

/**
 * P14.16: the version's last line ends in a backslash, which in shell, the C
 * family and Python joins the next line, so the block's first line would not
 * be a separate comment. Applied to every line-comment type, as P14.16 lists
 * it for them. The last line is the one before a final line end, if any.
 */
function endsInContinuation(text: string): boolean {
  return /\\(\r?\n|\r)?$/.test(text);
}

/**
 * Why `text` (the version, decoded, without its BOM) cannot take a text block
 * under `mediaType` (lower case), or undefined (P14.16). A media type this
 * writer has no parser for is refused (`no-parser`), never accepted unchecked.
 */
export function textBlockRefusal(text: string, mediaType: string): TextBlockRefusal | undefined {
  switch (mediaType) {
    case "text/plain":
      return undefined;
    case "text/markdown":
      return markdownRefusal(text);
    case "text/html":
      return htmlRefusal(text);
    case "application/xhtml+xml":
      return markupRefusal(text, "html", true);
    case "image/svg+xml":
    case "application/xml":
    case "text/xml":
      return markupRefusal(text, "xml");
    case "application/yaml":
      return yamlRefusal(text) ?? (endsInContinuation(text) ? "line-continuation" : undefined);
    default: {
      const lexer = Object.prototype.hasOwnProperty.call(LEXERS, mediaType) ? LEXERS[mediaType] : undefined;
      if (!lexer) return "no-parser";
      const lexed = lexRefusal(text, lexer);
      if (lexed) return lexed;
      return LINE_COMMENT_TYPES.includes(mediaType) && endsInContinuation(text) ? "line-continuation" : undefined;
    }
  }
}
