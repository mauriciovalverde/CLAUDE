import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Botao, Caixa, Oc, Tabela, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { excluirTag, salvarTag } from "../acoes/conteudo";
export const metadata = { title: "Tags" };
export default async function P({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await exigir("taxonomia"); const q = ((await searchParams).q ?? "").slice(0, 60), l = await sql`select t.*, count(m.id)::int n from tags t left join materia_tags mt on mt.tag_id=t.id left join materias m on m.id=mt.materia_id and m.status='publicada' where sem_acento(lower(t.nome)) like '%'||sem_acento(lower(${q}))||'%' group by t.id order by n desc, nome limit 200`;
  return <><Titulo t="Tags" d="Tags com menos de três matérias publicadas ficam fora do Google até crescerem." /><form className="busca"><input type="search" name="q" defaultValue={q} aria-label="Buscar tag" placeholder="Buscar tag" /><button className="bt s">Buscar</button></form><Caixa><Tabela cols={["Tag", ["Matérias", "n"], ""]} vazio="As tags nascem quando são usadas em uma matéria." linhas={l.map((t) => ({ k: t.id, c: [<Form key="f" acao={salvarTag} className="lin"><Oc d={{ id: t.id }} /><input name="nome" defaultValue={t.nome} aria-label="Nome" style={{ width: 200 }} /><input name="juntar" placeholder="Unir com a tag…" aria-label="Unir com" style={{ width: 170 }} /><button className="bt s p">Salvar</button></Form>, t.n, <Botao key="x" acao={excluirTag} d={{ id: t.id }} confirma={`Excluir a tag ${t.nome}?`}>Excluir</Botao>] }))} /></Caixa></>;
}
