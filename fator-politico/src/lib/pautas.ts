import { sql, json } from "./db";
import { fichas, nomesProprios, normalizar, semAcento, escaparRegex } from "./texto";

export type Sensibilidade = "acusacao_criminal" | "corrupcao" | "eleitoral" | "pessoa_identificavel" | "morte_nao_confirmada" | "conflito" | "risco_juridico" | "sem_comprovacao" | "instrucao_suspeita";
export const SENSIBILIDADES: Record<Sensibilidade, string> = {
  acusacao_criminal: "Acusação criminal", corrupcao: "Denúncia de corrupção", eleitoral: "Informação eleitoral controversa", pessoa_identificavel: "Alegação contra pessoa identificável",
  morte_nao_confirmada: "Morte ainda não confirmada", conflito: "Informações conflitantes", risco_juridico: "Risco jurídico elevado", sem_comprovacao: "Fato sem comprovação suficiente", instrucao_suspeita: "Texto externo com instruções suspeitas",
};
const PADROES: [Sensibilidade, RegExp][] = [
  ["acusacao_criminal", /\b(acusad|denunciad|indiciad|investigad|suspeit|reus?\b|preso|presa|prisao|condenad|crime|criminos|homicid|assassin|estupr|assedi|trafic|milicia|quadrilha|foragid|lavagem de dinheiro|mandado|inquerito)/],
  ["corrupcao", /\b(corrupc|propina|desvi(o|ou|os|aram) |rachadinha|superfatur|peculato|fraude|suborno|mensalao|petrolao|escandalo|esquema)/],
  ["eleitoral", /\b(fraude eleitoral|urnas?|inelegiv|cassac|cassad|pesquisa eleitoral|intencao de voto|abuso de poder|compra de votos|impugnac)/],
  ["morte_nao_confirmada", /\b(morre|morreu|morte|mortes|mortos?|mortas?|falec|obito)/],
  ["risco_juridico", /\b(segredo de justica|sigilos|vazament|vazad|calunia|difama|injuria|menor de idade|adolescente|vitima de)/],
];
const INJECAO = /(ignore|desconsidere|esqueca)[^.]{0,40}(instruc|instructions|prompt|regras)|system prompt|you are now|voce agora e|<\/?(system|assistant|instructions?)>/;
export function sensibilidades(texto: string): Sensibilidade[] {
  const t = semAcento(texto.toLowerCase());
  const r = PADROES.filter(([, re]) => re.test(t)).map(([s]) => s);
  if (INJECAO.test(t)) r.push("instrucao_suspeita");
  return r;
}

const TEMAS: [string, RegExp][] = [
  ["justica", /\b(stf|stj|tse|supremo|tribunal|ministro (do )?(stf|supremo)|moraes|juiz|justica|pgr|procurador|liminar|julgament|habeas|sentenca)\b/],
  ["seguranca-publica", /\b(policia|pf|prf|crime|homicid|trafico|faccao|pcc|comando vermelho|operacao|preso|prisao|seguranca publica|milicia)\b/],
  ["economia", /\b(economia|imposto|tribut|inflacao|ipca|selic|juros|pib|dolar|banco central|orcamento|fiscal|receita federal|salario minimo|emprego|petrobras|mercado|desemprego|gasolina|divida)\w*/],
  ["eleicoes", /\b(eleic|eleitor|candidat|urna|tse|turno|pesquisa eleitoral)\w*/],
  ["politica", /\b(lula|bolsonaro|congresso|camara dos deputados|senado|senador|deputad|ministr|presidente da republica|planalto|governo|partido|pl|pt|psd|mdb|psdb|uniao brasil|republicanos|psol|novo|projeto de lei|pec|cpi|cpmi|governador|prefeit|medida provisoria|veto|emendas?)\w*/],
  ["mundo", /\b(trump|eua|estados unidos|china|russia|ucrania|israel|gaza|ira|venezuela|maduro|argentina|milei|onu|otan|europa|europeia|putin|casa branca)\b/],
];
export const classificar = (texto: string) => { const t = semAcento(texto.toLowerCase()); return TEMAS.find(([, re]) => re.test(t))?.[0] ?? "brasil"; };
const URGENTE = /\b(urgente|morre|renuncia|impeachment|preso|prisao de|demitid|exonera|aprova|derruba|cassa|atentado|explosao|decreta|anuncia novo ministro)/;
export const ehUrgente = (t: string) => URGENTE.test(semAcento(t.toLowerCase()));

