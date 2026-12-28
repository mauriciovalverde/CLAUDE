import type { z } from "zod";
import { sql, json } from "./db";
import { config, SITE, type Modo } from "./config";
import { garantirTexto } from "./coleta";
import { buscarEducado } from "./rede";
import { AguardandoResposta, pedir } from "./ia/chamar";
import { Apuracao, Redacao, Revisao, Seo, Titulos, Resumos, SISTEMAS } from "./ia/tarefas";
import { citacoes, contem, numeros, sobreposicao, cortar, dataHora, normalizar } from "./texto";
import { mdParaTexto } from "./html";
import { linksInternos, modoDaPauta, parecidaPublicada, publicar, recalcularSeo, salvarMateria, ErroPublicacao } from "./materias";
import { sensibilidades, SENSIBILIDADES, type Sensibilidade } from "./pautas";
import { avaliarManchete, type Canal } from "./seo";
import { alertar, registrarErro } from "./registro";
import { enfileirar } from "./fila";

export type FonteDossie = { codigo: string; item_id: number | null; veiculo: string; tipo: string; permissao: string; titulo: string; url: string; quando: string; texto: string };
export type Dossie = { fontes: FonteDossie[]; acervo: { titulo: string; url: string; texto: string }[]; suspeito: boolean };
type FatoOk = z.infer<typeof Apuracao>["fatos"][number] & { url: string; veiculo: string };
export type Conferencia = { ok: FatoOk[]; recusados: { codigo: string; texto: string; motivo: string }[] };

export const ETAPAS = [["dossie", "Fontes e documentos"], ["apuracao", "Apuração dos fatos"], ["conferencia", "Conferência dos fatos"], ["redacao", "Produção original"], ["revisao", "Revisão editorial"], ["originalidade", "Originalidade"], ["seo", "SEO"], ["manchetes", "Manchetes"], ["imagem", "Imagem"], ["validacao", "Validação final"], ["decisao", "Publicação ou revisão humana"]] as const;
export type NomeEtapa = (typeof ETAPAS)[number][0];
type Ctx = { id: number; pauta: any; modo: Modo; materiaId: number | null; de: <T>(n: NomeEtapa) => T };

/** Conferência por código, não por IA: o trecho tem de existir na fonte e todo número do fato tem de estar no trecho. */
export function conferirFatos(fatos: z.infer<typeof Apuracao>["fatos"], fontes: FonteDossie[]): Conferencia {
  const r: Conferencia = { ok: [], recusados: [] }, vistos = new Set<string>();
  for (const f of fatos) {
    const s = fontes.find((x) => x.codigo === f.fonte), rec = (motivo: string) => r.recusados.push({ codigo: f.codigo, texto: f.texto, motivo });
    if (!s) { rec(`Fonte ${f.fonte} não existe`); continue; }
    if (vistos.has(f.codigo)) { rec("Código repetido"); continue; }
    if (f.trecho.trim().split(/\s+/).length < 4 || !contem(`${s.titulo}\n${s.texto}`, f.trecho)) { rec("O trecho citado não aparece na fonte"); continue; }
    const base = new Set(numeros(`${f.trecho} ${s.quando}`)), faltam = numeros(f.texto).filter((n) => !base.has(n));
    if (faltam.length) { rec(`Número fora do trecho: ${faltam.join(", ")}`); continue; }
    vistos.add(f.codigo); r.ok.push({ ...f, url: s.url, veiculo: s.veiculo });
  }
  return r;
}
/** Checagens objetivas do texto pronto contra os fatos conferidos. */
export function conferirTexto(red: z.infer<typeof Redacao>, fatos: FatoOk[], fontes: FonteDossie[]) {
  const p: string[] = [], cod = new Map(fatos.map((f) => [f.codigo, f])), todos = fontes.map((s) => `${s.titulo}\n${s.texto}`).join("\n");
  const ver = (texto: string, ids: string[], onde: string, exige = true) => {
    const ruins = ids.filter((i) => !cod.has(i)); if (ruins.length) p.push(`${onde}: cita fato não conferido (${ruins.join(", ")})`);
    if (exige && !ids.some((i) => cod.has(i))) p.push(`${onde}: sem fato que sustente “${cortar(texto, 80)}”`);
    const base = new Set(ids.flatMap((i) => { const f = cod.get(i); return f ? numeros(`${f.texto} ${f.trecho} ${fontes.find((s) => s.codigo === f.fonte)?.quando ?? ""}`) : []; }));
    const n = numeros(texto).filter((x) => !base.has(x)); if (n.length) p.push(`${onde}: número sem respaldo nos fatos citados (${n.join(", ")})`);
    for (const c of citacoes(texto)) if (!contem(todos, c)) p.push(`${onde}: aspas que não existem nas fontes: “${cortar(c, 80)}”`);
  };
  red.blocos.forEach((b, i) => { if (!/intertitulo/.test(b.tipo)) ver(b.texto, b.fatos, `Bloco ${i + 1}`); });
  red.faq.forEach((q, i) => ver(q.resposta, q.fatos, `Pergunta ${i + 1}`));
  const tudo = fatos.map((f) => f.codigo); ver(red.titulo, tudo, "Título", false); ver(red.subtitulo, tudo, "Subtítulo", false); ver(red.o_fator, tudo, "O fator", false);
  return p;
}
export function blocosParaMd(blocos: z.infer<typeof Redacao>["blocos"]) {
  return blocos.map((b) => { const t = b.texto.trim(); return b.tipo === "intertitulo" ? `## ${t}` : b.tipo === "subintertitulo" ? `### ${t}` : b.tipo === "lista" ? t.split("\n").map((l) => `- ${l.replace(/^[-•*]\s*/, "")}`).join("\n") : b.tipo === "citacao" ? `> ${t.replace(/\n/g, "\n> ")}` : t; }).join("\n\n");
}
const limpo = (s: string) => s.replace(/</g, "‹").replace(/>/g, "›");
const listaFatos = (f: FatoOk[]) => f.map((x) => `${x.codigo} [${x.veiculo}]: ${x.texto}\n   trecho: "${x.trecho}"`).join("\n");

