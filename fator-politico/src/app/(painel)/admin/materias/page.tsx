import Link from "next/link";
import { exigir, pode } from "@/lib/auth";
import { sql } from "@/lib/db";
import { TIPOS } from "@/lib/materias";
import { dataHora } from "@/lib/texto";
import { Abas, Botao, Caixa, Cp, Et, Sel, Tabela, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { criarMateria, restaurarMateria } from "../acoes/conteudo";
export const metadata = { title: "Matérias" };
const AB: [string, string][] = [["aprovacao", "Aguardando aprovação"], ["rascunho", "Rascunhos"], ["agendada", "Agendadas"], ["publicada", "Publicadas"], ["urgentes", "Urgentes"], ["rever", "Fonte mudou"], ["rejeitada", "Rejeitadas"], ["excluida", "Lixeira"]];
export default async function P({ searchParams }: { searchParams: Promise<{ v?: string; q?: string; p?: string }> }) {
  const u = await exigir("redacao"), s = await searchParams, v = AB.some(([k]) => k === s.v) ? s.v! : pode(u, "publicar") ? "aprovacao" : "rascunho", q = (s.q ?? "").slice(0, 100), p = Math.max(1, Number(s.p) || 1);
  const cont = Object.fromEntries((await sql`select status, count(*)::int n from materias group by status`).map((x) => [x.status, x.n]));
  const l = await sql`select m.*, c.nome cat, c.slug cs, a.nome autor from materias m join categorias c on c.id=m.categoria_id join autores a on a.id=m.autor_id where ${v === "urgentes" ? sql`m.urgente and m.status in ('rascunho','aprovacao','agendada','publicada')` : v === "rever" ? sql`m.alerta_fonte<>'' and m.status<>'excluida'` : sql`m.status=${v}`} ${u.papel === "colunista" ? sql`and m.autor_id=${u.autor_id ?? 0}` : sql``} ${q ? sql`and m.busca @@ websearch_to_tsquery('portuguese', sem_acento(${q}))` : sql``} order by coalesce(m.agendada_para, m.publicada_em, m.editada_em) desc limit 31 offset ${(p - 1) * 30}`;
  return <><Titulo t="Matérias" /><Abas a={v} l={AB.map(([k, t]) => [k, cont[k] ? `${t} (${cont[k]})` : t])} />
    <form className="busca"><input type="hidden" name="v" value={v} /><input type="search" name="q" defaultValue={q} placeholder="Buscar nesta lista" aria-label="Buscar" /><button className="bt s">Buscar</button></form>
    <Caixa><Tabela cols={["Matéria", "Editoria", "Data", ["SEO", "n"], ""]} linhas={l.slice(0, 30).map((m) => ({ k: m.id, c: [<><Link href={`/admin/materias/${m.id}/`}><strong>{m.titulo}</strong></Link><p className="m">{m.tipo !== "noticia" && <Et>{TIPOS[m.tipo]}</Et>} {m.urgente && <Et c="er">Urgente</Et>} {m.alerta_fonte && <Et c="er">Fonte mudou</Et>} {m.motivos_revisao.length > 0 && m.status === "aprovacao" && <Et c="al">{m.motivos_revisao.length} ponto(s) a conferir</Et>} {m.autor}{m.origem === "ia" && ", com IA"}</p>{m.motivo_rejeicao && <p className="m">Motivo: {m.motivo_rejeicao}</p>}</>, m.cat, dataHora(m.agendada_para ?? m.publicada_em ?? m.editada_em), m.seo_pontos, ["rejeitada", "excluida"].includes(m.status) ? <Botao key="r" acao={restaurarMateria} d={{ id: m.id }}>Restaurar</Botao> : m.status === "publicada" ? <a key="v" className="bt s p" href={`/${m.cs}/${m.slug}/`} target="_blank">Ver no site</a> : null] }))} /></Caixa>
    <div className="lin" style={{ marginBottom: 16 }}>{p > 1 && <Link className="bt s" href={`?v=${v}&q=${encodeURIComponent(q)}&p=${p - 1}`}>Mais recentes</Link>}{l.length > 30 && <Link className="bt s" href={`?v=${v}&q=${encodeURIComponent(q)}&p=${p + 1}`}>Mais antigas</Link>}</div>
    <Caixa t="Escrever matéria"><Form acao={criarMateria}><div className="r"><Cp r="Título" n="titulo" required maxLength={200} />{u.papel !== "colunista" && <Sel r="Tipo" n="tipo" v="noticia" op={Object.entries(TIPOS)} />}</div><div><button className="bt">Criar rascunho</button></div></Form></Caixa></>;
}
