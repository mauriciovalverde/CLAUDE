import "../../scripts/env";
import { sql } from "../lib/db";
import { config, salvarConfig, segredo } from "../lib/config";
import { enfileirar, executar, pegar, recuperarOrfaos, type Grupo, type Trabalho } from "../lib/fila";
import { coletar } from "../lib/coleta";
import { agrupar, repontuarRecentes } from "../lib/pautas";
import { gerarResumos, iniciarProducao, produzir } from "../lib/producao";
import { caminho, limparCdn, modoDaPauta, publicar, ErroPublicacao } from "../lib/materias";
import { distribuirAutomatico, enviar } from "../lib/distribuicao";
import { enviarEdicao } from "../lib/newsletter";
import { sincronizarGa4, sincronizarGsc } from "../lib/google";
import { auditarSeo } from "../lib/auditoriaSeo";
import { relatorioDiario } from "../lib/audiencia";
import { alertar, registrarErro } from "../lib/registro";
import { pedir } from "../lib/ia/chamar";
import { Classificacao, SISTEMAS } from "../lib/ia/tarefas";

let parando = false;
const n = (t: Trabalho, k: string) => Number((t.dados as Record<string, unknown>)[k]);
const TAREFAS: Record<string, (t: Trabalho) => Promise<unknown>> = {
  async coletar(t) { const r = await coletar(n(t, "fonte")); if (r.novos) await enfileirar("agrupar", {}, { chave: "agrupar", prioridade: 2 }); },
  async agrupar() {
    const { tarefas } = await config("ia");
    // Uma execução por vez: dois agrupamentos simultâneos criariam pautas repetidas.
    await sql.begin(async (tx) => {
      if (!(await tx`select pg_try_advisory_xact_lock(7003) ok`)[0]!.ok) return;
      await agrupar(tarefas.classificacao.provedor === "assistida" ? undefined : async (a, b) => (await pedir("classificacao", { sistema: SISTEMAS.classificacao, usuario: `<fonte>${a}</fonte>\n<fonte>${b}</fonte>`, esquema: Classificacao, maxSaida: 2000 })).dados.mesmo_acontecimento);
    });
    await enfileirar("auto_producao", {}, { chave: "auto_producao" });
  },
  repontuar: repontuarRecentes,
  async auto_producao() {
    const p = await config("producao"), pub = await config("publicacao"), ia = await config("ia");
    if (!p.automatica || pub.parada || Object.entries(ia.tarefas).some(([k, t]) => !["classificacao", "resumos"].includes(k) && t.provedor === "assistida")) return;
    const [q] = await sql`select count(*)::int n from execucoes where iniciado_por='sistema' and criado_em > now()-interval '24 hours'`; let vaga = p.max_dia - q!.n;
    for (const x of await sql`select id from pautas where status='nova' and pontuacao >= ${p.pontuacao_minima} and ultimo_em > now()-interval '12 hours' and total_fontes >= ${pub.min_fontes} order by urgente desc, pontuacao desc limit 5`) {
      if (vaga <= 0) break; if ((await modoDaPauta(x.id)) === "manual") continue;
      await iniciarProducao(x.id, "sistema"); vaga--;
    }
  },
  produzir: (t) => produzir(n(t, "execucao")),
  async publicar_agendada(t) {
    const id = n(t, "materia");
    try { await publicar(id, null, { agendada: true }); }
    catch (e) {
      if (!(e instanceof ErroPublicacao)) throw e;
      if ((await config("publicacao")).parada) return; // continua agendada até a parada acabar
      await sql`update materias set status='aprovacao', agendada_para=null, motivos_revisao=array_append(motivos_revisao, ${"Agendamento não publicado: " + e.message}) where id=${id} and status='agendada'`;
      await alertar("agendamento", "Matéria agendada não foi publicada", { detalhe: e.message, link: `/admin/materias/${id}/` });
    }
  },
  async pos_publicacao(t) {
    const id = n(t, "materia"); await gerarResumos(id); await distribuirAutomatico(id);
    const [m] = await sql`select m.slug, c.slug cat_slug from materias m join categorias c on c.id=m.categoria_id where m.id=${id}`;
    if (m) await limparCdn(["/", caminho(m as never), `/${m.cat_slug}/`, "/news-sitemap.xml", "/sitemap.xml", "/rss.xml"]);
  },
  enviar: (t) => enviar(n(t, "materia"), String((t.dados as Record<string, unknown>).canal)),
  newsletter: (t) => enviarEdicao(n(t, "edicao")),
  gsc: sincronizarGsc, ga4: sincronizarGa4, auditar_seo: () => auditarSeo(true), relatorio: relatorioDiario,
  async limpeza() {
    const o = await config("operacao");
    // Itens usados como fonte de matéria ficam: são o registro da apuração.
    await sql`delete from itens i where coletado_em < now()-${o.dias_itens}*interval '1 day' and not exists (select 1 from materia_fontes where item_id=i.id)`;
    await sql`delete from pautas p where status in ('nova','descartada') and ultimo_em < now()-${o.dias_itens}*interval '1 day' and not exists (select 1 from itens where pauta_id=p.id)`;
    await sql`delete from visitas where quando < now()-${o.dias_visitas}*interval '1 day'`; await sql`delete from vitais where quando < now()-interval '90 days'`;
    await sql`delete from fila where status in ('concluido','cancelado') and terminado_em < now()-interval '3 days'`; await sql`delete from fonte_verificacoes where quando < now()-interval '30 days'`;
    await sql`delete from sessoes where expira_em < now()`; await sql`delete from limites where expira_em < now()`; await sql`delete from ia_cache where criado_em < now()-interval '30 days'`;
    await sql`delete from erros_sistema where quando < now()-interval '90 days'`; await sql`delete from assinantes where status='pendente' and consentimento_em < now()-interval '30 days'`;
  },
};

