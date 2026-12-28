import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Caixa, Ck, Cp, Oc, Titulo, Tx } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { salvarAutor } from "../acoes/conteudo";
export const metadata = { title: "Autores e colunistas" };
export default async function P() {
  await exigir("taxonomia"); const l = await sql`select a.*, (select count(*)::int from materias where autor_id=a.id and status='publicada') n from autores a order by tipo desc, nome`;
  const f = (a?: any) => <Form acao={salvarAutor} limpar={!a}>{a && <Oc d={{ id: a.id }} />}<div className="r"><Cp r="Nome" n="nome" v={a?.nome} required /><Cp r="Endereço" n="slug" v={a?.slug} /><Cp r="Cargo" n="cargo" v={a?.cargo} /></div><Tx r="Apresentação" n="bio" v={a?.bio} d="Formação e experiência verificáveis. O leitor e o Google usam esta página para saber quem escreve." /><Tx r="Perfis públicos (um link por linha)" n="redes" v={Object.values(a?.redes ?? {}).join("\n")} rows={2} /><Ck r="Colunista (aparece em Colunistas)" n="colunista" v={a?.colunista} /><Ck r="Ativo" n="ativo" v={a?.ativo ?? true} />{!a && <Ck r="É uma pessoa real que autorizou o uso do nome" n="real" />}<div><button className="bt">Salvar</button></div></Form>;
  return <><Titulo t="Autores e colunistas" />{l.map((a) => <Caixa key={a.id}><details><summary>{a.nome} <span className="m">{a.colunista && "colunista, "}{a.n} matéria(s){!a.ativo && ", inativo"}</span></summary>{f(a)}</details></Caixa>)}<Caixa t="Novo autor">{f()}</Caixa></>;
}
