import Link from "next/link";
import { notFound } from "next/navigation";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { TAREFAS, type TarefaIA } from "@/lib/config";
import { ETAPAS } from "@/lib/producao";
import { dataHora } from "@/lib/texto";
import { Botao, Caixa, Et, MODOS, Oc, Titulo, usd } from "@/componentes/painel";
import { AutoAtualizar, Copiar, Form } from "@/componentes/painelc";
import { cancelarExecucao, reprocessarEtapa, responderIa } from "../../acoes/operacao";
import { EST } from "../est";
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  await exigir("radar"); const id = Number((await params).id) || 0, [e] = await sql`select e.*, p.titulo, m.status ms from execucoes e join pautas p on p.id=e.pauta_id left join materias m on m.id=e.materia_id where e.id=${id}`; if (!e) notFound();
  const et = await sql`select * from etapas where execucao_id=${id} order by ordem`, ped = await sql`select * from ia_pedidos where execucao_id=${id} and status='aberto' order by id desc limit 1`, nomes = Object.fromEntries(ETAPAS), total = et.reduce((a, x) => a + Number(x.custo_usd), 0);
  return <><Titulo t={e.titulo} d={<>Modo {MODOS.find(([k]) => k === e.modo)![1].toLowerCase()}, iniciada por {e.iniciado_por} em {dataHora(e.criado_em)}. Custo: {usd(total)}. {["rodando"].includes(e.status) && <AutoAtualizar s={4} />}</>}><Et c={EST[e.status]?.[1]}>{EST[e.status]?.[0]}</Et><Link className="bt s" href={`/admin/pautas/${e.pauta_id}/`}>Pauta</Link>{e.materia_id && <Link className="bt" href={`/admin/materias/${e.materia_id}/`}>Abrir matéria</Link>}{["rodando", "aguardando", "falhou"].includes(e.status) && <Botao acao={cancelarExecucao} d={{ id }} c="s" confirma="Cancelar esta produção?">Cancelar</Botao>}</Titulo>
    {e.status === "aguardando" && ped.map((p) => <Caixa key={p.id} t={`Sua vez: ${TAREFAS[p.tarefa as TarefaIA]}`}><p style={{ marginBottom: 10, maxWidth: "75ch" }}>O sistema está no modo assistido, sem gasto com IA. Copie o pedido, cole no assistente que você já usa e traga a resposta inteira para o campo abaixo. Os fatos, números e aspas são conferidos pelo programa em seguida.</p><div className="lin" style={{ marginBottom: 10 }}><Copiar texto={p.prompt}>Copiar pedido</Copiar></div><details><summary>Ver o pedido</summary><div className="pre">{p.prompt}</div></details><Form acao={responderIa}><Oc d={{ id: p.id }} /><label>Resposta em JSON<textarea name="resposta" rows={8} required spellCheck={false} /></label><div><button className="bt">Enviar resposta</button></div></Form></Caixa>)}
    <Caixa t="Etapas">{et.map((x) => <article key={x.id} className="it"><span className="nt">{x.ordem + 1}</span><div><h3>{nomes[x.nome]}</h3><p className="m"><Et c={EST[x.status]?.[1]}>{EST[x.status]?.[0]}</Et> {x.inicio && <>{dataHora(x.inicio)}{x.fim && `, ${Math.max(0, (+x.fim - +x.inicio) / 1000).toFixed(1)} s`}</>}{Number(x.custo_usd) > 0 && `, ${usd(Number(x.custo_usd))}`}{x.tentativas > 1 && `, ${x.tentativas} tentativas`}</p>{x.erro && <p className="av er" style={{ marginTop: 8 }}>{x.erro}</p>}{x.saida && <details><summary>Ver resultado</summary><div className="pre">{JSON.stringify(x.saida, null, 2).slice(0, 20000)}</div></details>}</div>{["concluida", "falhou", "aguardando"].includes(x.status) && e.ms !== "publicada" && <Botao acao={reprocessarEtapa} d={{ id, etapa: x.nome }} confirma="Refazer esta etapa e as seguintes?">Refazer daqui</Botao>}</article>)}</Caixa></>;
}
