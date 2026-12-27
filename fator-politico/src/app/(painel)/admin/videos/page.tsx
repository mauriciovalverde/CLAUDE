import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Caixa, Ck, Cp, Oc, Sel, Titulo, Tx } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { salvarVideo } from "../acoes/conteudo";
export const metadata = { title: "Vídeos" };
export default async function P() {
  await exigir("midia"); const l = await sql`select * from videos order by publicado_em desc limit 60`, ms = await sql`select id, titulo from materias where status in ('publicada','aprovacao','rascunho','agendada') order by editada_em desc limit 100`, cs = await sql`select id, nome from categorias where pai_id is null order by ordem`;
  const f = (v?: any) => <Form acao={salvarVideo} limpar={!v}>{v && <Oc d={{ id: v.id }} />}<div className="r"><Cp r="Título" n="titulo" v={v?.titulo} required /><Cp r="Link do YouTube" n="youtube" v={v?.youtube_id} required /></div><Tx r="Descrição" n="descricao" v={v?.descricao} rows={2} /><div className="r"><Sel r="Matéria" n="materia_id" v={v?.materia_id} vazio="Nenhuma" op={ms.map((m) => [m.id, m.titulo])} d="O vídeo aparece dentro dela." /><Sel r="Categoria" n="categoria_id" v={v?.categoria_id} vazio="Nenhuma" op={cs.map((c) => [c.id, c.nome])} /><Cp r="Duração em segundos" n="duracao" type="number" v={v?.duracao_s} />{!v && <Cp r="Publicado em" n="publicado_em" type="datetime-local" />}</div><Ck r="Mostrar no site" n="ativo" v={v?.ativo ?? true} /><div><button className="bt">{v ? "Salvar" : "Incluir vídeo"}</button></div></Form>;
  return <><Titulo t="Vídeos" d="Use só vídeos do próprio canal ou com autorização para incorporar." /><Caixa t="Incluir vídeo">{f()}</Caixa>{l.map((v) => <Caixa key={v.id}><details><summary>{v.titulo}{!v.ativo && " (oculto)"}</summary>{f(v)}</details></Caixa>)}</>;
}
