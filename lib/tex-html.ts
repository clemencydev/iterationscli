// LaTeX as a web page: a quick look at a document without compiling it. It
// understands what documents are mostly made of (headings, lists, tables,
// figures, maths, references, the author's own commands) and lets the rest
// through as text. The PDF is what the document really looks like.
// Everything taken from the source is escaped. Pure, so it runs under
// `node --test`; maths and pictures are handed in.

export type TexView = {
  /** The document's files by path, for \input. */
  files: Record<string, string>
  main: string
  /** The address of a picture in the document, or null when there is none. */
  image: (path: string) => string | null
  math: (tex: string, display: boolean, macros: Record<string, string>) => string
}
type Macro = { args: number; first?: string; body: string }

const MAX_STEPS = 60_000
const MAX_DEPTH = 40

export const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  )
/** Addresses a page may link to. */
const safeLink = (url: string) =>
  /^(https?:|mailto:|#)/i.test(url.trim()) ? url.trim() : null

const HEADINGS: Record<string, [tag: string, level: number]> = {
  part: ["h1", 0],
  chapter: ["h1", 1],
  section: ["h2", 2],
  subsection: ["h3", 3],
  subsubsection: ["h4", 4],
  paragraph: ["h5", 9],
  subparagraph: ["h5", 9],
}
const STYLES: Record<string, string> = {
  textbf: "strong",
  textit: "em",
  textsl: "em",
  emph: "em",
  underline: "u",
  uline: "u",
  texttt: "code",
  textsuperscript: "sup",
  textsubscript: "sub",
  sout: "s",
}
/** Commands that change everything after them in their group. */
const SWITCHES: Record<string, string> = {
  bfseries: "font-weight:700",
  bf: "font-weight:700",
  mdseries: "font-weight:400",
  itshape: "font-style:italic",
  it: "font-style:italic",
  em: "font-style:italic",
  slshape: "font-style:italic",
  upshape: "font-style:normal",
  normalfont: "font-weight:400;font-style:normal",
  ttfamily: "font-family:monospace",
  tt: "font-family:monospace",
  sffamily: "font-family:sans-serif",
  scshape: "font-variant:small-caps",
  sc: "font-variant:small-caps",
  tiny: "font-size:.6em",
  scriptsize: "font-size:.7em",
  footnotesize: "font-size:.8em",
  small: "font-size:.9em",
  normalsize: "font-size:1em",
  large: "font-size:1.2em",
  Large: "font-size:1.44em",
  LARGE: "font-size:1.7em",
  huge: "font-size:2em",
  Huge: "font-size:2.4em",
}
const SYMBOLS: Record<string, string> = {
  LaTeX: "LaTeX",
  TeX: "TeX",
  LaTeXe: "LaTeX2e",
  ldots: "\u2026",
  dots: "\u2026",
  textellipsis: "\u2026",
  textbackslash: "\\",
  textasciitilde: "~",
  textasciicircum: "^",
  textbar: "|",
  textless: "<",
  textgreater: ">",
  textendash: "\u2013",
  textemdash: "\u2014",
  textbullet: "\u2022",
  textperiodcentered: "\u00b7",
  textdegree: "\u00b0",
  textregistered: "\u00ae",
  texttrademark: "\u2122",
  copyright: "\u00a9",
  textcopyright: "\u00a9",
  pounds: "\u00a3",
  euro: "\u20ac",
  S: "\u00a7",
  P: "\u00b6",
  dag: "\u2020",
  ddag: "\u2021",
  ss: "\u00df",
  ae: "\u00e6",
  AE: "\u00c6",
  oe: "\u0153",
  OE: "\u0152",
  o: "\u00f8",
  O: "\u00d8",
  aa: "\u00e5",
  AA: "\u00c5",
  l: "\u0142",
  L: "\u0141",
  i: "\u0131",
  quad: "\u2003",
  qquad: "\u2003\u2003",
  enspace: "\u2002",
  thinspace: "\u2009",
  slash: "/",
}
const ACCENTS: Record<string, string> = {
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  '"': "\u0308",
  "~": "\u0303",
  "=": "\u0304",
  ".": "\u0307",
  u: "\u0306",
  v: "\u030c",
  H: "\u030b",
  c: "\u0327",
  k: "\u0328",
  r: "\u030a",
}
/** Commands that say nothing on the page, with how many arguments they take. */
const SILENT: Record<string, number> = {
  vspace: 1,
  hspace: 1,
  setlength: 2,
  addtolength: 2,
  pagestyle: 1,
  thispagestyle: 1,
  pagenumbering: 1,
  usepackage: 1,
  bibliographystyle: 1,
  hypersetup: 1,
  graphicspath: 1,
  definecolor: 3,
  color: 1,
  setcounter: 2,
  addtocounter: 2,
  selectfont: 0,
  fontsize: 2,
  linespread: 1,
  renewcommand: 2,
  phantom: 1,
  index: 1,
  nocite: 1,
  titleformat: 5,
  titlespacing: 4,
  usetheme: 1,
  usecolortheme: 1,
  setbeamertemplate: 1,
  addbibresource: 1,
  rule: 2,
  markboth: 2,
  markright: 1,
  hyphenation: 1,
  geometry: 1,
  theoremstyle: 1,
  lstset: 1,
  captionsetup: 1,
  DeclareMathOperator: 2,
  pdfbookmark: 2,
  input: 1,
  include: 1,
}
const MATH_ENVIRONMENTS =
  /^(equation|align|gather|multline|eqnarray|displaymath|math|alignat|flalign)\*?$/
const LISTS: Record<string, string> = {
  itemize: "ul",
  enumerate: "ol",
  description: "dl",
}

/** Without comments; a \% stays. */
const withoutComments = (source: string) =>
  source
    .split("\n")
    .map((line) => {
      const at = /(^|[^\\])((?:\\\\)*)%/.exec(line)
      return at ? line.slice(0, at.index + at[1].length + at[2].length) : line
    })
    .join("\n")

/** The end of the group opened at `at`; the end of the text when it is not closed. */
function closing(text: string, at: number, open = "{", close = "}") {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === "\\") i++
    else if (text[i] === open) depth++
    else if (text[i] === close && --depth === 0) return i
  }
  return text.length
}
const skipSpace = (text: string, at: number) => {
  while (/\s/.test(text[at] ?? "")) at++
  return at
}

