import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ENTIDADE_PUBLICA } from "@/lib/materias";
import { Caixa, Et, Tabela, Titulo } from "@/componentes/painel";
import { FormE, TIPOS_E } from "./form";
export const metadata = { title: "Acervo" };
export default async function P({ searchParams }: { searchParams: Promise<{ q?: string; t?: string }> }) {
  await exigir("acervo"); const s = await searchParams, q = (s.q ?? "").slice(0, 60), t = TIPOS_E.some(([k]) => k === s.t) ? s.t! : "", ims = await sql`select id, titulo from imagens where autorizada order by id desc limit 80`;
  const l = await sql`select e.*, ${ENTIDADE_PUBLICA()} publica, (select count(*)::int from materia_entidades me join materias m on m.id=me.materia_id and m.status='publicada' where me.entidade_id=e.id) n from entidades e where sem_acento(lower(e.nome)) like '%'||sem_acento(lower(${q}))||'%' ${t ? sql`and e.tipo=${t}` : sql``} order by n desc, e.nome limit 200`;
  return <><Titulo t="Acervo" d="Uma página só aparece no site com descrição verificada ou pelo menos três matérias publicadas." /><form className="busca"><input type="search" name="q" defaultValue={q} aria-label="Buscar" placeholder="Buscar no acervo" /><select name="t" defaultValue={t} aria-label="Tipo"><option value="">Todos</option>{TIPOS_E.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><button className="bt s">Filtrar</button></form>
    <Caixa><Tabela cols={["Nome", "Tipo", ["Matérias", "n"], "Página"]} linhas={l.map((e) => ({ k: e.id, c: [<Link key="n" href={`/admin/acervo/${e.id}/`}><strong>{e.nome}</strong></Link>, TIPOS_E.find(([k]) => k === e.tipo)![1], e.n, e.publica ? <a key="p" href={`/${e.tipo}/${e.slug}/`} target="_blank"><Et c="ok">No ar</Et></a> : <Et key="p">Oculta</Et>] }))} /></Caixa><Caixa t="Novo registro"><details><summary>Abrir formulário</summary><FormE ims={ims} /></details></Caixa></>;
}
