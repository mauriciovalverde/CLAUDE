import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { dataHora } from "@/lib/texto";
import { Botao, Caixa, Et, Num, Tabela, Titulo } from "@/componentes/painel";
import { auditarAgora } from "../acoes/operacao";
export const metadata = { title: "SEO" };
export default async function P() {
  await exigir("seo"); const l = await sql`select v.*, m.titulo from verificacoes_seo v left join materias m on m.id=v.materia_id order by case gravidade when 'alta' then 0 when 'media' then 1 else 2 end, tipo limit 300`, [s] = await sql`select count(*)::int n, coalesce(avg(seo_pontos),0)::float a, count(*) filter (where seo_pontos<70)::int f from materias where status='publicada'`, fr = await sql`select id, titulo, seo_pontos from materias where status='publicada' and seo_pontos<75 order by publicada_em desc limit 20`, rd = await sql`select * from redirecionamentos order by criado_em desc limit 40`, [q] = await sql`select max(terminado_em) u from fila where tipo='auditar_seo' and status='concluido'`;
  return <><Titulo t="SEO" d="A varredura roda toda madrugada e procura duplicidade, links quebrados, páginas órfãs, canibalização e dados inválidos."><Botao acao={auditarAgora} c="s">Varrer agora</Botao></Titulo>
    <div className="nums"><Num r="Matérias publicadas" v={s!.n} /><Num r="Pontuação média" v={Math.round(s!.a)} s="critério interno, não é nota do Google" /><Num r="Abaixo de 70" v={s!.f} /><Num r="Problemas encontrados" v={l.length} s={q?.u ? `varredura de ${dataHora(q.u)}` : "nenhuma varredura recente"} /></div>
    <Caixa t="Problemas"><Tabela cols={["Problema", "Matéria", "Gravidade"]} vazio="Nenhum problema registrado." linhas={l.map((x) => ({ k: x.id, c: [<><strong>{x.tipo}</strong><p className="m">{x.detalhe}</p></>, x.materia_id && <Link key="m" href={`/admin/materias/${x.materia_id}/`}>{x.titulo}</Link>, <Et key="g" c={x.gravidade === "alta" ? "er" : x.gravidade === "media" ? "al" : ""}>{({ alta: "Alta", media: "Média", baixa: "Baixa" } as Record<string, string>)[x.gravidade]}</Et>] }))} /></Caixa>
    <div className="gd"><Caixa t="Matérias a melhorar"><Tabela cols={["Matéria", ["Pontos", "n"]]} vazio="Todas acima de 75." linhas={fr.map((m) => ({ k: m.id, c: [<Link key="a" href={`/admin/materias/${m.id}/`}>{m.titulo}</Link>, m.seo_pontos] }))} /></Caixa><Caixa t="Redirecionamentos 301"><Tabela cols={["De", "Para"]} vazio="Nenhum endereço mudou." linhas={rd.map((r) => ({ k: r.de, c: [r.de, r.para] }))} /></Caixa>
      <Caixa t="Arquivos para o Google"><ul>{["sitemap-index.xml", "sitemap.xml", "news-sitemap.xml", "sitemap-imagens.xml", "sitemap-videos.xml", "robots.txt", "rss.xml"].map((f) => <li key={f}><a href={`/${f}`} target="_blank"><u>/{f}</u></a></li>)}</ul></Caixa></div></>;
}