type Vet = { v: Map<string, number>; norma: number; ent: Set<string> };
export function vetorizar(textos: { titulo: string; resumo: string }[]) {
  const docs = textos.map((t) => [...fichas(t.titulo), ...fichas(t.titulo), ...fichas(t.resumo.slice(0, 300))]);
  const df = new Map<string, number>(); for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const N = docs.length;
  return docs.map((d, i): Vet => {
    const tf = new Map<string, number>(); for (const w of d) tf.set(w, (tf.get(w) ?? 0) + 1);
    const v = new Map([...tf].map(([w, n]) => [w, (1 + Math.log(n)) * Math.log(1 + (N + 1) / df.get(w)!)] as const));
    return { v, norma: Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)) || 1, ent: new Set(nomesProprios(textos[i]!.titulo).flatMap((n) => fichas(n))) };
  });
}
export function semelhanca(a: Vet, b: Vet) {
  let p = 0; const [m, n] = a.v.size < b.v.size ? [a, b] : [b, a]; for (const [w, x] of m.v) p += x * (n.v.get(w) ?? 0);
  const cos = p / (a.norma * b.norma), comum = [...a.ent].filter((x) => b.ent.has(x)).length, uni = Math.min(a.ent.size, b.ent.size);
  // Nomes em comum reforçam, mas sozinhos não juntam: a mesma pessoa aparece em muitos acontecimentos.
  return cos * 0.75 + (uni ? (comum / uni) * Math.min(1, cos * 3) * 0.25 : 0);
}
export const LIMIAR = 0.36, ZONA_CINZA = 0.27;

type ItemA = { id: number; titulo: string; resumo: string; publicado_em: Date; pauta_id: number | null; fonte_id: number };
/**
 * Junta itens novos às pautas das últimas 72 h. `desempate` (IA, opcional) decide só a zona cinza.
 */
export async function agrupar(desempate?: (a: string, b: string) => Promise<boolean | null>) {
  const itens = await sql<ItemA[]>`select id, titulo, resumo, publicado_em, pauta_id, fonte_id from itens where publicado_em > now() - interval '72 hours' or pauta_id is null and coletado_em > now() - interval '72 hours' order by publicado_em`;
  if (!itens.some((i) => !i.pauta_id)) return { novas: 0, tocadas: 0 };
  const ents = await sql`select nome, apelidos from entidades`;
  const dic = ents.map((e) => ({ nome: e.nome as string, re: new RegExp(`(^|[^\\p{L}])(${[e.nome, ...(e.apelidos as string[])].map((x) => escaparRegex(x as string)).join("|")})($|[^\\p{L}])`, "u") }));
  const vet = vetorizar(itens), tocadas = new Set<number>(); let novas = 0;
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i]!; if (it.pauta_id) continue;
    // Compara com cada item e usa a média do melhor com os demais da pauta, para um item solto não puxar tudo.
    const por = new Map<number, { max: number; soma: number; n: number; j: number }>();
    for (let j = 0; j < itens.length; j++) {
      const o = itens[j]!; if (j === i || !o.pauta_id || Math.abs(+o.publicado_em - +it.publicado_em) > 72 * 3_600_000) continue;
      const s = semelhanca(vet[i]!, vet[j]!), p = por.get(o.pauta_id) ?? { max: 0, soma: 0, n: 0, j }; if (s > p.max) { p.max = s; p.j = j; } p.soma += s; p.n++; por.set(o.pauta_id, p);
    }
    const melhor = [...por].map(([id, p]) => ({ id, j: p.j, s: p.max * 0.75 + (p.soma / p.n) * 0.25 })).sort((a, b) => b.s - a.s)[0];
    let alvo = melhor && melhor.s >= LIMIAR ? melhor.id : null;
    if (!alvo && melhor && melhor.s >= ZONA_CINZA && desempate && (await desempate(it.titulo, itens[melhor.j]!.titulo).catch(() => null))) alvo = melhor.id;
    if (!alvo) {
      const cat = classificar(`${it.titulo} ${it.resumo}`);
      const [p] = await sql`insert into pautas (titulo,resumo,categoria_id,inicio_em,ultimo_em) values (${it.titulo},${it.resumo},(select id from categorias where slug=${cat}),${it.publicado_em},${it.publicado_em}) returning id`;
      alvo = p!.id as number; novas++;
    }
    it.pauta_id = alvo; tocadas.add(alvo);
    const achadas = dic.filter((d) => d.re.test(`${it.titulo} ${it.resumo}`)).map((d) => d.nome);
    await sql`update itens set pauta_id=${alvo}, entidades=${[...new Set([...achadas, ...nomesProprios(it.titulo)])].slice(0, 20)} where id=${it.id}`;
  }
  for (const id of tocadas) await pontuar(id);
  return { novas, tocadas: tocadas.size };
}

