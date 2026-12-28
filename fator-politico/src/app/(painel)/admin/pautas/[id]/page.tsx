import Link from "next/link";
import { notFound } from "next/navigation";
import { exigir, pode } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dataHora } from "@/lib/texto";
import { modoDaPauta } from "@/lib/materias";
import { SENSIBILIDADES, type Motivo, type Sensibilidade } from "@/lib/pautas";
import { Barra, Botao, Caixa, Et, MODOS, Tabela, Titulo } from "@/componentes/painel";
import { descartarPauta, escreverPauta, produzirPauta } from "../../acoes/operacao";
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  const u = await exigir("radar"), id = Number((await params).id) || 0, [p] = await sql`select p.*, c.nome cat from pautas p left join categorias c on c.id=p.categoria_id where p.id=${id}`; if (!p) notFound();
  const it = await sql`select i.*, f.nome, f.tipo, f.permissao from itens i join fontes f on f.id=i.fonte_id where pauta_id=${id} order by publicado_em`, ex = await sql`select id, status, criado_em from execucoes where pauta_id=${id} order by id desc`, ms = await sql`select id, titulo, status from materias where pauta_id=${id} and status<>'excluida'`, modo = await modoDaPauta(id);
  return <><Titulo t={p.titulo} d={`${p.cat ?? "Sem categoria"}. Começou em ${dataHora(p.inicio_em)}. Regra aplicada: modo ${MODOS.find(([k]) => k === modo)![1].toLowerCase()}.`}>{p.status !== "descartada" && <Botao acao={produzirPauta} d={{ id }} c="">Produzir com IA</Botao>}{pode(u, "redacao") && <Botao acao={escreverPauta} d={{ id }} c="s">Escrever eu mesmo</Botao>}{p.status === "nova" && <Botao acao={descartarPauta} d={{ id }} c="s">Descartar</Botao>}</Titulo>
    {p.sensibilidades.length > 0 && <p className="av al">Exige revisão humana: {p.sensibilidades.map((s: Sensibilidade) => SENSIBILIDADES[s] ?? s).join("; ")}.</p>}
    <div className="gd"><Caixa t={`Pontuação: ${p.pontuacao} de 100`}><Tabela cols={["Critério", ["Pontos", "n"]]} linhas={(p.motivos as Motivo[]).map((m) => ({ k: m.criterio, c: [<><strong>{m.criterio}</strong><p className="m">{m.porque}</p><Barra p={m.max ? (m.pontos / m.max) * 100 : 0} /></>, `${m.pontos}/${m.max}`] }))} /></Caixa>
      <Caixa t="Notícias reunidas"><Tabela cols={["Notícia", "Publicada"]} linhas={it.map((i, k) => ({ k: i.id, c: [<><a href={i.url} target="_blank" rel="noopener noreferrer"><strong>{i.titulo}</strong></a><p className="m">{i.nome} {k === 0 && <Et>Primeira</Et>} {i.tipo !== "imprensa" && <Et c="ok">Oficial</Et>} {i.permissao === "titulo_link" && <Et>Só título e link</Et>}</p>{i.titulo_anterior && <p className="m">Título anterior: {i.titulo_anterior}</p>}</>, dataHora(i.publicado_em)] }))} /></Caixa></div>
    {(ex.length > 0 || ms.length > 0) && <Caixa t="O que já fizemos"><ul>{ex.map((e) => <li key={`e${e.id}`}><Link href={`/admin/redacao/${e.id}/`}><u>Produção de {dataHora(e.criado_em)}</u></Link>: {e.status}</li>)}{ms.map((m) => <li key={`m${m.id}`}><Link href={`/admin/materias/${m.id}/`}><u>{m.titulo}</u></Link>: {m.status}</li>)}</ul></Caixa>}</>;
}
