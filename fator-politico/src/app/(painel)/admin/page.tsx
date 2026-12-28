import Link from "next/link";
import { exigir, pode } from "@/lib/auth";
import { sql } from "@/lib/db";
import { config } from "@/lib/config";
import { resumo } from "@/lib/audiencia";
import { gastos } from "@/lib/ia/chamar";
import { haQuanto } from "@/lib/texto";
import { Botao, Caixa, Et, MODOS, Num, Tabela, Titulo, usd } from "@/componentes/painel";
import { AutoAtualizar } from "@/componentes/painelc";
import { emergencia } from "./acoes/sistema";
export const metadata = { title: "Visão geral" };
export default async function P({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const u = await exigir(), { erro } = await searchParams, pub = await config("publicacao"), op = await config("operacao");
  const [n] = await sql`select (select count(*)::int from materias where status='aprovacao') aprov, (select count(*)::int from materias where status='agendada') agend, (select count(*)::int from materias where status='publicada' and publicada_em > now()-interval '24 hours') hoje, (select count(*)::int from itens where coletado_em > now()-interval '24 hours') itens, (select count(*)::int from pautas where status='nova' and ultimo_em > now()-interval '24 hours' and pontuacao>=65) pautas, (select count(*)::int from fontes where ativo and ultimo_ok=false) falhas, (select count(*)::int from fontes where ativo) fontes, (select count(*)::int from materias where alerta_fonte<>'' and status<>'excluida') rever`;
  const top = await sql`select id, titulo, pontuacao, total_fontes, ultimo_em, urgente from pautas where status='nova' and ultimo_em > now()-interval '24 hours' order by pontuacao desc, ultimo_em desc limit 6`, fila = await sql`select m.id, m.titulo, m.editada_em, m.motivos_revisao, m.seo_pontos from materias m where status='aprovacao' order by urgente desc, editada_em limit 6`;
  const a = await resumo(), g = await gastos(), ia = await config("ia"), vivo = !!op.worker_visto_em && Date.now() - +new Date(op.worker_visto_em) < 120_000;
  return <><Titulo t="Visão geral" d={<AutoAtualizar s={30} />}>{pode(u, "publicar") && <Botao acao={emergencia} d={{ parada: pub.parada ? "0" : "1" }} c={pub.parada ? "" : "er"} confirma={pub.parada ? "Religar as publicações automáticas e agendadas?" : "Interromper agora todas as publicações automáticas e agendadas?"}>{pub.parada ? "Desligar parada de emergência" : "Parada de emergência"}</Botao>}</Titulo>
    {erro && <p className="av er" role="alert">{erro}</p>}{!vivo && <p className="av er" role="alert"><strong>O processo de automação não está respondendo.</strong> Sem ele não há coleta, produção nem agendamento. Inicie o serviço “worker”.</p>}
    <div className="nums"><Num r="Aguardando aprovação" v={n!.aprov} href="/admin/materias/?v=aprovacao" /><Num r="Publicadas em 24 h" v={n!.hoje} s={`${n!.agend} agendadas`} href="/admin/materias/?v=publicada" /><Num r="Notícias coletadas em 24 h" v={n!.itens} s={`${n!.fontes} fontes ativas${n!.falhas ? `, ${n!.falhas} com falha` : ""}`} href="/admin/radar/" /><Num r="Pautas fortes sem cobertura" v={n!.pautas} href="/admin/pautas/" /><Num r="No site agora" v={a.agora} s="últimos 5 minutos" href="/admin/audiencia/" /><Num r="IA hoje" v={usd(g.dia)} s={ia.limite_dia_usd ? `limite ${usd(ia.limite_dia_usd)}` : "chamadas pagas desligadas"} href="/admin/ia/" /></div>
    {n!.rever > 0 && <p className="av al">{n!.rever} matéria(s) usam fonte que mudou ou se retratou. <Link href="/admin/materias/?v=rever"><u>Rever agora</u></Link></p>}
    <div className="gd"><Caixa t="Esperando você"><Tabela cols={["Matéria", ["SEO", "n"]]} vazio="Nenhuma matéria esperando aprovação." linhas={fila.map((m) => ({ k: m.id, c: [<><Link href={`/admin/materias/${m.id}/`}><strong>{m.titulo}</strong></Link>{m.motivos_revisao.length > 0 && <p className="m">{m.motivos_revisao.slice(0, 2).join("; ")}</p>}</>, m.seo_pontos] }))} /></Caixa>
      <Caixa t="Pautas mais fortes"><Tabela cols={["Pauta", ["Pontos", "n"]]} vazio="Nenhuma pauta nas últimas 24 horas." linhas={top.map((p) => ({ k: p.id, c: [<><Link href={`/admin/pautas/${p.id}/`}><strong>{p.titulo}</strong></Link><p className="m">{p.urgente && <Et c="er">Urgente</Et>} {p.total_fontes} fonte(s), {haQuanto(p.ultimo_em)}</p></>, p.pontuacao] }))} /></Caixa></div>
    <p className="m">Modo geral: {MODOS.find(([k]) => k === pub.modo)![1].toLowerCase()}. Até {pub.max_hora} publicações automáticas por hora e {pub.max_dia} por dia.</p></>;
}