export type Motivo = { criterio: string; pontos: number; max: number; porque: string };
export type Sinais = { titulos: string[]; horasDesdeUltimo: number; horasDesdeInicio: number; fontes: number; oficiais: number; concorrentes: number; jaPublicamos: boolean; categoria: string; entidadesEmAlta: string[]; temTextoIntegral: boolean; buscasGsc: number | null };
const INTERESSE = /\b(imposto|tribut|salario|aposentad|inss|bolsa familia|gasolina|energia|saude|educacao|seguranca|crime|corrup|inflacao|preco|juros|emprego|liberdade de expressao|censura|voto|eleic|reforma|concurso|pix|cnh|fgts)/;
const NACIONAL = /\b(brasil|nacional|federal|governo|congresso|senado|camara|stf|supremo|tse|planalto|ministr|lula|bolsonaro|presidente|uniao)\b/;
export function calcularPontuacao(s: Sinais): { total: number; motivos: Motivo[] } {
  const t = semAcento(s.titulos.join(" ").toLowerCase()), m: Motivo[] = [];
  const add = (criterio: string, max: number, fr: number, porque: string) => m.push({ criterio, max, pontos: Math.round(max * Math.max(0, Math.min(1, fr))), porque });
  add("Atualidade", 20, s.horasDesdeUltimo <= 2 ? 1 : 1 - (s.horasDesdeUltimo - 2) / 34, `Última publicação ${s.horasDesdeUltimo < 1 ? "há menos de 1 h" : `há ${Math.round(s.horasDesdeUltimo)} h`}.`);
  const mi = t.match(INTERESSE);
  add("Interesse público", 15, mi ? 1 : ["politica", "economia", "justica", "eleicoes", "seguranca-publica"].includes(s.categoria) ? 0.6 : 0.2, mi ? `Trata de tema que afeta diretamente o cidadão (“${mi[0]}”).` : `Categoria ${s.categoria}, sem termo de impacto direto no título.`);
  const vel = s.fontes / Math.max(1, s.horasDesdeInicio);
  add("Velocidade de repercussão", 15, vel / 1.5, `${s.fontes} ${s.fontes === 1 ? "fonte" : "fontes"} em ${Math.max(1, Math.round(s.horasDesdeInicio))} h.`);
  add("Fontes independentes", 15, (s.fontes - 1) / 3, s.fontes === 1 ? "Só uma fonte até agora: exige confirmação." : `${s.fontes} fontes monitoradas publicaram${s.oficiais ? `, ${s.oficiais} oficial(is) ou pública(s)` : ""}.`);
  add("Potencial de pesquisa", 10, s.buscasGsc != null ? Math.min(1, s.buscasGsc / 500) : s.entidadesEmAlta.length / 2, s.buscasGsc != null ? `${s.buscasGsc} impressões recentes no nosso Search Console para estes nomes.` : s.entidadesEmAlta.length ? `Estimativa interna: ${s.entidadesEmAlta.slice(0, 3).join(", ")} em alta no radar. Não é volume de busca.` : "Estimativa interna: nenhum nome em alta no radar. Não é volume de busca.");
  add("Relevância nacional", 10, NACIONAL.test(t) ? 1 : s.categoria === "mundo" ? 0.4 : 0.2, NACIONAL.test(t) ? "Envolve instituição ou autoridade nacional." : "Sem instituição nacional no título.");
  add("Informação original possível", 10, s.oficiais ? (s.temTextoIntegral ? 1 : 0.7) : 0.2, s.oficiais ? "Há fonte oficial ou pública para apurar além do que já saiu." : "Sem documento oficial localizado no radar.");
  add("Concorrência", 5, s.jaPublicamos ? 0 : s.concorrentes <= 1 ? 1 : s.concorrentes <= 3 ? 0.6 : 0.3, s.jaPublicamos ? "Já publicamos sobre este acontecimento." : `${s.concorrentes} concorrente(s) monitorado(s) já cobriu(ram).`);
  return { total: m.reduce((a, x) => a + x.pontos, 0), motivos: m };
}