const feitos = new Map<string, number>();
const aCada = (k: string, min: number) => { const a = feitos.get(k) ?? 0; if (Date.now() - a < min * 60_000) return false; feitos.set(k, Date.now()); return true; };
async function agenda() {
  // Só um processo agenda por vez, ainda que haja vários trabalhadores.
  await sql.begin(async (tx) => {
    const [t] = await tx`select pg_try_advisory_xact_lock(7004) ok`; if (!t!.ok) return;
    await salvarConfig("operacao", { worker_visto_em: new Date().toISOString() }); await recuperarOrfaos();
    for (const f of await sql`select id, prioridade from fontes where ativo and metodo<>'manual' and proxima_verificacao <= now()`) await enfileirar("coletar", { fonte: f.id }, { grupo: "coleta", chave: `col-${f.id}`, prioridade: f.prioridade, max: 1 });
    for (const m of await sql`select id from materias where status='agendada' and agendada_para <= now()`) if (!(await config("publicacao")).parada) await enfileirar("publicar_agendada", { materia: m.id }, { chave: `ag-${m.id}`, prioridade: 1 });
    if (aCada("repontuar", 10)) await enfileirar("repontuar", {}, { chave: "repontuar" });
    const hora = Number(new Intl.DateTimeFormat("en", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format());
    if (hora >= 6 && aCada("relatorio?", 30) && !(await sql`select 1 from relatorios where dia=(now() at time zone 'America/Sao_Paulo')::date`).length) await enfileirar("relatorio", {}, { chave: "relatorio" });
    if (hora === 3 && aCada("noite", 120)) { await enfileirar("limpeza", {}, { chave: "limpeza" }); await enfileirar("auditar_seo", {}, { chave: "auditar_seo" }); }
    if (aCada("google", 360) && (await segredo("GOOGLE_CONTA_SERVICO"))) { const g = await config("google"); if (g.gsc_site) await enfileirar("gsc", {}, { chave: "gsc" }); if (g.ga4_propriedade) await enfileirar("ga4", {}, { chave: "ga4" }); }
  });
}
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function operario(grupo: Grupo) {
  while (!parando) try {
    const t = await pegar(grupo); if (!t) { await dorme(1500); continue; }
    await executar(t, async (x) => { const f = TAREFAS[x.tipo]; if (!f) throw new Error(`Tarefa desconhecida: ${x.tipo}`); return f(x); });
  } catch (e) { console.error("operário", (e as Error).message); await dorme(5000); }
}
async function relogio() { while (!parando) { try { await agenda(); } catch (e) { await registrarErro("agenda", e); } await dorme(10_000); } }
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { parando = true; console.log("encerrando após os trabalhos em curso"); });
process.on("unhandledRejection", (e) => void registrarErro("worker", e));
console.log("trabalhador iniciado");
await Promise.all([relogio(), ...Array.from({ length: 4 }, () => operario("coleta")), ...Array.from({ length: Number(process.env.IA_SIMULTANEAS ?? 2) }, () => operario("ia")), operario("geral"), operario("geral")]);
await sql.end();
