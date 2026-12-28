import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { haQuanto } from "@/lib/texto";
import { Botao, Caixa, Et, Tabela, Titulo } from "@/componentes/painel";
import { provarFonte } from "../acoes/operacao";
import { FormF, TF } from "./form";
export const metadata = { title: "Fontes monitoradas" };
export default async function P() {
  await exigir("radar"); const l = await sql`select f.*, (select count(*)::int from itens where fonte_id=f.id and coletado_em > now()-interval '24 hours') hoje from fontes f order by ativo desc, prioridade, nome`;
  return <><Titulo t="Fontes monitoradas" d={`${l.filter((f) => f.ativo).length} ativas de ${l.length}. Veículos de imprensa começam desligados até alguém conferir os termos de uso.`} />
    <Caixa><Tabela cols={["Fonte", "Situação", "Última verificação", ["Hoje", "n"], ["Total", "n"], ""]} linhas={l.map((f) => ({ k: f.id, c: [<><Link href={`/admin/fontes/${f.id}/`}><strong>{f.nome}</strong></Link><p className="m">{TF.find(([k]) => k === f.tipo)![1]}, {f.categoria}{f.metodo !== "manual" && `, a cada ${f.intervalo_min} min`}</p></>, <>{f.metodo === "manual" ? <Et>Manual</Et> : !f.ativo ? <Et>Desligada</Et> : f.ultimo_ok === false ? <Et c="er">Com falha</Et> : f.ultimo_ok ? <Et c="ok">Funcionando</Et> : <Et>Aguardando</Et>}{f.ultimo_erro && f.ativo && <p className="m">{f.ultimo_erro}</p>}</>, f.ultima_verificacao ? haQuanto(f.ultima_verificacao) : "nunca", f.hoje, f.total_itens, f.metodo !== "manual" && <Botao key="t" acao={provarFonte} d={{ id: f.id }}>Testar</Botao>] }))} /></Caixa>
    <Caixa t="Nova fonte"><FormF /></Caixa></>;
}
