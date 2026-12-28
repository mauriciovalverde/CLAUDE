import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { decifrar } from "@/lib/cripto";
import { dataHora } from "@/lib/texto";
import { Abas, Botao, Caixa, Et, Titulo } from "@/componentes/painel";
import { excluirMensagem, tratarMensagem } from "../acoes/operacao";
export const metadata = { title: "Mensagens" };
const T: Record<string, string> = { contato: "Contato", denuncia: "Denúncia", erro: "Erro em matéria", direito_resposta: "Direito de resposta", anuncie: "Anuncie" };
export default async function P({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  await exigir("mensagens"); const v = (await searchParams).v ?? "nova", l = await sql`select g.*, m.titulo from mensagens g left join materias m on m.id=g.materia_id where g.status=${v} order by g.id desc limit 60`;
  return <><Titulo t="Mensagens" d="Denúncias são guardadas cifradas. Apure antes de publicar." /><Abas a={v} l={[["nova", "Novas"], ["em_analise", "Em análise"], ["resolvida", "Resolvidas"]]} />{!l.length && <Caixa><p className="m">Nenhuma mensagem.</p></Caixa>}{l.map((g) => <Caixa key={g.id}><p><Et c={["denuncia", "direito_resposta"].includes(g.tipo) ? "al" : ""}>{T[g.tipo]}</Et> <span className="m">{dataHora(g.quando)}{g.nome && `, ${g.nome}`} {g.email && <a href={`mailto:${g.email}`}><u>{g.email}</u></a>}</span></p>{g.titulo && <p>Sobre: <Link href={`/admin/materias/${g.materia_id}/`}><u>{g.titulo}</u></Link></p>}<p style={{ whiteSpace: "pre-wrap", maxWidth: "80ch", margin: "10px 0", overflowWrap: "anywhere" }}>{(() => { try { return decifrar(g.texto_cifrado); } catch { return "Não foi possível decifrar: a chave do sistema mudou."; } })()}</p><div className="lin">{v !== "em_analise" && <Botao acao={tratarMensagem} d={{ id: g.id, status: "em_analise" }}>Em análise</Botao>}{v !== "resolvida" && <Botao acao={tratarMensagem} d={{ id: g.id, status: "resolvida" }}>Resolvida</Botao>}<Botao acao={excluirMensagem} d={{ id: g.id }} confirma="Excluir de vez?">Excluir</Botao></div></Caixa>)}</>;
}
