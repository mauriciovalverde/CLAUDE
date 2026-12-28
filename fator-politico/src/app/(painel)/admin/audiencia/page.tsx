import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { maisLidas, resumo, vitais } from "@/lib/audiencia";
import { dataCurta, dataHora } from "@/lib/texto";
import { Abas, Barra, Botao, Caixa, Et, Num, Tabela, Titulo, reais, usd } from "@/componentes/painel";
import { AutoAtualizar } from "@/componentes/painelc";
import { gerarRelatorio } from "../acoes/operacao";
export const metadata = { title: "Audiência" };
const seg = (s: number) => `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`, n = (x: number) => x.toLocaleString("pt-BR"), dif = (a: number, b: number) => b ? `${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)}% sobre o período anterior` : "sem período anterior para comparar";
export default async function P({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  await exigir("audiencia"); const v = (await searchParams).v ?? "24", h = v === "168" ? 168 : v === "720" ? 720 : 24;
  if (v === "relatorio") return <><Titulo t="Audiência"><Botao acao={gerarRelatorio} c="s">Gerar relatório agora</Botao></Titulo><A a={v} /><Relatorio /></>;
  const desde = sql`now()-${h}*interval '1 hour'`, [r, lidas, vit] = await Promise.all([resumo(h), maisLidas(h, 15), vitais()]);
  const grupo = (c: any, extra = sql``) => sql`select ${c} k, count(*)::int n from visitas v ${extra} where v.quando > ${desde} group by 1 order by n desc limit 12`;
  const [ori, disp, cat, aut, hora] = await Promise.all([grupo(sql`origem`), grupo(sql`dispositivo`), grupo(sql`c.nome`, sql`join materias m on m.id=v.materia_id join categorias c on c.id=m.categoria_id`), grupo(sql`a.nome`, sql`join materias m on m.id=v.materia_id join autores a on a.id=m.autor_id`), sql`select extract(hour from quando at time zone 'America/Sao_Paulo')::int k, count(*)::int n from visitas where quando > ${desde} group by 1 order by 1`]);
  const custo = await sql`select m.id, m.titulo, sum(t.custo_usd)::float c from materias m join execucoes e on e.materia_id=m.id join etapas t on t.execucao_id=e.id where m.status='publicada' and m.publicada_em > ${desde} group by m.id having sum(t.custo_usd) > 0 order by c desc limit 10`, [rec] = await sql`select coalesce(sum(receita_centavos),0)::float v from anuncios where inicio < now() and fim > ${desde}`;
  const T = ({ t, l }: { t: string; l: any[] }) => { const s = l.reduce((a, x) => a + x.n, 0); return <Caixa t={t}><Tabela cols={["", ["Visualizações", "n"]]} vazio="Sem visitas no período." linhas={l.map((x) => ({ k: x.k, c: [<>{x.k}<Barra p={(x.n / s) * 100} /></>, n(x.n)] }))} /></Caixa>; };
  const mh = Math.max(1, ...hora.map((x) => x.n)), VR: Record<string, [string, number, (x: number) => string]> = { LCP: ["Carregamento (LCP)", 2500, (x) => `${(x / 1000).toFixed(2)} s`], INP: ["Resposta ao toque (INP)", 200, (x) => `${Math.round(x)} ms`], CLS: ["Estabilidade (CLS)", 0.1, (x) => x.toFixed(3)] };
  return <><Titulo t="Audiência" d={<>Medição própria, sem cookies, em tempo real. <AutoAtualizar s={30} /></>} /><A a={v} />
    <div className="nums"><Num r="No site agora" v={n(r.agora)} s="últimos 5 minutos" /><Num r="Visitantes por dia somados" v={n(r.visitantes)} s={dif(r.visitantes, r.antes.visitantes)} /><Num r="Visualizações" v={n(r.visualizacoes)} s={dif(r.visualizacoes, r.antes.visualizacoes)} /><Num r="Tempo médio na matéria" v={seg(r.segundos)} /><Num r="Rolagem média" v={`${Math.round(r.rolagem)}%`} /><Num r="Receita de anúncios diretos" v={reais(rec!.v)} s="contratos ativos no período" /></div>
    <Caixa t="Mais acessadas"><Tabela cols={["Matéria", ["Leituras", "n"], ["Antes", "n"], ["Tempo", "n"]]} vazio="Nenhuma leitura registrada no período." linhas={lidas.map((m) => ({ k: m.id, c: [<><Link href={`/admin/materias/${m.id}/`}><strong>{m.titulo}</strong></Link> {m.leituras > 20 && m.leituras > m.antes * 2 && <Et c="ok">Em crescimento</Et>}</>, n(m.leituras), n(m.antes), seg(m.segundos)] }))} /></Caixa>
    <div className="gd"><T t="Origem" l={ori} /><T t="Aparelho" l={disp} /><T t="Categoria" l={cat} /><T t="Autor" l={aut} />
      <Caixa t="Horário (Brasília)">{hora.length ? <div style={{ display: "flex", alignItems: "end", gap: 2, height: 130 }} role="img" aria-label={hora.map((x) => `${x.k}h: ${x.n}`).join(", ")}>{Array.from({ length: 24 }, (_, i) => { const x = hora.find((y) => y.k === i)?.n ?? 0; return <div key={i} title={`${i}h: ${x}`} style={{ flex: 1, height: `${Math.max(1, (x / mh) * 100)}%`, background: x === mh ? "var(--m)" : "var(--p)" }} />; })}</div> : <p className="m">Sem visitas no período.</p>}{hora.length > 0 && <p className="m" style={{ display: "flex", justifyContent: "space-between" }}><span>0h</span><span>12h</span><span>23h</span></p>}</Caixa>
      <Caixa t="Velocidade real (28 dias)"><Tabela cols={["Medida", ["p75", "n"], ""]} vazio="Ainda sem medições de leitores." linhas={vit.map((x) => { const [t, m, f] = VR[x.metrica]!; return { k: x.metrica, c: [<>{t}<p className="m">{n(x.n)} amostras{x.n < 200 && ", ainda poucas"}</p></>, f(x.p75), x.p75 <= m ? <Et key="e" c="ok">Dentro da meta</Et> : <Et key="e" c="er">Acima da meta</Et>] }; })} /></Caixa>
      <Caixa t="Custo de IA por matéria"><Tabela cols={["Matéria", ["Custo", "n"]]} vazio="Sem custo de IA registrado no período." linhas={custo.map((c) => ({ k: c.id, c: [c.titulo, usd(c.c)] }))} /></Caixa></div></>;
}
const A = ({ a }: { a: string }) => <Abas a={a} l={[["24", "24 horas"], ["168", "7 dias"], ["720", "30 dias"], ["relatorio", "Relatório diário"], ["google", "Google e Discover", "/admin/google/"]]} />;
async function Relatorio() {
  const l = await sql`select * from relatorios order by dia desc limit 14`; if (!l.length) return <Caixa><p className="m">O relatório sai todos os dias às 6h. O primeiro ainda não foi gerado.</p></Caixa>;
  return <>{l.map((r, i) => <Caixa key={+r.dia} t={`Relatório de ${dataCurta(new Date(+r.dia + 12 * 3600_000))}`}><p>{n(r.dados.audiencia.visualizacoes)} visualizações, {n(r.dados.audiencia.visitantes)} visitantes, {r.dados.producao.publicadas} matéria(s) publicada(s), {usd(r.dados.gastoIaDia)} de IA.</p>{r.dados.recomendacoes.length > 0 && <details open={!i}><summary>Recomendações</summary><ul>{r.dados.recomendacoes.map((x: string) => <li key={x}>{x}</li>)}</ul></details>}<p className="m">Gerado em {dataHora(r.criado_em)}</p></Caixa>)}</>;
}