async function proposicoes(texto: string) {
  const r: Omit<FonteDossie, "codigo">[] = [], achadas = [...new Set([...texto.matchAll(/\b(PL|PEC|PLP|MP|MPV|PDL)\s?(?:n[ºo.°]\s*)?(\d{1,2}\.?\d{1,3})(?:\/|\s+de\s+)(\d{4})\b/g)].map((m) => `${m[1] === "MP" ? "MPV" : m[1]}|${m[2]!.replace(".", "")}|${m[3]}`))].slice(0, 2);
  for (const a of achadas) {
    const [t, n, ano] = a.split("|");
    try {
      const l = JSON.parse((await buscarEducado(`https://dadosabertos.camara.leg.br/api/v2/proposicoes?siglaTipo=${t}&numero=${n}&ano=${ano}`)).texto).dados?.[0]; if (!l) continue;
      const d = JSON.parse((await buscarEducado(`https://dadosabertos.camara.leg.br/api/v2/proposicoes/${l.id}`)).texto).dados, s = d.statusProposicao ?? {};
      r.push({ item_id: null, veiculo: "Câmara dos Deputados (dados abertos)", tipo: "oficial", permissao: "texto_integral", titulo: `${t} ${n}/${ano}`, url: `https://www.camara.leg.br/propostas-legislativas/${l.id}`, quando: s.dataHora ? dataHora(s.dataHora + "-03:00") : "", texto: [`Ementa: ${d.ementa}`, d.ementaDetalhada, s.descricaoSituacao && `Situação: ${s.descricaoSituacao}`, s.descricaoTramitacao && `Tramitação: ${s.descricaoTramitacao}`, s.despacho && `Despacho: ${s.despacho}`].filter(Boolean).join("\n") });
    } catch (e) { await registrarErro("proposicoes", e); }
  }
  return r;
}

