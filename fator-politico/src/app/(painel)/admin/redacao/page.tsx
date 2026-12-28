import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { TAREFAS, type TarefaIA } from "@/lib/config";
import { ETAPAS } from "@/lib/producao";
import { haQuanto } from "@/lib/texto";
import { Caixa, Et, Tabela, Titulo, usd } from "@/componentes/painel";
import { AutoAtualizar } from "@/componentes/painelc";
import { EST } from "./est";
export const metadata = { title: "Redação IA" };
export default async function P() {
  await exigir("radar"); const nomes = Object.fromEntries(ETAPAS);
  const l = await sql`select e.*, p.titulo, m.titulo mt, (select sum(custo_usd)::float from etapas where execucao_id=e.id) custo, (select nome from etapas where execucao_id=e.id and status<>'concluida' order by ordem limit 1) etapa from execucoes e join pautas p on p.id=e.pauta_id left join materias m on m.id=e.materia_id order by e.id desc limit 60`;
  const ped = await sql`select i.id, i.tarefa, i.criado_em, e.id ex, p.titulo from ia_pedidos i join execucoes e on e.id=i.execucao_id join pautas p on p.id=e.pauta_id where i.status='aberto' and e.status='aguardando' order by i.id`;
  return <><Titulo t="Redação IA" d={<>Linha de produção das matérias. <AutoAtualizar s={10} /></>}><Link className="bt s" href="/admin/pautas/">Escolher pauta</Link></Titulo>
    {ped.length > 0 && <Caixa t="Esperando uma resposta sua (modo assistido)"><Tabela cols={["Pauta", "Tarefa", ""]} linhas={ped.map((p) => ({ k: p.id, c: [<strong key="t">{p.titulo}</strong>, TAREFAS[p.tarefa as TarefaIA], <Link key="l" className="bt p" href={`/admin/redacao/${p.ex}/`}>Responder</Link>] }))} /></Caixa>}
    <Caixa t="Produções"><Tabela cols={["Matéria", "Situação", "Início", ["Custo", "n"]]} vazio="Nenhuma produção ainda. Abra uma pauta e toque em “Produzir”." linhas={l.map((e) => ({ k: e.id, c: [<><Link href={`/admin/redacao/${e.id}/`}><strong>{e.mt ?? e.titulo}</strong></Link><p className="m">Por {e.iniciado_por}</p></>, <><Et c={EST[e.status]?.[1]}>{EST[e.status]?.[0]}</Et>{e.etapa && e.status !== "concluida" && <p className="m">{nomes[e.etapa]}</p>}</>, haQuanto(e.criado_em), usd(e.custo ?? 0)] }))} /></Caixa></>;
}
