import Link from "next/link";
import { notFound } from "next/navigation";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dataHora } from "@/lib/texto";
import { Caixa, Oc, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { salvarImagem } from "../../acoes/conteudo";
import { Campos } from "../campos";
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  await exigir("midia"); const id = Number((await params).id) || 0, [i] = await sql`select * from imagens where id=${id}`; if (!i) notFound(); const cs = await sql`select id, nome from categorias where pai_id is null order by ordem`, uso = await sql`select id, titulo from materias where imagem_id=${id}`;
  return <><Titulo t={i.titulo} d={`${i.largura} × ${i.altura}, enviada em ${dataHora(i.criado_em)}`} /><div className="d2"><Caixa t="Dados"><Form acao={salvarImagem}><Oc d={{ id }} /><Campos i={i} cs={cs} /><div><button className="bt">Salvar</button></div></Form></Caixa><div><Caixa t="Recortes"><div style={{ display: "grid", gap: 8 }}>{["16x9", "4x3", "1x1"].map((p) => i.variantes[`${p}-480-webp`] && <figure key={p} style={{ margin: 0 }}><img src={`/midia/${i.variantes[`${p}-480-webp`]}`} alt={i.alt} style={{ width: "100%" }} /><figcaption className="m">{p.replace("x", ":")}</figcaption></figure>)}</div></Caixa><Caixa t="Usada em"><ul>{uso.map((m) => <li key={m.id}><Link href={`/admin/materias/${m.id}/`}><u>{m.titulo}</u></Link></li>)}</ul>{!uso.length && <p className="m">Nenhuma matéria.</p>}</Caixa></div></div></>;
}