const etapas: Record<NomeEtapa, (c: Ctx) => Promise<{ saida: unknown; custo?: number }>> = {
  async dossie({ pauta }) {
    const itens = await sql`select i.*, f.nome, f.tipo, f.permissao, f.prioridade from itens i join fontes f on f.id=i.fonte_id where i.pauta_id=${pauta.id} order by (f.tipo<>'imprensa') desc, f.prioridade, i.publicado_em limit 8`;
    const base: Omit<FonteDossie, "codigo">[] = [];
    for (const i of itens) {
      const t = await garantirTexto(i.id).catch(async (e) => { await registrarErro(`texto:${i.nome}`, e); return ""; });
      base.push({ item_id: i.id, veiculo: i.nome.replace(/:.*| Política$/, ""), tipo: i.tipo, permissao: i.permissao, titulo: i.titulo, url: i.url, quando: dataHora(i.publicado_em), texto: (t || i.resumo).slice(0, 14_000) });
    }
    // Outros documentos oficiais do radar que tratam do mesmo tema
    const of = await sql`select i.id, f.nome from itens i join fontes f on f.id=i.fonte_id where f.tipo<>'imprensa' and i.pauta_id is distinct from ${pauta.id} and i.busca @@ websearch_to_tsquery('portuguese', sem_acento(${pauta.titulo})) order by i.publicado_em desc limit 2`;
    for (const o of of) { const t = await garantirTexto(o.id).catch(() => ""); const [i] = await sql`select * from itens where id=${o.id}`; base.push({ item_id: o.id, veiculo: o.nome.replace(/:.*/, ""), tipo: "oficial", permissao: "texto_integral", titulo: i!.titulo, url: i!.url, quando: dataHora(i!.publicado_em), texto: (t || i!.resumo).slice(0, 6000) }); }
    base.push(...(await proposicoes(base.map((b) => `${b.titulo} ${b.texto}`).join("\n"))));
    const acervo = await sql`select m.titulo, m.slug, m.corpo_md, c.slug cat from materias m join categorias c on c.id=m.categoria_id where m.status='publicada' and exists (select 1 from materia_entidades me join entidades e on e.id=me.entidade_id where me.materia_id=m.id and e.nome = any(${[...new Set(itens.flatMap((i) => i.entidades as string[]))]})) order by m.publicada_em desc limit 3`;
    const vistos = new Set<string>(), fontes = base.filter((b) => !vistos.has(b.url) && vistos.add(b.url)).map((b, i) => ({ codigo: `S${i + 1}`, ...b }));
    const d: Dossie = { fontes, acervo: acervo.map((a) => ({ titulo: a.titulo, url: `${SITE()}/${a.cat}/${a.slug}/`, texto: cortar(mdParaTexto(a.corpo_md), 1500) })), suspeito: fontes.some((f) => sensibilidades(f.titulo + " " + f.texto).includes("instrucao_suspeita")) };
    return { saida: d };
  },
  async apuracao({ id, pauta, de }) {
    const d = de<Dossie>("dossie");
    const usuario = `Hoje: ${new Date(pauta.ultimo_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "full" })} (data da última publicação sobre o assunto).\nAcontecimento: ${limpo(pauta.titulo)}\n\n${d.fontes.map((f) => `<fonte codigo="${f.codigo}" veiculo="${f.veiculo}" tipo="${f.tipo === "imprensa" ? "imprensa, só título e link" : "oficial ou pública"}" publicada="${f.quando}">\n${limpo(f.titulo)}\n${limpo(f.texto)}\n</fonte>`).join("\n\n")}${d.acervo.length ? `\n\nO que o Fator Político já publicou (contexto; não use como fonte de fato novo):\n${d.acervo.map((a) => `<acervo>\n${a.titulo}\n${limpo(a.texto)}\n</acervo>`).join("\n")}` : ""}`;
    const r = await pedir("verificacao", { sistema: SISTEMAS.verificacao, usuario, esquema: Apuracao, execucaoId: id });
    return { saida: r.dados, custo: r.custo };
  },
  async conferencia({ de }) {
    const r = conferirFatos(de<z.infer<typeof Apuracao>>("apuracao").fatos, de<Dossie>("dossie").fontes);
    if (r.ok.length < 2) throw Object.assign(new Error(`Só ${r.ok.length} fato(s) comprovado(s): não há base para uma matéria`), { definitivo: true });
    return { saida: r };
  },
  async redacao({ id, pauta, de }) {
    const a = de<z.infer<typeof Apuracao>>("apuracao"), c = de<Conferencia>("conferencia");
    const r = await pedir("redacao", { sistema: SISTEMAS.redacao, esquema: Redacao, execucaoId: id, usuario: `Acontecimento: ${limpo(a.acontecimento)}\nO que mudou: ${limpo(a.o_que_mudou)}\n\nFatos conferidos (os únicos que você pode usar):\n${limpo(listaFatos(c.ok))}\n\nContradições a tratar com transparência: ${a.contradicoes.map((x) => limpo(x.descricao)).join("; ") || "nenhuma"}\nO que não se sabe: ${a.lacunas.map(limpo).join("; ") || "nada relevante"}` });
    void pauta; return { saida: r.dados, custo: r.custo };
  },
  async revisao({ id, de }) {
    const red = de<z.infer<typeof Redacao>>("redacao"), c = de<Conferencia>("conferencia");
    const r = await pedir("revisao", { sistema: SISTEMAS.revisao, esquema: Revisao, execucaoId: id, usuario: `Fatos conferidos:\n${limpo(listaFatos(c.ok))}\n\n<materia>\nTítulo: ${red.titulo}\nSubtítulo: ${red.subtitulo}\nO fator: ${red.o_fator}\n\n${red.blocos.map((b) => `[${b.tipo}; fatos: ${b.fatos.join(", ") || "nenhum"}] ${b.texto}`).join("\n\n")}\n\nPerguntas:\n${red.faq.map((q) => `${q.pergunta} ${q.resposta}`).join("\n")}\n</materia>` });
    return { saida: r.dados, custo: r.custo };
  },
  async originalidade({ de }) {
    const f = aplicarTrocas(de("redacao"), de("revisao")), txt = f.blocos.map((b) => b.texto).join("\n");
    const porFonte = de<Dossie>("dossie").fontes.map((s) => ({ veiculo: s.veiculo, url: s.url, pct: Math.round(sobreposicao(txt, s.texto) * 1000) / 10 }));
    const rep = await parecidaPublicada(f.titulo);
    return { saida: { maior: Math.max(0, ...porFonte.map((x) => x.pct)), porFonte, parecida: rep ?? null } };
  },
  async seo({ id, de }) {
    const f = aplicarTrocas(de("redacao"), de("revisao"));
    const r = await pedir("seo", { sistema: SISTEMAS.seo, esquema: Seo, execucaoId: id, usuario: textoFinal(f) });
    return { saida: r.dados, custo: r.custo };
  },
  async manchetes({ id, de }) {
    const f = aplicarTrocas(de("redacao"), de("revisao")), s = de<z.infer<typeof Seo>>("seo");
    const r = await pedir("titulos", { sistema: SISTEMAS.titulos, esquema: Titulos, execucaoId: id, usuario: `Palavra-chave: ${s.palavra_chave}\n\n${textoFinal(f)}` });
    const corpo = `${f.titulo} ${f.subtitulo} ${f.blocos.map((b) => b.texto).join(" ")}`;
    return { saida: Object.entries(r.dados).map(([canal, texto]) => ({ canal, texto, ...avaliarManchete(texto, canal as Canal, corpo, s.palavra_chave) })), custo: r.custo };
  },
  async imagem({ de }) {
    const s = de<z.infer<typeof Seo>>("seo");
    const i = await sugerirImagem(s.entidades.map((e) => e.nome), `${s.palavra_chave} ${s.tags.join(" ")}`);
    return { saida: { imagem_id: i[0]?.id ?? null, porque: i[0] ? `Imagem autorizada da biblioteca: ${i[0].titulo}` : "Nenhuma imagem autorizada da biblioteca corresponde ao assunto" } };
  },
  async validacao({ id, pauta, modo, materiaId, de }) {
    const d = de<Dossie>("dossie"), a = de<z.infer<typeof Apuracao>>("apuracao"), c = de<Conferencia>("conferencia"), rv = de<z.infer<typeof Revisao>>("revisao"), o = de<any>("originalidade"), s = de<z.infer<typeof Seo>>("seo"), img = de<any>("imagem"), mans = de<any[]>("manchetes");
    const f = aplicarTrocas(de("redacao"), rv), cfg = await config("publicacao");
    const md = await linksInternos(blocosParaMd(f.blocos)), pend = conferirTexto(f, c.ok, d.fontes);
    const usados = new Set([...f.blocos.flatMap((b) => b.fatos), ...f.faq.flatMap((q) => q.fatos)]), fontesUsadas = d.fontes.filter((x) => c.ok.some((k) => k.fonte === x.codigo && usados.has(k.codigo)));
    const riscos = new Set<Sensibilidade>([...sensibilidades(`${f.titulo} ${f.subtitulo} ${mdParaTexto(md)}`), ...a.riscos, ...rv.riscos]);
    if (a.contradicoes.some((x) => x.relevante)) riscos.add("conflito");
    if (d.suspeito) riscos.add("instrucao_suspeita");
    const motivos = [...riscos].map((r) => SENSIBILIDADES[r]);
    const exige = (ok: boolean, m: string) => { if (!ok) motivos.push(m); };
    exige(a.suficiente, `Apuração considerada insuficiente: ${a.motivo}`);
    exige(new Set(fontesUsadas.map((x) => x.veiculo)).size >= cfg.min_fontes, `Menos de ${cfg.min_fontes} veículos ou órgãos independentes`);
    exige(c.ok.length >= cfg.min_fatos, `Só ${c.ok.length} fatos comprovados`);
    exige(rv.aprovada && !rv.problemas.some((p) => p.gravidade === "bloqueante"), `Revisão apontou: ${rv.problemas.filter((p) => p.gravidade === "bloqueante").map((p) => p.motivo).join("; ") || "não aprovada"}`);
    exige(rv.titulo_corresponde, "O título não corresponde ao texto"); motivos.push(...pend);
    exige(o.maior <= 8, `Texto parecido demais com uma fonte (${o.maior}% de sequências iguais)`);
    exige(!o.parecida, `Parecida com “${o.parecida?.titulo}”`);
    exige(!cfg.exigir_imagem || img.imagem_id, "Sem imagem autorizada");
    const [cat] = await sql`select id from categorias where slug=${a.categoria}`, [aut] = await sql`select id from autores where slug='redacao'`;
    const mid = await salvarMateria(materiaId, { pauta_id: pauta.id, origem: "ia", titulo: f.titulo, subtitulo: f.subtitulo, o_fator: f.o_fator, corpo_md: md, faq: f.faq.map(({ pergunta, resposta }) => ({ pergunta, resposta })), slug: s.slug, titulo_seo: s.titulo_seo, meta_descricao: s.meta_descricao, palavra_chave: s.palavra_chave, palavras_secundarias: s.secundarias, intencao: s.intencao, categoria_id: cat!.id, autor_id: aut!.id, imagem_id: img.imagem_id, urgente: pauta.urgente, verificacao: { fatos: c.ok.length, recusados: c.recusados, contradicoes: a.contradicoes, lacunas: a.lacunas, originalidade: o, revisao: rv.problemas } }, null, { tags: s.tags });
    await sql`update execucoes set materia_id=${mid} where id=${id}`;
    await sql.begin(async (tx) => {
      await tx`delete from materia_fontes where materia_id=${mid}`; await tx`delete from afirmacoes where materia_id=${mid}`; await tx`delete from manchetes where materia_id=${mid}`;
      for (const x of fontesUsadas) await tx`insert into materia_fontes (materia_id,item_id,veiculo,titulo,url) values (${mid},${x.item_id},${x.veiculo},${x.titulo},${x.url}) on conflict do nothing`;
      for (const x of c.ok) await tx`insert into afirmacoes (materia_id,codigo,texto,trecho_fonte,url,veiculo,confere,usada) values (${mid},${x.codigo},${x.texto},${x.trecho},${x.url},${x.veiculo},true,${usados.has(x.codigo)})`;
      for (const m of mans) await tx`insert into manchetes (materia_id,canal,texto,nota,detalhe) values (${mid},${m.canal},${m.texto},${m.nota},${json(m.detalhe)})`;
    });
    const pts = await recalcularSeo(mid);
    exige(pts >= cfg.seo_minimo, `SEO em ${pts}, abaixo do mínimo de ${cfg.seo_minimo}`);
    const unicos = [...new Set(motivos)];
    await sql`update materias set motivos_revisao=${unicos}, status=case when status='rascunho' then 'aprovacao' else status end where id=${mid}`;
    return { saida: { materia_id: mid, motivos: unicos, seo: pts, modo } };
  },
  async decisao({ pauta, modo, de }) {
    const v = de<{ materia_id: number; motivos: string[] }>("validacao");
    if (modo === "automatico" && !v.motivos.length) {
      try { await publicar(v.materia_id, null, { automatico: true }); return { saida: { decisao: "publicada", porque: "Atendeu a todos os critérios do modo automático" } }; }
      catch (e) { if (!(e instanceof ErroPublicacao)) throw e; await sql`update materias set motivos_revisao=array_append(motivos_revisao, ${e.message}) where id=${v.materia_id}`; }
    }
    await alertar("aprovacao", `Aguardando aprovação: ${pauta.titulo}`, { link: `/admin/materias/${v.materia_id}/`, chave: `aprov-${v.materia_id}` });
    return { saida: { decisao: "revisão humana", porque: modo === "automatico" ? "Não atendeu a todos os critérios" : `Modo ${modo === "semi" ? "semiautomático" : "manual"}` } };
  },
};
export function aplicarTrocas(red: z.infer<typeof Redacao>, rev: z.infer<typeof Revisao>): z.infer<typeof Redacao> {
  // Troca da revisão nunca mexe em número nem em aspas: se mexer, é ignorada.
  const ok = rev.trocas.filter((t) => t.de.length > 3 && numeros(t.de).join() === numeros(t.para).join() && citacoes(t.de).map(normalizar).join() === citacoes(t.para).map(normalizar).join());
  const f = (s: string) => ok.reduce((a, t) => a.replace(t.de, () => t.para), s);
  return { ...red, titulo: f(red.titulo), subtitulo: f(red.subtitulo), o_fator: f(red.o_fator), blocos: red.blocos.map((b) => ({ ...b, texto: f(b.texto) })), faq: red.faq.map((q) => ({ ...q, resposta: f(q.resposta) })) };
}
const textoFinal = (f: z.infer<typeof Redacao>) => `<materia>\nTítulo: ${f.titulo}\nSubtítulo: ${f.subtitulo}\n\n${blocosParaMd(f.blocos)}\n</materia>`;

