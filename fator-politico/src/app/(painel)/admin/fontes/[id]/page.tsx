import { notFound } from "next/navigation";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dataHora } from "@/lib/texto";
import { Botao, Caixa, Et, Tabela, Titulo } from "@/componentes/painel";
import { coletarAgora, excluirFonte, provarFonte } from "../../acoes/operacao";
import { FormF } from "../form";
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  const u = await exigir("radar"), id = Number((await params).id) || 0, [f] = await sql`select * from fontes where id=${id}`; if (!f) notFound(); const h = await sql`select * from fonte_verificacoes where fonte_id=${id} order by id desc limit 40`;
  return <><Titulo t={f.nome} d={f.ativo ? `Próxima verificação: ${dataHora(f.proxima_verificacao)}` : "Desligada"}>{f.metodo !== "manual" && <><Botao acao={provarFonte} d={{ id }} c="s">Testar</Botao><Botao acao={coletarAgora} d={{ id }} c="s">Coletar agora</Botao></>}{["proprietario", "administrador"].includes(u.papel) && <Botao acao={excluirFonte} d={{ id }} c="s" confirma={`Excluir ${f.nome} e as ${f.total_itens} notícias coletadas dela?`}>Excluir</Botao>}</Titulo>
    <div className="gd"><Caixa t="Configuração"><FormF f={f} /></Caixa><Caixa t="Histórico"><Tabela cols={["Quando", "Resultado", ["Lidas", "n"], ["Novas", "n"], ["Tempo", "n"]]} vazio="Nenhuma verificação ainda." linhas={h.map((x) => ({ k: x.id, c: [dataHora(x.quando), x.ok ? <Et c="ok">HTTP {x.http}</Et> : <><Et c="er">{x.http ? `HTTP ${x.http}` : "Erro"}</Et><p className="m">{x.erro}</p></>, x.lidos, x.novos, `${x.ms} ms`] }))} /></Caixa></div></>;
}
