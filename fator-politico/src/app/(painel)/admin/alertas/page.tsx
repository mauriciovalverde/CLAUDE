import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dataHora } from "@/lib/texto";
import { Botao, Caixa, Et, Tabela, Titulo } from "@/componentes/painel";
import { lerAlertas } from "../acoes/operacao";
export const metadata = { title: "Notificações" };
export default async function P() {
  await exigir(); const l = await sql`select * from alertas order by lido, quando desc limit 100`;
  return <><Titulo t="Notificações"><Botao acao={lerAlertas} c="s">Marcar todas como lidas</Botao></Titulo><Caixa><Tabela cols={["Aviso", "Quando", ""]} vazio="Nenhum aviso." linhas={l.map((a) => ({ k: a.id, c: [<>{!a.lido && <Et c="al">Novo</Et>} {a.link ? <Link href={a.link}><strong>{a.titulo}</strong></Link> : <strong>{a.titulo}</strong>}{a.detalhe && <p className="m">{a.detalhe}</p>}</>, dataHora(a.quando), !a.lido && <Botao key="b" acao={lerAlertas} d={{ id: a.id }}>Lida</Botao>] }))} /></Caixa></>;
}