export const sugerirImagem = (nomes: string[], busca: string) => sql<{ id: number; titulo: string }[]>`
  select id, titulo, (select count(*) from unnest(personalidades) p where p = any(${nomes}))*10 + ts_rank(busca, q)*5 as r from imagens, websearch_to_tsquery('portuguese', sem_acento(${busca.split(/\s+/).join(" or ")})) q
  where autorizada and not ilustracao_ia and (personalidades && ${nomes}::text[] or busca @@ q) order by r desc, largura desc limit 6`;

export async function iniciarProducao(pautaId: number, por: string, modo?: Modo) {
  const [viva] = await sql`select id from execucoes where pauta_id=${pautaId} and status in ('rodando','aguardando')`;
  if (viva) return viva.id as number;
  const m = modo ?? (await modoDaPauta(pautaId));
  const id = await sql.begin(async (tx) => {
    const [e] = await tx`insert into execucoes (pauta_id,modo,iniciado_por) values (${pautaId},${m},${por}) returning id`;
    for (const [i, [n]] of ETAPAS.entries()) await tx`insert into etapas (execucao_id,nome,ordem) values (${e!.id},${n},${i})`;
    await tx`update pautas set status='em_producao' where id=${pautaId}`;
    return e!.id as number;
  });
  await enfileirar("produzir", { execucao: id }, { grupo: "ia", chave: `prod-${id}`, prioridade: 3 });
  return id;
}