export function texToHtml(view: TexView): string {
  const macros = new Map<string, Macro>()
  const mathMacros: Record<string, string> = {}
  const theorems = new Map<string, string>()
  const labels = new Map<string, string>()
  const footnotes: string[] = []
  const contents: { level: number; id: string; html: string }[] = []
  const counts = { chapter: 0, section: [0, 0, 0], figure: 0, table: 0, equation: 0 }
  const theoremCounts = new Map<string, number>()
  const about: Record<string, string> = {}
  let last = ""
  let steps = 0

  // ---- One text out of the main file and what it pulls in
  const find = (path: string) => {
    const clean = path.trim().replace(/^\.\//, "")
    return view.files[clean] ?? view.files[`${clean}.tex`]
  }
  const gather = (source: string, depth = 0): string =>
    withoutComments(source.replace(/\r\n?/g, "\n")).replace(
      /\\(input|include|subfile)\s*\{([^}]*)\}/g,
      (_, how: string, path: string) => {
        const text = depth < 8 ? find(path) : undefined
        if (text === undefined) return ""
        const inside = /\\begin\{document\}([\s\S]*)\\end\{document\}/.exec(text)
        return gather(inside && how === "subfile" ? inside[1] : text, depth + 1)
      }
    )
  // Verbatim text keeps its percent signs: it is put aside before comments go.
  const kept: string[] = []
  const setAside = (source: string) =>
    source.replace(
      /\\begin\{(verbatim|Verbatim|lstlisting|minted)(\*?)\}([\s\S]*?)\\end\{\1\2\}/g,
      (_, name: string, _star: string, body: string) => {
        const text =
          name === "minted"
            ? body.replace(/^\s*(\[[^\]]*\])?\s*\{[^}]*\}/, "")
            : body.replace(/^\s*\[[^\]]*\]/, "")
        kept.push(text.replace(/^[ \t]*\n/, "").replace(/\s+$/, ""))
        return `\\keptverbatim{${kept.length - 1}}`
      }
    )
  const files = view.files
  view = {
    ...view,
    files: Object.fromEntries(
      Object.entries(files).map(([path, text]) => [path, setAside(text)])
    ),
  }
  const whole = gather(view.files[view.main] ?? "")
  const begins = whole.indexOf("\\begin{document}")
  const preamble = begins < 0 ? "" : whole.slice(0, begins)
  const ends = whole.lastIndexOf("\\end{document}")
  const body =
    begins < 0
      ? whole
      : whole.slice(begins + 16, ends > begins ? ends : undefined)

  /** Reads \newcommand and the like, wherever they are, and takes them out. */
  const define = (text: string) => {
    const pattern =
      /\\((?:re|provide)?newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|newtheorem|def)\*?\s*/g
    let out = ""
    let from = 0
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      let at = pattern.lastIndex
      out += text.slice(from, m.index)
      let name = ""
      if (text[at] === "{") {
        const end = closing(text, at)
        name = text.slice(at + 1, end).trim()
        at = end + 1
      } else {
        name = /^\\([A-Za-z@]+|.)/.exec(text.slice(at))?.[0] ?? ""
        at += name.length
      }
      const options: string[] = []
      let args = 0
      if (m[1] === "def") {
        const until = text.indexOf("{", at)
        if (until < 0) break
        args = (text.slice(at, until).match(/#\d/g) ?? []).length
        at = until
      } else
        for (at = skipSpace(text, at); text[at] === "["; at = skipSpace(text, at)) {
          const end = closing(text, at, "[", "]")
          options.push(text.slice(at + 1, end))
          at = end + 1
        }
      at = skipSpace(text, at)
      if (text[at] !== "{") {
        from = pattern.lastIndex = at
        continue
      }
      const end = closing(text, at)
      const value = text.slice(at + 1, end)
      at = end + 1
      if (m[1] === "newtheorem") {
        theorems.set(name, value)
        const more = /^\s*\[[^\]]*\]/.exec(text.slice(at))
        if (more) at += more[0].length
      } else if (m[1] === "DeclareMathOperator")
        mathMacros[name] = `\\operatorname{${value}}`
      else {
        if (m[1] !== "def") args = Number(options[0]) || 0
        const key = name.replace(/^\\/, "")
        macros.set(key, { args, first: options[1], body: value })
        if (options[1] === undefined) mathMacros[`\\${key}`] = value
      }
      from = pattern.lastIndex = at
    }
    return out + text.slice(from)
  }

  // ---- Numbers, first, so a reference can point forward
  const slug = (label: string) => `tex-${label.replace(/[^\w-]+/g, "-")}`

  const anchor = (label: string) => {
    labels.set(label, last)
    return `<a id="${escapeHtml(slug(label))}"></a>`
  }

  const math = (tex: string, display: boolean) => {
    const clean = tex.replace(/\\label\s*\{([^}]*)\}/g, (_, label: string) => {
      labels.set(label, last)
      return ""
    })
    return view.math(clean, display, mathMacros)
  }

  /** Paragraphs of a piece of text that may hold blocks. */
  const block = (text: string, depth: number): string => {
    const html = inline(text, depth)
    // Blank lines end paragraphs; blocks stand on their own.
    return html
      .split(/(\u0001[\s\S]*?\u0002)|\n[ \t]*\n\s*/)
      .filter((part) => part !== undefined && part.trim())
      .map((part) =>
        part.startsWith("\u0001") ? part.slice(1, -1) : `<p>${part.trim()}</p>`
      )
      .join("\n")
  }
  /** Marks html as a block. Blocks inside it have been laid out already. */
  const asBlock = (html: string) =>
    `\u0001${html.replace(/[\u0001\u0002]/g, "")}\u0002`

  const table = (spec: string, text: string, depth: number) => {
    const aligns = [
      ...spec
        .replace(/[@!><]\{(?:[^{}]|\{[^{}]*\})*\}/g, "")
        .replace(/\*\{(\d+)\}\{([^}]*)\}/g, (_, n: string, s: string) =>
          s.repeat(Math.min(20, Number(n)))
        )
        .replace(/\{[^}]*\}/g, "")
        .matchAll(/[lcrpmbXS]/g),
    ].map(([c]) => (c === "c" ? "center" : c === "r" || c === "S" ? "right" : ""))
    const rows = splitTop(text, "\\\\").map((row) => {
      const lines = /\\(hline|toprule|midrule|bottomrule)/.test(row)
      return {
        ruled: lines,
        text: row
          .replace(/^\s*\[[^\]]*\]/, "")
          .replace(/\\(hline|toprule|midrule|bottomrule)(\[[^\]]*\])?/g, "")
          .replace(/\\(cline|cmidrule)(\([^)]*\))?\s*\{[^}]*\}/g, ""),
      }
    })
    const cells = rows
      .filter((row) => row.text.trim())
      .map((row) => {
        let column = 0
        const html = splitTop(row.text, "&")
          .map((cell) => {
            const wide = /^\s*\\multicolumn\s*\{(\d+)\}\s*\{([^}]*)\}\s*/.exec(cell)
            const span = wide ? Math.min(50, Number(wide[1])) : 1
            const inside = wide
              ? cell.slice(wide[0].length).trim().replace(/^\{([\s\S]*)\}$/, "$1")
              : cell
            const align = wide
              ? /c/.test(wide[2]) ? "center" : /r/.test(wide[2]) ? "right" : ""
              : aligns[column]
            column += span
            return `<td${span > 1 ? ` colspan="${span}"` : ""}${align ? ` style="text-align:${align}"` : ""}>${flat(inside, depth + 1)}</td>`
          })
          .join("")
        return `<tr${row.ruled ? ' class="ruled"' : ""}>${html}</tr>`
      })
    return `<table>${cells.join("")}</table>`
  }

  /** Inline html even when blocks came out of it. */
  const flat = (text: string, depth: number) =>
    inline(text, depth).replace(/[\u0001\u0002]/g, "").trim()

  const environment = (name: string, text: string, depth: number): string => {
    const plain = name.replace(/\*$/, "")
    if (MATH_ENVIRONMENTS.test(name)) {
      const numbered = !name.endsWith("*") && !/^(displaymath|math)$/.test(name)
      if (numbered) last = String(++counts.equation)
      const inner =
        /^(equation|displaymath|math)$/.test(plain)
          ? text
          : `\\begin{${plain === "eqnarray" || plain === "flalign" ? "align" : plain === "multline" ? "gather" : plain}*}${text}\\end{${plain === "eqnarray" || plain === "flalign" ? "align" : plain === "multline" ? "gather" : plain}*}`
      return asBlock(
        `<div class="equation">${math(inner, true)}${numbered ? `<span>(${last})</span>` : ""}</div>`
      )
    }
    if (LISTS[plain]) {
      const rest = text.replace(/^\s*\[(?:[^[\]{}]|\{[^}]*\})*\]/, "")
      const items = splitItems(rest)
      return asBlock(
        `<${LISTS[plain]}>${items
          .map(({ mark, text }) => {
            const inside = block(text, depth + 1).replace(/^<p>([\s\S]*?)<\/p>$/, "$1")
            if (plain === "description")
              return `<dt>${flat(mark ?? "", depth + 1)}</dt><dd>${inside}</dd>`
            return mark === undefined
              ? `<li>${inside}</li>`
              : `<li class="marked"><b>${flat(mark, depth + 1)}</b> ${inside}</li>`
          })
          .join("")}</${LISTS[plain]}>`
      )
    }
    if (/^(tabular|tabularx|tabulary|longtable|array|tabu)$/.test(plain)) {
      let at = skipSpace(text, 0)
      const groups: string[] = []
      while (text[at] === "[" || (text[at] === "{" && groups.length < 2)) {
        const open = text[at]
        const end = closing(text, at, open, open === "[" ? "]" : "}")
        if (open === "{") groups.push(text.slice(at + 1, end))
        at = skipSpace(text, end + 1)
        if (groups.length === (/x$|y$/.test(plain) ? 2 : 1)) break
      }
      return asBlock(table(groups.at(-1) ?? "", text.slice(at), depth))
    }
    if (/^(figure|table|wrapfigure|subfigure|SCfigure)$/.test(plain)) {
      const kind = plain === "table" ? "table" : "figure"
      const rest = text
        .replace(/^\s*\[[^\]]*\]/, "")
        .replace(plain === "wrapfigure" || plain === "subfigure" ? /^\s*(\[[^\]]*\]\s*)?(\{[^}]*\}\s*){1,2}/ : /^$/, "")
      if (/\\caption/.test(rest) && plain !== "subfigure")
        last = String(++counts[kind])
      captioned.push(`${kind === "table" ? "Table" : "Figure"} ${last}`)
      const inside = block(rest, depth + 1)
      captioned.pop()
      return asBlock(`<figure>${inside}</figure>`)
    }
    if (plain === "abstract")
      return asBlock(`<div class="abstract"><b>Abstract</b>${block(text, depth + 1)}</div>`)
    if (/^(quote|quotation|verse)$/.test(plain))
      return asBlock(`<blockquote>${block(text, depth + 1)}</blockquote>`)
    if (/^(center|flushleft|flushright|centering)$/.test(plain))
      return asBlock(
        `<div style="text-align:${plain === "flushright" ? "right" : plain === "flushleft" ? "left" : "center"}">${block(text, depth + 1)}</div>`
      )
    if (plain === "thebibliography") {
      const items = text.split(/\\bibitem/).slice(1)
      return asBlock(
        `<h2>References</h2><ol>${items
          .map((item) => {
            const key = /^\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/.exec(item)
            return `<li id="${escapeHtml(slug(`cite-${key?.[1] ?? ""}`))}">${flat(item.slice(key?.[0].length ?? 0), depth + 1)}</li>`
          })
          .join("")}</ol>`
      )
    }
    if (plain === "frame") {
      const title = /^\s*(?:<[^>]*>)?\s*(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(text)
      const rest = text
        .slice(title?.[0].length ?? 0)
        .replace(/^\s*\[[^\]]*\]/, "")
      const named = title?.[1] ?? /\\frametitle\s*\{([^}]*)\}/.exec(rest)?.[1]
      return asBlock(
        `<section class="slide">${named ? `<h3>${flat(named, depth + 1)}</h3>` : ""}${block(rest.replace(/\\frametitle\s*\{[^}]*\}/, ""), depth + 1)}</section>`
      )
    }
    const theorem = theorems.get(plain) ?? (plain === "proof" ? "Proof" : undefined)
    if (theorem) {
      const note = /^\s*\[([^\]]*)\]/.exec(text)
      if (plain !== "proof" && !name.endsWith("*")) {
        const number = (theoremCounts.get(plain) ?? 0) + 1
        theoremCounts.set(plain, number)
        last = String(number)
      }
      return asBlock(
        `<div class="theorem"><b>${flat(theorem, depth + 1)}${plain === "proof" ? "" : ` ${last}`}${note ? ` (${flat(note[1], depth + 1)})` : ""}.</b> ${block(text.slice(note?.[0].length ?? 0), depth + 1)}</div>`
      )
    }
    // Something else: what it holds still counts, its options do not.
    return asBlock(
      `<div>${block(text.replace(/^(\s*(\[[^\]]*\]|\{[^{}]*\}))+/, ""), depth + 1)}</div>`
    )
  }
  const captioned: string[] = []

  const heading = (name: string, star: boolean, text: string, depth: number) => {
    const [tag, level] = HEADINGS[name]
    let number = ""
    if (!star && level < 9) {
      if (level === 1) {
        number = String(++counts.chapter)
        counts.section = [0, 0, 0]
      } else if (level > 1) {
        const i = level - 2
        counts.section[i]++
        counts.section.fill(0, i + 1)
        number = [
          ...(counts.chapter ? [counts.chapter] : []),
          ...counts.section.slice(0, i + 1),
        ].join(".")
      }
      last = number || last
    }
    const html = `${number ? `<span class="number">${number}</span> ` : ""}${flat(text, depth + 1)}`
    const id = `tex-part-${contents.length}`
    if (!star && level < 5) contents.push({ level, id, html })
    return asBlock(`<${tag} id="${id}">${html}</${tag}>`)
  }

  function inline(text: string, depth: number): string {
    if (depth > MAX_DEPTH) return escapeHtml(text)
    let out = ""
    let at = 0
    /** Tags opened by \bfseries and the like, to close with the group. */
    let open = 0
    const group = () => {
      at = skipSpace(text, at)
      if (text[at] === "{") {
        const end = closing(text, at)
        const inside = text.slice(at + 1, end)
        at = end + 1
        return inside
      }
      if (at >= text.length) return ""
      const token = /^\\([A-Za-z]+|.)/.exec(text.slice(at))?.[0] ?? text[at]
      at += token.length
      return token
    }
    const option = () => {
      const from = skipSpace(text, at)
      if (text[from] !== "[") return undefined
      const end = closing(text, from, "[", "]")
      at = end + 1
      return text.slice(from + 1, end)
    }
    while (at < text.length) {
      if (++steps > MAX_STEPS) break
      const c = text[at]
      if (c === "{") {
        out += inline(group(), depth + 1)
        continue
      }
      if (c === "}") {
        at++
        continue
      }
      if (c === "$") {
        const display = text[at + 1] === "$"
        const mark = display ? "$$" : "$"
        let end = at + mark.length
        while (end < text.length && !text.startsWith(mark, end))
          end += text[end] === "\\" ? 2 : 1
        const tex = text.slice(at + mark.length, end)
        out += display
          ? asBlock(`<div class="equation">${math(tex, true)}</div>`)
          : math(tex, false)
        at = end + mark.length
        continue
      }
      if (c === "~") {
        out += "\u00a0"
        at++
        continue
      }
      if (c === "-" && text[at + 1] === "-") {
        const long = text[at + 2] === "-"
        out += long ? "\u2014" : "\u2013"
        at += long ? 3 : 2
        continue
      }
      if (c === "`" || c === "'") {
        const twice = text[at + 1] === c
        out += c === "`" ? (twice ? "\u201c" : "\u2018") : twice ? "\u201d" : "\u2019"
        at += twice ? 2 : 1
        continue
      }
      if (c === "&") {
        // Loose, it only separates columns.
        out += " "
        at++
        continue
      }
      if (c !== "\\") {
        const run = /^[^\\{}$~\-`'&]+/.exec(text.slice(at))?.[0] ?? c
        out += escapeHtml(run)
        at += run.length
        continue
      }

      // ---- A command
      const name = /^\\([A-Za-z@]+)/.exec(text.slice(at))?.[1]
      if (!name) {
        const sign = text[at + 1] ?? ""
        at += 2
        if (sign === "\\") {
          if (text[at] === "*") at++
          option()
          out += "<br>"
        } else if (sign === "(" || sign === "[") {
          const close = sign === "(" ? "\\)" : "\\]"
          const end = text.indexOf(close, at)
          const tex = text.slice(at, end < 0 ? text.length : end)
          out +=
            sign === "["
              ? asBlock(`<div class="equation">${math(tex, true)}</div>`)
              : math(tex, false)
          at = end < 0 ? text.length : end + 2
        } else if (ACCENTS[sign]) {
          const letter = group().replace(/^\\([ij])$/, "$1")
          out += escapeHtml((letter.charAt(0) + ACCENTS[sign]).normalize("NFC") + letter.slice(1))
        } else if (sign === "," || sign === ";" || sign === ":" || sign === " " || sign === "\n")
          out += " "
        else if (!/[!/\-@]/.test(sign)) out += escapeHtml(sign)
        continue
      }
      at += name.length + 1
      const star = text[at] === "*"
      if (star) at++
      const known = macros.get(name)
      if (known) {
        const values: string[] = []
        if (known.first !== undefined) values.push(option() ?? known.first)
        while (values.length < known.args) values.push(group())
        out += inline(
          known.body.replace(/#(\d)/g, (_, n: string) => values[Number(n) - 1] ?? ""),
          depth + 1
        )
        // A command without arguments eats the space after it.
        if (!known.args) at = skipSpaceInLine(text, at)
        continue
      }
      if (name === "begin") {
        const env = group().trim()
        const { body, end } = environmentBody(text, at, env)
        at = end
        out += environment(env, body, depth)
        continue
      }
      if (name === "end") {
        group()
        continue
      }
      if (HEADINGS[name]) {
        option()
        out += heading(name, star, group(), depth)
        continue
      }
      if (STYLES[name]) {
        out += `<${STYLES[name]}>${flat(group(), depth + 1)}</${STYLES[name]}>`
        continue
      }
      if (name === "textsc") {
        out += `<span style="font-variant:small-caps">${flat(group(), depth + 1)}</span>`
        continue
      }
      if (/^(textrm|textnormal|textup|textmd|textsf|mbox|hbox|fbox|text|MakeUppercase|uppercase|centerline)$/.test(name)) {
        const inside = flat(group(), depth + 1)
        out += /uppercase/i.test(name)
          ? `<span style="text-transform:uppercase">${inside}</span>`
          : inside
        continue
      }
      if (SWITCHES[name]) {
        at = skipSpaceInLine(text, at)
        out += `<span style="${SWITCHES[name]}">`
        open++
        continue
      }
      if (name in SYMBOLS) {
        out += escapeHtml(SYMBOLS[name])
        if (text.startsWith("{}", at)) at += 2
        else at = skipSpaceInLine(text, at)
        continue
      }
      if (ACCENTS[name]) {
        const letter = group()
        out += escapeHtml((letter.charAt(0) + ACCENTS[name]).normalize("NFC") + letter.slice(1))
        continue
      }
      switch (name) {
        case "keptverbatim":
          out += asBlock(
            `<pre>${escapeHtml(kept[Number(group())] ?? "").replace(/\n/g, "&#10;")}</pre>`
          )
          continue
        case "verb": {
          const mark = text[at]
          const end = text.indexOf(mark, at + 1)
          out += `<code>${escapeHtml(text.slice(at + 1, end < 0 ? undefined : end))}</code>`
          at = end < 0 ? text.length : end + 1
          continue
        }
        case "par":
          out += "\n\n"
          continue
        case "newline":
        case "linebreak":
          out += "<br>"
          continue
        case "newpage":
        case "clearpage":
        case "cleardoublepage":
        case "pagebreak":
          out += "\n\n"
          continue
        case "hrule":
        case "hrulefill":
          out += asBlock("<hr>")
          continue
        case "hfill":
          out += '<span class="fill"></span>'
          continue
        case "maketitle":
          out += asBlock(titleBlock(depth))
          continue
        case "titlepage":
          out += asBlock(titleBlock(depth))
          continue
        case "tableofcontents":
          out += "\u0003"
          continue
        case "title":
        case "subtitle":
        case "author":
        case "date":
        case "institute":
          option()
          about[name] = group()
          continue
        case "href": {
          const url = group()
          const label = flat(group(), depth + 1)
          const to = safeLink(url.replace(/\\([%#&_~])/g, "$1"))
          out += to
            ? `<a href="${escapeHtml(to)}" target="_blank" rel="noreferrer noopener">${label}</a>`
            : label
          continue
        }
        case "url":
        case "path":
        case "nolinkurl": {
          const url = group().replace(/\\([%#&_~])/g, "$1")
          const to = safeLink(url)
          out += to
            ? `<a href="${escapeHtml(to)}" target="_blank" rel="noreferrer noopener">${escapeHtml(url)}</a>`
            : `<code>${escapeHtml(url)}</code>`
          continue
        }
        case "includegraphics": {
          option()
          const path = group().trim()
          const url = view.image(path)
          out += url
            ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(path)}">`
            : `<span class="missing">${escapeHtml(path)}</span>`
          continue
        }
        case "caption": {
          option()
          out += asBlock(
            `<figcaption><b>${escapeHtml(captioned.at(-1) ?? "Figure")}:</b> ${flat(group(), depth + 1)}</figcaption>`
          )
          continue
        }
        case "label":
          out += anchor(group().trim())
          continue
        case "ref":
        case "autoref":
        case "cref":
        case "Cref":
        case "eqref":
        case "pageref": {
          // Numbers come in at the end, when all of them are known.
          const label = group().trim()
          const token = `\u0004${label}\u0005`
          out += `<a href="#${escapeHtml(slug(label))}">${name === "eqref" ? `(${token})` : token}</a>`
          continue
        }
        case "cite":
        case "citep":
        case "citet":
        case "parencite":
        case "textcite":
        case "autocite": {
          option()
          option()
          out += `[${escapeHtml(group())}]`
          continue
        }
        case "footnote":
        case "thanks": {
          footnotes.push(flat(group(), depth + 1))
          out += `<sup><a href="#tex-note-${footnotes.length}">${footnotes.length}</a></sup>`
          continue
        }
        case "textcolor":
        case "colorbox": {
          option()
          const tint = group().trim()
          const inside = flat(group(), depth + 1)
          out += /^[a-z]+$/i.test(tint)
            ? `<span style="${name === "colorbox" ? "background" : "color"}:${tint}">${inside}</span>`
            : inside
          continue
        }
        case "today":
          out += escapeHtml(
            new Date().toLocaleDateString("en-US", {
              year: "numeric",
              month: "long",
              day: "numeric",
            })
          )
          continue
        case "bibliography":
        case "printbibliography":
          option()
          if (name === "bibliography") group()
          continue
        case "minipage":
        case "parbox":
          while (option() !== undefined);
          group()
          out += name === "parbox" ? inline(group(), depth + 1) : ""
          continue
        case "resizebox":
          group()
          group()
          out += inline(group(), depth + 1)
          continue
        case "scalebox":
        case "raisebox":
          group()
          option()
          out += inline(group(), depth + 1)
          continue
      }
      if (name in SILENT) {
        for (let i = 0; i < SILENT[name]; i++) {
          option()
          group()
        }
        option()
        continue
      }
      // Not known here: the command goes, what it was given stays.
      const next = skipSpaceInLine(text, at)
      if (text[next] === "[") {
        at = next
        option()
      }
      if (!/[{[]/.test(text[at] ?? "")) at = skipSpaceInLine(text, at)
    }
    return out + "</span>".repeat(open)
  }

  const titleBlock = (depth: number) => {
    const part = (key: string) =>
      about[key] === undefined ? "" : flat(about[key].replace(/\\and\b/g, " \\quad "), depth + 1)
    const [title, subtitle, author, institute, date] = [
      "title",
      "subtitle",
      "author",
      "institute",
      "date",
    ].map(part)
    return `<header>${title && `<h1>${title}</h1>`}${[subtitle, author, institute, date]
      .filter(Boolean)
      .map((line) => `<p>${line}</p>`)
      .join("")}</header>`
  }

  const rest = define(preamble)
  for (const key of ["title", "subtitle", "author", "date", "institute"]) {
    const found = new RegExp(`\\\\${key}\\s*(?:\\[[^\\]]*\\]\\s*)?\\{`).exec(rest)
    if (found) {
      const at = found.index + found[0].length - 1
      about[key] = rest.slice(at + 1, closing(rest, at))
    }
  }
  let html = block(define(body), 0)
  if (footnotes.length)
    html += `<ol class="notes">${footnotes.map((note, i) => `<li id="tex-note-${i + 1}">${note}</li>`).join("")}</ol>`
  return html
    .replace(
      /(?:<p>)?\u0003(?:<\/p>)?/g,
      () =>
        `<nav>${contents
          .map(
            (c) =>
              `<a href="#${c.id}" style="padding-left:${Math.max(0, c.level - 2) * 1.4}em">${c.html.replace(/<\/?a\b[^>]*>/g, "")}</a>`
          )
          .join("")}</nav>`
    )
    .replace(/\u0004([^\u0005]*)\u0005/g, (_, label: string) =>
      escapeHtml(labels.get(label) || "??")
    )
    .replace(/[\u0001\u0002]/g, "")
}

/** Past spaces, but not past the end of a paragraph. */
function skipSpaceInLine(text: string, at: number) {
  const space = /^[ \t]*\n?[ \t]*/.exec(text.slice(at))![0]
  return /^[ \t]*\n/.test(text.slice(at + space.length)) ? at : at + space.length
}

/** What is between \begin and the \end that belongs to it. */
function environmentBody(text: string, at: number, name: string) {
  const mark = new RegExp(
    `\\\\(begin|end)\\s*\\{${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\}`,
    "g"
  )
  mark.lastIndex = at
  let depth = 1
  for (let m = mark.exec(text); m; m = mark.exec(text)) {
    depth += m[1] === "begin" ? 1 : -1
    if (!depth) return { body: text.slice(at, m.index), end: mark.lastIndex }
  }
  return { body: text.slice(at), end: text.length }
}

/** Splits on a separator that is not inside braces or an environment. */
function splitTop(text: string, separator: string) {
  const parts: string[] = []
  let from = 0
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(from, i))
      from = i + separator.length
      i = from - 1
    } else if (text.startsWith("\\begin{", i)) depth++
    else if (text.startsWith("\\end{", i)) depth = Math.max(0, depth - 1)
    else if (text[i] === "\\") i++
    else if (text[i] === "{") depth++
    else if (text[i] === "}") depth = Math.max(0, depth - 1)
  }
  parts.push(text.slice(from))
  return parts
}

/** The \items of a list, not those of lists inside it. */
function splitItems(text: string) {
  const items: { mark?: string; text: string }[] = []
  let depth = 0
  let from = -1
  let mark: string | undefined
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith("\\begin{", i)) depth++
    else if (text.startsWith("\\end{", i)) depth--
    else if (depth === 0 && /^\\item(?![A-Za-z])/.test(text.slice(i, i + 6))) {
      if (from >= 0) items.push({ mark, text: text.slice(from, i) })
      from = i + 5
      const given = /^\s*\[((?:[^\]{}]|\{[^}]*\})*)\]/.exec(text.slice(from))
      mark = given?.[1]
      if (given) from += given[0].length
      i = from - 1
    } else if (text[i] === "\\") i++
  }
  if (from >= 0) items.push({ mark, text: text.slice(from) })
  return items
}
