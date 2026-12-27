import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { config } from "@/lib/config";
import { haQuanto } from "@/lib/texto";
import { Caixa, Ck, Sel, Titulo } from "@/componentes/painel";
import { Form, MontarCapa } from "@/componentes/painelc";
import { salvarCapa } from "../acoes/conteudo";
import { salvarCapaModo } from "../acoes/sistema";
export const metadata = { title: "Capa" };
export default async function P() {
  await exigir("capa"); const c = await config("capa"), l = await sql`select m.id, m.titulo, m.publicada_em, k.nome, c.secao, c.posicao from materias m join categorias k on k.id=m.categoria_id left join capa c on c.materia_id=m.id where m.status='publicada' order by m.publicada_em desc limit 120`;
  const cart = (m: any) => ({ id: m.id, titulo: m.titulo, info: `${m.nome}, ${haQuanto(m.publicada_em)}` }), sec = (s: string) => l.filter((m) => m.secao === s).sort((a, b) => a.posicao - b.posicao).map(cart);
  return <><Titulo t="Capa" d="Arraste os cartões ou use os botões. As demais seções da página inicial se atualizam sozinhas."><a className="bt s" href="/" target="_blank">Ver capa</a></Titulo>
    <Caixa t="Como a capa funciona"><Form acao={salvarCapaModo}><Sel r="Modo" n="modo" v={c.modo} op={[["hibrida", "Híbrido: usa o que você fixar e completa o resto"], ["automatica", "Automático: ignora o que está fixado"], ["manual", "Manual: só o que você fixar"]]} /><Ck r="Testar manchetes na capa: sorteia entre as marcadas em cada matéria e mede exibições e cliques" n="teste_manchetes" v={c.teste_manchetes} /><div><button className="bt s">Salvar modo</button></div></Form></Caixa>
    <MontarCapa acao={salvarCapa} inicial={{ manchete: sec("manchete"), secundarias: sec("secundarias") }} banco={l.map(cart)} /></>;
}
