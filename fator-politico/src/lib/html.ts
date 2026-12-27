import { load } from "cheerio";
import { marked } from "marked";
import sanitize from "sanitize-html";
import { SITE } from "./config";
import { slugNome } from "./texto";

/** Markdown da redação para HTML seguro. H1 é da manchete; no corpo, começa em H2. */
export function paraHtml(md: string) {
  const bruto = marked.parse(md.replace(/^#\s/gm, "## "), { async: false, gfm: true });
  const vistos = new Map<string, number>();
  return sanitize(bruto, {
    allowedTags: ["p", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "strong", "em", "a", "br", "hr", "table", "thead", "tbody", "tr", "th", "td", "img", "s"],
    allowedAttributes: { a: ["href", "rel", "target"], img: ["src", "alt", "loading", "width", "height"], h2: ["id"], h3: ["id"], th: ["align"], td: ["align"] },
    allowedSchemes: ["https", "http", "mailto"],
    exclusiveFilter: (f) => f.tag === "img" && !(f.attribs.src ?? "").startsWith("/midia/"),
    transformTags: { a: (_t, a) => { const fora = /^https?:/.test(a.href ?? "") && !(a.href ?? "").startsWith(SITE()); return { tagName: "a", attribs: (fora ? { href: a.href!, rel: "noopener", target: "_blank" } : { href: a.href ?? "#" }) as Record<string, string> }; }, img: (_t, a) => ({ tagName: "img", attribs: { ...a, loading: "lazy" } }) },
  }).replace(/<h([23])>(.*?)<\/h\1>/g, (_m, n, t) => { const b = slugNome(t.replace(/<[^>]+>/g, "")) || "secao", k = vistos.get(b) ?? 0; vistos.set(b, k + 1); return `<h${n} id="${b}${k ? `-${k}` : ""}">${t}</h${n}>`; });
}
export const mdParaTexto = (md: string) => md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^#+\s*/gm, "").replace(/[*_`>]/g, "").trim();

/** Página externa com milhares de marcas aninhadas derruba o interpretador de HTML: é recusada antes. */
export function abrirHtml(html: string) {
  let n = 0, max = 0;
  // Marcas que o HTML deixa sem fechamento não contam.
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)[^>]*?(\/?)>/gi)) {
    if (m[3] || /^(p|li|td|tr|th|dt|dd|option|br|hr|img|input|meta|link|source|area|base|col|embed|track|wbr|param)$/i.test(m[2]!)) continue;
    n = m[1] ? Math.max(0, n - 1) : n + 1; if (n > max) max = n;
  }
  if (max > 400) throw new Error("Página recusada: marcação aninhada demais");
  return load(html);
}
