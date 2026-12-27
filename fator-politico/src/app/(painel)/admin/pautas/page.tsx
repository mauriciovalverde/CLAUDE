import Link from "next/link";
import { exigir, pode } from "@/lib/auth";
import { sql } from "@/lib/db";
import { haQuanto } from "@/lib/texto";
import { SENSIBILIDADES, type Sensibilidade } from "@/lib/pautas";
import { Abas, Botao, Caixa, Cp, Et, Sel, Titulo, Tx } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { cadastrarItem, descartarPauta, produzirPauta } from "../acoes/operacao";
export const metadata = { title: "Pautas" };
export default async function P({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const u = await exigir("radar"), v = (await searchParams).v ?? "nova", ab: [string, string][] = [["nova", "Novas"], ["urgentes", "Urgentes"], ["em_producao", "Em produção"], ["produzida", "Cobertas"], ["descartada", "Descartadas"]];
  const l = await sql`select p.*, c.nome cat from pautas p left join categorias c on c.id=p.categoria_id where ${v === "urgentes" ? sql`p.urgente and p.status in ('nova','em_producao')` : sql`p.status=${v}`} and p.ultimo_em > now()-interval '7 days' order by ${v === "nova" ? sql`(p.ultimo_em > now()-interval '24 hours') desc, p.pontuacao desc` : sql`p.ultimo_em desc`} limit 60`, fs = await sql`select id, nome from fontes order by (metodo='manual') desc, nome`;
  return <><Titulo t="Pautas" d="Cada pauta reúne as notícias do mesmo acontecimento. A pontuação vai de 0 a 100 e os motivos estão em cada pauta." /><Abas a={v} l={ab} />
    <Caixa>{!l.length && <p className="m">Nenhuma pauta aqui.</p>}{l.map((p) => <article key={p.id} className="it"><span className={`nt${p.pontuacao >= 70 ? " hi" : ""}`}>{p.pontuacao}</span><div><h3><Link href={`/admin/pautas/${p.id}/`}>{p.titulo}</Link></h3><p className="m">{p.cat ?? "Sem categoria"}, {p.total_itens} notícia(s) de {p.total_fontes} fonte(s), {haQuanto(p.ultimo_em)}</p><p className="lin" style={{ marginTop: 4 }}>{p.urgente && <Et c="er">Urgente</Et>}{p.tem_oficial && <Et c="ok">Fonte oficial</Et>}{p.sensibilidades.map((s: Sensibilidade) => <Et key={s} c="al">{SENSIBILIDADES[s] ?? s}</Et>)}</p></div><div className="lin">{p.status === "nova" && <><Botao acao={produzirPauta} d={{ id: p.id }} c="p">Produzir</Botao><Botao acao={descartarPauta} d={{ id: p.id }}>Descartar</Botao></>}{p.status === "descartada" && <Botao acao={descartarPauta} d={{ id: p.id, voltar: 1 }}>Recuperar</Botao>}</div></article>)}</Caixa>
    {pode(u, "radar") && <Caixa t="Cadastrar documento ou notícia à mão"><p className="m" style={{ marginBottom: 10 }}>Para fontes sem feed, como decisões do STF, notas do MPF ou publicações do Diário Oficial.</p><Form acao={cadastrarItem} limpar><div className="r"><Sel r="Fonte" n="fonte_id" op={fs.map((f) => [f.id, f.nome])} /><Cp r="Publicado em (horário de Brasília)" n="quando" type="datetime-local" /></div><Cp r="Título" n="titulo" required maxLength={300} /><Cp r="Link do documento" n="url" type="url" required /><Tx r="Resumo" n="resumo" rows={2} /><Tx r="Texto do documento" n="texto" rows={6} d="Cole o texto só de fonte que permita: ele serve à apuração e não é publicado." /><div><button className="bt">Cadastrar</button></div></Form></Caixa>}</>;
}
