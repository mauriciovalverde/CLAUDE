import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { emailPronto } from "@/lib/newsletter";
import { dataHora } from "@/lib/texto";
import { Botao, Caixa, Cp, Et, Num, Oc, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { criarEdicao, dispararEdicao, salvarAssunto, testarEdicao } from "../acoes/operacao";
export const metadata = { title: "Newsletter" };
export default async function P() {
  await exigir("distribuicao"); const ok = await emailPronto(), [a] = await sql`select count(*) filter (where status='ativo')::int a, count(*) filter (where status='pendente')::int p, count(*) filter (where status='cancelado')::int c from assinantes`, l = await sql`select * from newsletters order by id desc limit 20`;
  return <><Titulo t="Newsletter" />{!ok && <p className="av al">O envio de e-mails ainda não está configurado. Sem ele, o formulário de inscrição fica fechado no site.</p>}<div className="nums"><Num r="Assinantes confirmados" v={a!.a} /><Num r="Aguardando confirmação" v={a!.p} /><Num r="Cancelados" v={a!.c} /></div>
    <Caixa t="Montar edição"><p className="m">Reúne até oito matérias publicadas nas últimas 24 horas, das mais lidas para as menos.</p><Form acao={criarEdicao}><Cp r="Patrocinador (opcional)" n="patrocinador" /><div><button className="bt">Montar</button></div></Form></Caixa>
    {l.map((n) => <Caixa key={n.id} t={<>{n.assunto} <Et c={n.status === "enviada" ? "ok" : n.status === "falhou" ? "er" : ""}>{n.status}</Et></>}><p className="m">Criada em {dataHora(n.criado_em)}{n.enviado_em && `. Enviada a ${n.enviados}, ${n.falhas} falha(s)`}</p>{n.erro && <p className="av er">{n.erro}</p>}{["rascunho", "falhou"].includes(n.status) && <><Form acao={salvarAssunto}><Oc d={{ id: n.id }} /><Cp r="Assunto" n="assunto" v={n.assunto} /><div><button className="bt s p">Salvar assunto</button></div></Form><div className="lin" style={{ marginTop: 10 }}>{ok && <><Botao acao={testarEdicao} d={{ id: n.id }}>Enviar teste para mim</Botao><Botao acao={dispararEdicao} d={{ id: n.id }} c="p" confirma={`Enviar para ${a!.a} assinante(s)?`}>Enviar a todos</Botao></>}</div></>}<details style={{ marginTop: 8 }}><summary>Ver edição</summary><iframe sandbox="" srcDoc={n.html} title="Edição" style={{ width: "100%", height: 520, border: "1px solid var(--l)" }} /></details></Caixa>)}</>;
}