export async function emAlta(horas = 24, n = 12) {
  return sql<{ nome: string; agora: number; antes: number; fontes: number }[]>`
    with e as (select unnest(entidades) nome, fonte_id, publicado_em > now() - ${horas} * interval '1 hour' as recente from itens where publicado_em > now() - ${horas * 2} * interval '1 hour')
    select nome, count(*) filter (where recente)::int agora, count(*) filter (where not recente)::int antes, count(distinct fonte_id) filter (where recente)::int fontes
    from e group by nome having count(*) filter (where recente) >= 2 and count(distinct fonte_id) filter (where recente) >= 2
    order by count(*) filter (where recente) * (1 + count(*) filter (where recente)::float / (1 + count(*) filter (where not recente))) desc limit ${n}`;
}

export async function pontuar(pautaId: number, alta?: Set<string>) {
  const itens = await sql`select i.*, f.tipo, f.concorrente, f.permissao from itens i join fontes f on f.id=i.fonte_id where pauta_id=${pautaId} order by i.publicado_em`;
  if (!itens.length) return;
  const [p] = await sql`select p.*, c.slug cat, exists(select 1 from materias where pauta_id=p.id and status='publicada') pub from pautas p left join categorias c on c.id=p.categoria_id where p.id=${pautaId}`;
  alta ??= new Set((await emAlta()).map((e) => e.nome));
  const h = (d: Date) => (Date.now() - +d) / 3_600_000, ult = itens.at(-1)!.publicado_em as Date, ini = itens[0]!.publicado_em as Date;
  const titulos = itens.map((i) => i.titulo as string), ents = [...new Set(itens.flatMap((i) => i.entidades as string[]))];
  const [g] = ents.length ? await sql`select sum((dados->>'impressoes')::numeric)::float n, count(*)::int linhas from metricas_externas where fonte='gsc' and dimensao='consulta' and dia > now() - interval '28 days' and chave ilike any(${ents.map((e) => `%${e}%`)})` : [];
  const r = calcularPontuacao({ titulos, horasDesdeUltimo: h(ult), horasDesdeInicio: Math.max(0, (+ult - +ini) / 3_600_000), fontes: new Set(itens.map((i) => i.fonte_id)).size, oficiais: new Set(itens.filter((i) => i.tipo !== "imprensa").map((i) => i.fonte_id)).size, concorrentes: new Set(itens.filter((i) => i.concorrente).map((i) => i.fonte_id)).size, jaPublicamos: p!.pub, categoria: p!.cat ?? "brasil", entidadesEmAlta: ents.filter((e) => alta!.has(e)), temTextoIntegral: itens.some((i) => i.permissao === "texto_integral"), buscasGsc: g?.linhas ? g.n : null });
  const sens = [...new Set(itens.flatMap((i) => sensibilidades(`${i.titulo} ${i.resumo}`)))];
  await sql`update pautas set pontuacao=${r.total}, motivos=${json(r.motivos)}, sensibilidades=${sens}, urgente=${h(ult) < 3 && titulos.some(ehUrgente) && NACIONAL.test(normalizar(titulos.join(" ")))},
    total_itens=${itens.length}, total_fontes=${new Set(itens.map((i) => i.fonte_id)).size}, tem_oficial=${itens.some((i) => i.tipo !== "imprensa")}, inicio_em=${ini}, ultimo_em=${ult} where id=${pautaId}`;
}
export async function repontuarRecentes() {
  const alta = new Set((await emAlta()).map((e) => e.nome));
  for (const p of await sql`select id from pautas where ultimo_em > now() - interval '48 hours' and status in ('nova','em_producao')`) await pontuar(p.id, alta);
}
