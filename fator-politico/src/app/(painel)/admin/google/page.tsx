import Link from "next/link";
import { exigir, pode } from "@/lib/auth";
import { sql } from "@/lib/db";
import { config, segredosConfigurados } from "@/lib/config";
import { dataCurta, dataHora } from "@/lib/texto";
import { Abas, Botao, Caixa, Cp, Num, Tabela, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { inspecionarUrl, sincronizarGoogle } from "../acoes/operacao";
export const metadata = { title: "Google e Discover" };
const n = (x: number) => Math.round(x).toLocaleString("pt-BR");
export default async function P({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const u = await exigir("audiencia"), v = (await searchParams).v ?? "gsc", g = await config("google"), s = await segredosConfigurados(), okG = !!s.GOOGLE_CONTA_SERVICO && !!(v === "ga4" ? g.ga4_propriedade : g.gsc_site), fonte = ["gsc", "discover", "googlenews", "ga4"].includes(v) ? v : "gsc";
  const [t] = await sql`select max(coletado_em) u, max(dia) d, count(*)::int n from metricas_externas where fonte=${fonte}`;
  const tab = (d: string) => sql`select chave, sum((dados->>'cliques')::float) c, sum((dados->>'impressoes')::float) i, sum((dados->>'posicao')::float*(dados->>'impressoes')::float)/nullif(sum((dados->>'impressoes')::float),0) p from metricas_externas where fonte=${fonte} and dimensao=${d} and dia > current_date-28 group by chave order by c desc, i desc limit 30`;
  const pg = fonte === "ga4" ? [] : await tab("pagina"), cs = fonte === "gsc" ? await tab("consulta") : [], ga = fonte === "ga4" ? await sql`select chave, sum((dados->>'usuarios')::float) u, sum((dados->>'visualizacoes')::float) v from metricas_externas where fonte='ga4' and dia > current_date-28 group by chave order by v desc` : [];
  const lin = (l: any[]) => l.map((x) => ({ k: x.chave, c: [x.chave.replace(/^https?:\/\/[^/]+/, "") || "/", n(x.c), n(x.i), x.i ? `${((x.c / x.i) * 100).toFixed(1)}%` : "–", x.p ? x.p.toFixed(1) : "–"] })), cols: any = ["", ["Cliques", "n"], ["Impressões", "n"], ["CTR", "n"], ["Posição", "n"]], soma = (k: string) => pg.reduce((a, x) => a + (x[k] ?? 0), 0);
  return <><Titulo t="Google e Discover" d="Dados oficiais das APIs do Google. Chegam com até três dias de atraso, diferente da medição própria em Audiência.">{okG && <Botao acao={sincronizarGoogle} c="s">Sincronizar</Botao>}</Titulo><Abas a={v} l={[["gsc", "Pesquisa"], ["discover", "Discover"], ["googlenews", "Google Notícias"], ["ga4", "Analytics 4"]]} />
    {!okG && <Caixa t="Integração desconectada"><p>Nenhum número é mostrado até a conexão funcionar. São necessárias a conta de serviço do Google com acesso de leitura e {v === "ga4" ? "o número da propriedade do GA4" : "a propriedade do Search Console"}.{pode(u, "config") && <> <Link href="/admin/configuracoes/?v=google"><u>Configurar</u></Link></>}</p></Caixa>}
    {okG && !t!.n && <p className="av al">Conectado, mas o Google ainda não devolveu dados. {fonte === "discover" && "O Discover só aparece depois de um número mínimo de impressões."}</p>}
    {t!.n > 0 && <><p className="m" style={{ marginBottom: 10 }}>Dados até {dataCurta(new Date(+t!.d + 12 * 3600_000))}, recebidos em {dataHora(t!.u)}. Período: 28 dias.</p>{fonte === "ga4" ? <Caixa t="Canais"><Tabela cols={["Canal", ["Usuários por dia somados", "n"], ["Visualizações", "n"]]} linhas={ga.map((x) => ({ k: x.chave, c: [x.chave, n(x.u), n(x.v)] }))} /></Caixa> : <><div className="nums"><Num r="Cliques" v={n(soma("c"))} s="30 páginas principais" /><Num r="Impressões" v={n(soma("i"))} s="30 páginas principais" /></div>{cs.length > 0 && <Caixa t="Pesquisas que trouxeram leitores"><Tabela cols={cols} linhas={lin(cs)} /></Caixa>}<Caixa t="Páginas"><Tabela cols={cols} linhas={lin(pg)} /></Caixa></>}</>}
    {okG && fonte !== "ga4" && pode(u, "seo") && <Caixa t="Consultar indexação de uma página"><Form acao={inspecionarUrl}><Cp r="Endereço completo" n="url" type="url" required d="Só consulta. O Google não oferece a sites de notícias uma API para pedir indexação." /><div><button className="bt s">Consultar</button></div></Form></Caixa>}</>;
}
