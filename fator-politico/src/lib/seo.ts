import { normalizar, palavras } from "./texto";
import { mdParaTexto } from "./html";
export type Regra = { regra: string; pontos: number; max: number; dica: string };
export type ParaSeo = { titulo: string; titulo_seo: string; meta_descricao: string; slug: string; palavra_chave: string; corpo_md: string; subtitulo: string; tem_imagem: boolean; largura_imagem: number; alt_imagem: string; tags: number; fontes: number; titulo_repetido: boolean; descricao_repetida: boolean; chave_repetida: string | null };

/** Pontuação interna, por regras fixas e visíveis. Não é avaliação do Google. */
export function pontuarSeo(m: ParaSeo): { total: number; regras: Regra[] } {
  const r: Regra[] = [], txt = mdParaTexto(m.corpo_md), n = palavras(txt), k = normalizar(m.palavra_chave), tem = (s: string) => { const t = normalizar(s); return !!k && k.split(" ").filter((p) => p.length > 2).every((p) => t.includes(p)); };
  const add = (regra: string, max: number, ok: boolean | number, dica: string) => { const f = Number(ok); r.push({ regra, max, pontos: Math.round(max * f), dica: f >= 1 ? "" : dica }); };
  const ts = m.titulo_seo || m.titulo;
  add("Título SEO entre 30 e 65 caracteres", 10, ts.length >= 30 && ts.length <= 65 ? 1 : ts.length <= 75 && ts.length >= 20 ? 0.5 : 0, `Tem ${ts.length} caracteres.`);
  add("Palavra-chave no título", 12, tem(ts) || tem(m.titulo), m.palavra_chave ? `Inclua “${m.palavra_chave}”.` : "Defina a palavra-chave.");
  add("Meta description entre 110 e 160 caracteres", 10, m.meta_descricao.length >= 110 && m.meta_descricao.length <= 160 ? 1 : m.meta_descricao.length >= 70 && m.meta_descricao.length <= 180 ? 0.5 : 0, `Tem ${m.meta_descricao.length} caracteres.`);
  add("Palavra-chave na abertura", 8, tem(txt.slice(0, 600)), "Cite o tema no primeiro parágrafo.");
  add("Endereço curto e descritivo", 8, /^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.slug) && m.slug.length <= 75 && m.slug.split("-").length >= 3, "Use de 3 a 10 palavras, sem acento, com hífens.");
  add("Texto com profundidade", 10, n >= 300 ? 1 : n >= 180 ? 0.6 : 0.2, `Tem ${n} palavras; notícia curta rende menos que 300.`);
  add("Intertítulos", 6, /^##\s/m.test(m.corpo_md) || n < 350, "Divida o texto com intertítulos (##).");
  add("Links internos", 8, /\]\((\/|https:\/\/fatorpolitico\.com\.br)/.test(m.corpo_md), "Ligue o texto a uma página de assunto ou matéria relacionada.");
  add("Fontes com link", 8, m.fontes >= 2 ? 1 : m.fontes ? 0.6 : 0, "Aponte para o documento ou a fonte original.");
  add("Imagem de 1200 px ou mais", 8, m.tem_imagem ? (m.largura_imagem >= 1200 ? 1 : 0.4) : 0, m.tem_imagem ? `A imagem tem ${m.largura_imagem} px.` : "Sem imagem principal. O Discover quase não mostra matéria sem foto.");
  add("Texto alternativo da imagem", 4, m.tem_imagem && m.alt_imagem.length > 10, "Descreva a imagem.");
  add("Tags", 3, m.tags >= 2 && m.tags <= 8, "Use de 2 a 8 tags.");
  add("Título e descrição únicos", 5, !m.titulo_repetido && !m.descricao_repetida, "Já existe outra página com o mesmo título ou descrição.");
  return { total: r.reduce((a, x) => a + x.pontos, 0), regras: m.chave_repetida ? [...r, { regra: "Canibalização", pontos: 0, max: 0, dica: `“${m.chave_repetida}” já disputa a mesma palavra-chave.` }] : r };
}

const CLICHE = /\b(entenda|voce nao vai acreditar|chocante|bomba|imperdivel|inacreditavel|veja o que|saiba tudo)\b/;
export type Canal = "jornalistica" | "pesquisa" | "discover" | "social" | "notificacao";
export const CANAIS: Record<Canal, { nome: string; max: number }> = { jornalistica: { nome: "Jornalística", max: 90 }, pesquisa: { nome: "Pesquisa", max: 60 }, discover: { nome: "Google Discover", max: 100 }, social: { nome: "Redes sociais", max: 110 }, notificacao: { nome: "Notificações", max: 65 } };
/** Critérios de título medidos no texto. “Potencial de cliques” é sinal de clareza e concretude, não previsão. */
export function avaliarManchete(texto: string, canal: Canal, corpo: string, chave: string) {
  const t = normalizar(texto), c = normalizar(corpo), sig = t.match(/[a-z0-9]{4,}/g) ?? [], presentes = sig.filter((w) => c.includes(w.slice(0, Math.max(4, w.length - 2)))).length / Math.max(1, sig.length);
  const nums = texto.match(/\d+/g) ?? [], numOk = nums.every((n) => c.includes(n));
  const d = [
    { criterio: "Clareza", nota: Math.round(100 * (texto.length <= CANAIS[canal].max ? 1 : Math.max(0, 1 - (texto.length - CANAIS[canal].max) / 40)) * (palavras(texto) >= 5 ? 1 : 0.6)) },
    { criterio: "Interesse", nota: Math.min(100, 50 + (nums.length ? 20 : 0) + (/\p{Lu}[\p{L}]+/u.test(texto.slice(1)) ? 30 : 0)) },
    { criterio: "Precisão factual", nota: numOk ? 100 : 0 },
    { criterio: "Curiosidade legítima", nota: CLICHE.test(t) || /[!?]{2}|\p{Lu}{12}/u.test(texto) ? 20 : 90 },
    { criterio: "Potencial de cliques (estimativa)", nota: chave && normalizar(chave).split(" ").every((p) => t.includes(p)) ? 90 : 60 },
    { criterio: "Correspondência com o conteúdo", nota: Math.round(presentes * 100) },
  ];
  return { nota: numOk ? Math.round(d.reduce((a, x) => a + x.nota, 0) / d.length) : 0, detalhe: d };
}
