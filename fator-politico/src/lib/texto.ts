export const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const VAZIAS = new Set("a o as os um uma uns umas de da do das dos em no na nos nas por pelo pela pelos pelas para com sem sob sobre entre e ou mas que se ao aos à às é são foi foram ser ter tem têm há já não sim mais menos muito como quando onde quem qual quais seu sua seus suas ele ela eles elas isso este esta esse essa aquele aquela diz disse dizer afirma afirmou após apos ate até contra vai vão pode podem deve faz fazer ainda também tambem apenas segundo durante desde diante veja saiba entenda confira novo nova ano anos dia dias nesta neste nesse nessa hoje ontem amanha".split(" ").map(semAcento));

export function slug(s: string, max = 70) {
  const palavras = semAcento(s.toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  const uteis = palavras.filter((p) => !VAZIAS.has(p) || /^\d+$/.test(p));
  let r = "";
  for (const p of uteis.length >= 2 ? uteis : palavras) { if ((r + "-" + p).length > max) break; r = r ? `${r}-${p}` : p; }
  return r || "sem-titulo";
}
/** Slug de nomes próprios: mantém preposições (alexandre-de-moraes). */
export const slugNome = (s: string) => semAcento(s.toLowerCase()).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const raiz = (p: string) => p.length < 5 ? p : p.replace(/(amentos?|imentos?|acoes|acao|icoes|icao|mente|adores?|ados?|adas?|idos?|idas?|ando|endo|indo|aram|eram|iram|ou|eu|iu|ar|er|ir|es|s|a|e|o)$/, "");
export const fichas = (s: string) => (semAcento(s.toLowerCase()).match(/[a-z0-9]+/g) ?? []).filter((p) => (p.length > 2 || /^\d+$/.test(p)) && !VAZIAS.has(p)).map(raiz);

/** Nomes próprios de um título em português (caixa de frase): sequências com inicial maiúscula. */
export function nomesProprios(titulo: string) {
  const achados = new Set<string>();
  const re = /(?:\p{Lu}[\p{L}\d.'-]*)(?:\s+(?:(?:de|da|do|das|dos|e)\s+)?\p{Lu}[\p{L}\d.'-]*)*/gu;
  for (const m of titulo.matchAll(re)) {
    const t = m[0].replace(/[.'-]+$/, "");
    const inicioDeFrase = m.index === 0 || /[.!?:"“]\s*$/.test(titulo.slice(0, m.index));
    const partes = t.split(" ");
    if (inicioDeFrase && partes.length === 1 && !/^\p{Lu}{2,}$/u.test(t)) continue;
    if (t.length > 1 && !VAZIAS.has(semAcento(t.toLowerCase()))) achados.add(t);
  }
  return [...achados];
}

export const normalizar = (s: string) => semAcento(s.toLowerCase()).replace(/[“”"«»„‘’']/g, '"').replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
export const contem = (texto: string, trecho: string) => { const t = normalizar(trecho).replace(/^["\s.,;]+|["\s.,;]+$/g, ""); return t.length > 3 && normalizar(texto).includes(t); };

/** Números com seu separador, comparáveis entre "1.234,5" e "1234,5". */
export const numeros = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(/,0+$/, "").replace(/^0+(?=\d)/, ""));
export const citacoes = (s: string) => [...s.matchAll(/[“"]([^”"]{12,}?)[”"]/g)].map((m) => m[1]!.trim());
export const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Fração das sequências de n palavras do texto que aparecem iguais na fonte (citações entre aspas não contam). */
export function sobreposicao(texto: string, fonte: string, n = 7) {
  const seq = (s: string) => { const p = semAcento(s.toLowerCase()).match(/[a-z0-9]+/g) ?? []; const r: string[] = []; for (let i = 0; i + n <= p.length; i++) r.push(p.slice(i, i + n).join(" ")); return r; };
  const a = seq(texto.replace(/[“"][^”"]*[”"]/g, " | ")), b = new Set(seq(fonte));
  return a.length ? a.filter((x) => b.has(x)).length / a.length : 0;
}

export const cortar = (s: string, n: number) => { if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.slice(0, Math.max(c.lastIndexOf(" "), n * 0.6)).replace(/[\s,;:.-]+$/, "") + "…"; };
export const palavras = (s: string) => (s.match(/[\p{L}\d]+/gu) ?? []).length;
export const FUSO = "America/Sao_Paulo";
export const dataHora = (d: Date | string) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(d)).replace(",", " às").replace(/:(\d\d)$/, "h$1");
export const dataCurta = (d: Date | string) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(d));
export function haQuanto(d: Date | string) {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  return m < 1 ? "agora" : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.floor(m / 60)} h` : dataCurta(d);
}
