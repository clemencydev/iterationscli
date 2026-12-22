import assert from "node:assert/strict"
import test from "node:test"
import { TEMPLATES } from "../lib/latex.ts"
import { texToHtml } from "../lib/tex-html.ts"

const view = (main, files = {}, more = {}) =>
  texToHtml({
    files: { "main.tex": main, ...files },
    main: "main.tex",
    image: (path) => (path === "logo.png" ? "blob:logo" : null),
    math: (tex, display) => `<m${display ? " d" : ""}>${tex.trim()}</m>`,
    ...more,
  })
const doc = (body, head = "") =>
  `\\documentclass{article}\n${head}\n\\begin{document}\n${body}\n\\end{document}`

test("paragraphs, styles, quotes and dashes", () => {
  const html = view(doc("One \\textbf{bold} -- ``said''. % note\n\nTwo \\emph{more} 50\\% off."))
  assert.match(html, /<p>One <strong>bold<\/strong> \u2013 \u201csaid\u201d\./)
  assert.match(html, /<p>Two <em>more<\/em> 50% off\.<\/p>/)
  assert.doesNotMatch(html, /note/)
})

test("headings are numbered, listed and referred to", () => {
  const html = view(
    doc("\\tableofcontents\n\\section{A}\n\\subsection{B}\\label{b}\n\\section*{C}\n\\section{D}\nSee \\ref{b} and \\ref{gone}.")
  )
  assert.match(html, /<h2[^>]*><span class="number">1<\/span> A<\/h2>/)
  assert.match(html, /<h3[^>]*><span class="number">1\.1<\/span> B<\/h3>/)
  assert.match(html, /<h2[^>]*>C<\/h2>/)
  assert.match(html, /<nav>.*A.*B.*D.*<\/nav>/s)
  assert.match(html, />1\.1<\/a> and <a[^>]*>\?\?<\/a>/)
})

test("lists nest, tables and figures come out", () => {
  const html = view(
    doc(`\\begin{itemize}
\\item One
\\begin{enumerate}\\item In\\end{enumerate}
\\item[!] Two
\\end{itemize}
\\begin{table}[h]\\begin{tabular}{l|c}\\hline a & b \\\\ \\hline \\multicolumn{2}{c}{wide} \\\\\\end{tabular}\\caption{T}\\label{t}\\end{table}
\\begin{figure}\\includegraphics[width=2cm]{logo.png}\\caption{Logo}\\end{figure}
\\includegraphics{other.png} Table \\ref{t}`)
  )
  assert.match(html, /<ul><li>.*One.*<ol><li>In<\/li><\/ol>.*<\/li><li class="marked">/s)
  assert.match(html, /<td>a<\/td><td style="text-align:center">b<\/td>/)
  assert.match(html, /colspan="2"[^>]*>wide/)
  assert.match(html, /<img src="blob:logo" alt="logo.png">/)
  assert.match(html, /<b>Figure 1:<\/b> Logo/)
  assert.match(html, /class="missing">other.png/)
  assert.match(html, /Table <a[^>]*>1<\/a>/)
})

test("maths is handed over, with its number", () => {
  const html = view(doc("Let $a<b$ and \\[x^2\\] \\begin{equation}\\label{e}y\\end{equation} \\eqref{e} \\begin{align*}a&=b\\\\c&=d\\end{align*}"))
  assert.match(html, /<m>a<b<\/m>/)
  assert.match(html, /<m d>x\^2<\/m>/)
  assert.match(html, /<m d>y<\/m><span>\(1\)<\/span>/)
  assert.match(html, /\(1\)<\/a>/)
  assert.match(html, /begin\{align\*\}a&=b/)
})

test("the author's own commands and other files are used", () => {
  const html = view(
    doc("\\hi{Ann} \\hi[Bye]{Bo}\\input{part}", "\\newcommand{\\hi}[2][Hello]{\\textbf{#1} #2.}"),
    { "part.tex": "From the part." }
  )
  assert.match(html, /<strong>Hello<\/strong> Ann\. <strong>Bye<\/strong> Bo\.From the part\./)
})

test("nothing in the source becomes markup", () => {
  const html = view(
    doc(`<script>alert(1)</script> \\href{javascript:alert(1)}{x} \\href{https://a.b/"onmouseover="1}{y}
\\begin{verbatim}
<b>100% & {raw}</b>
\\end{verbatim}
\\includegraphics{"><img src=x>} \\label{"><i>} \\textcolor{red;background:url(x)}{z} \\ref{<u>}`)
  )
  assert.doesNotMatch(html, /<script|javascript:|<img|<i>|<u>|url\(/)
  assert.doesNotMatch(html, /"onmouseover/)
  assert.match(html, /<pre>&lt;b&gt;100% &amp; \{raw\}&lt;\/b&gt;<\/pre>/)
})

test("a command that calls itself does not hang", () => {
  const html = view(doc("\\a end", "\\newcommand{\\a}{x\\a\\a}"))
  assert.ok(html.length < 5_000_000)
})

test("every template can be shown", () => {
  for (const template of TEMPLATES) {
    const files = Object.fromEntries(template.files.map((f) => [f.name, f.text]))
    const main = template.files[template.main]?.name ?? template.files[0].name
    const html = texToHtml({
      files,
      main,
      image: () => null,
      math: (tex) => `<m>${tex.length}</m>`,
    })
    const text = html.replace(/<[^>]+>/g, "")
    assert.ok(text.trim().length > 25, `${template.id}: ${text.slice(0, 80)}`)
    // A few say in their text which command to use.
    assert.doesNotMatch(
      text.replace(/\\(includegraphics|documentclass|input|cite|bibliography|usepackage|section)\b/g, ""),
      /\\[a-z]{3,}/i,
      template.id
    )
  }
})
