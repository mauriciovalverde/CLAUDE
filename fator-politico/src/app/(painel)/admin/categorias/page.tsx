import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Caixa, Ck, Cp, MODOS, Oc, Sel, Titulo, Tx } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { salvarCategoria } from "../acoes/conteudo";
export const metadata = { title: "Categorias" };
export default async function P() {
  await exigir("taxonomia"); const l = await sql`select c.*, p.nome pai, (select count(*)::int from materias m where m.status='publicada' and (m.categoria_id=c.id or m.subcategoria_id=c.id)) n from categorias c left join categorias p on p.id=c.pai_id order by coalesce(p.ordem, c.ordem), c.pai_id nulls first, c.ordem`;
  const f = (c?: any) => <Form acao={salvarCategoria} limpar={!c}>{c && <Oc d={{ id: c.id }} />}<div className="r"><Cp r="Nome" n="nome" v={c?.nome} required /><Cp r="Endereço" n="slug" v={c?.slug} d={c ? "Mudar cria redirecionamento das matérias." : "Em branco, usa o nome."} /><Sel r="Dentro de" n="pai_id" v={c?.pai_id} vazio="Nenhuma" op={l.filter((x) => !x.pai_id && x.id !== c?.id).map((x) => [x.id, x.nome])} /><Cp r="Ordem" n="ordem" type="number" v={c?.ordem ?? 100} /></div><Tx r="Descrição para o leitor e para o Google" n="descricao" v={c?.descricao} rows={2} /><div className="r"><Sel r="Modo de publicação" n="modo" v={c?.modo} vazio="Seguir a regra geral" op={MODOS} /><Cp r="Patrocinador da categoria" n="patrocinador" v={c?.patrocinador} /></div><Ck r="Mostrar no menu" n="no_menu" v={c?.no_menu ?? true} /><Ck r="Ativa" n="ativo" v={c?.ativo ?? true} /><div><button className="bt">Salvar</button></div></Form>;
  return <><Titulo t="Categorias" />{l.map((c) => <Caixa key={c.id}><details><summary>{c.pai && `${c.pai} › `}{c.nome} <span className="m">/{c.slug}/, {c.n} matéria(s){!c.ativo && ", inativa"}{c.modo && `, modo ${MODOS.find(([k]) => k === c.modo)![1].toLowerCase()}`}</span></summary>{f(c)}</details></Caixa>)}<Caixa t="Nova categoria">{f()}</Caixa></>;
}