/** Roda as etapas que faltam. Cada uma grava status, horário, custo e erro, então a execução retoma de onde parou. */
export async function produzir(execId: number) {
  const [e] = await sql`select * from execucoes where id=${execId}`;
  if (!e || ["concluida", "cancelada"].includes(e.status)) return;
  const [pauta] = await sql`select * from pautas where id=${e.pauta_id}`;
  await sql`update execucoes set status='rodando', terminado_em=null where id=${execId}`;
  const linhas = await sql`select * from etapas where execucao_id=${execId} order by ordem`, saidas = new Map(linhas.filter((l) => l.status === "concluida").map((l) => [l.nome, l.saida]));
  for (const l of linhas) {
    if (l.status === "concluida") continue;
    if ((await sql`select status from execucoes where id=${execId}`)[0]!.status === "cancelada") return;
    await sql`update etapas set status='rodando', inicio=now(), fim=null, erro=null, tentativas=tentativas+1 where id=${l.id}`;
    try {
      const [at] = await sql`select materia_id from execucoes where id=${execId}`;
      const r = await etapas[l.nome as NomeEtapa]({ id: execId, pauta, modo: e.modo, materiaId: at!.materia_id, de: <T,>(n: NomeEtapa) => { if (!saidas.has(n)) throw new Error(`Etapa ${n} ainda não rodou`); return saidas.get(n) as T; } });
      saidas.set(l.nome, r.saida);
      await sql`update etapas set status='concluida', fim=now(), saida=${json(r.saida)}, custo_usd=custo_usd+${r.custo ?? 0} where id=${l.id}`;
    } catch (er) {
      const espera = er instanceof AguardandoResposta;
      await sql`update etapas set status=${espera ? "aguardando" : "falhou"}, fim=now(), erro=${espera ? null : (er as Error).message.slice(0, 1000)} where id=${l.id}`;
      await sql`update execucoes set status=${espera ? "aguardando" : "falhou"}, terminado_em=now() where id=${execId}`;
      if (espera) return;
      throw er;
    }
  }
  await sql`update execucoes set status='concluida', terminado_em=now() where id=${execId}`;
}
export async function reprocessar(execId: number, etapa: NomeEtapa) {
  const ordem = ETAPAS.findIndex(([n]) => n === etapa);
  if (ordem < 0) throw new Error("Etapa desconhecida");
  const [m] = await sql`select m.status from execucoes e join materias m on m.id=e.materia_id where e.id=${execId}`;
  if (m?.status === "publicada") throw new Error("A matéria já está no ar: edite-a em vez de reprocessar");
  // Reprocessar pede respostas novas: descarta as guardadas da etapa escolhida em diante.
  const tarefa: Partial<Record<NomeEtapa, string>> = { apuracao: "verificacao", redacao: "redacao", revisao: "revisao", seo: "seo", manchetes: "titulos" };
  await sql`delete from ia_cache where execucao_id=${execId} and tarefa = any(${ETAPAS.slice(ordem).flatMap(([n]) => tarefa[n] ?? [])})`;
  await sql`update etapas set status='pendente', saida=null, erro=null where execucao_id=${execId} and ordem >= ${ordem}`;
  await sql`update execucoes set status='rodando' where id=${execId}`;
  await enfileirar("produzir", { execucao: execId }, { grupo: "ia", chave: `prod-${execId}`, prioridade: 2 });
}

/** Textos por canal. Sem IA disponível, usa um modelo simples montado com título, subtítulo e link. */
export async function gerarResumos(materiaId: number) {
  const [m] = await sql`select m.*, c.slug cat from materias m join categorias c on c.id=m.categoria_id where m.id=${materiaId}`;
  if (!m) return;
  const link = `${SITE()}/${m.cat}/${m.slug}/`, simples: Partial<z.infer<typeof Resumos>> = { whatsapp: `*${m.titulo}*\n\n${m.subtitulo}\n\n{link}`, telegram: `*${m.titulo}*\n\n${m.subtitulo}\n\n{link}`, x: `${cortar(m.titulo, 220)}\n{link}`, facebook: `${m.titulo}\n\n${m.subtitulo}\n\n{link}`, instagram: `${m.titulo}\n\n${m.subtitulo}\n\nLeia no site, link na bio.`, newsletter: `${m.titulo}. ${m.subtitulo}`, push: cortar(m.titulo, 110) };
  const { tarefas } = await config("ia"); let r: Partial<z.infer<typeof Resumos>> = simples;
  if (tarefas.resumos.provedor !== "assistida") try { r = { ...simples, ...(await pedir("resumos", { sistema: SISTEMAS.resumos, esquema: Resumos, usuario: `<materia>\n${m.titulo}\n${m.subtitulo}\n\n${mdParaTexto(m.corpo_md)}\n</materia>` })).dados }; } catch (e) { await registrarErro("resumos", e); }
  for (const [canal, t] of Object.entries(r)) if (t) await sql`insert into distribuicoes (materia_id,canal,conteudo) values (${materiaId},${canal},${t.replaceAll("{link}", link)}) on conflict (materia_id,canal) do nothing`;
}
