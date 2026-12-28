import Link from "next/link";
import { exigir } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Caixa, Ck, Cp, Et, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { enviarImagem, importarCommons } from "../acoes/conteudo";
import { Campos } from "./campos";
export const metadata = { title: "Imagens" };
export default async function P({ searchParams }: { searchParams: Promise<{ q?: string; p?: string }> }) {
  await exigir("midia"); const s = await searchParams, q = (s.q ?? "").slice(0, 100), p = Math.max(1, Number(s.p) || 1);
  const l = await sql`select * from imagens where true ${q ? sql`and (busca @@ websearch_to_tsquery('portuguese', sem_acento(${q})) or exists (select 1 from unnest(personalidades) x where sem_acento(lower(x)) like '%'||sem_acento(lower(${q}))||'%'))` : sql``} order by id desc limit 31 offset ${(p - 1) * 30}`, cs = await sql`select id, nome from categorias where pai_id is null order by ordem`;
  return <><Titulo t="Imagens" d="Só imagens com autorização registrada podem ser publicadas. Fotos de outros veículos não entram sem licença." />
    <form className="busca"><input type="search" name="q" defaultValue={q} placeholder="Assunto, pessoa ou acontecimento" aria-label="Buscar na biblioteca" /><button className="bt">Buscar</button></form>
    {l.length ? <div className="gi">{l.slice(0, 30).map((i) => <Link key={i.id} href={`/admin/imagens/${i.id}/`} style={{ textDecoration: "none" }}><figure><img src={`/midia/${i.variantes["16x9-480-webp"]}`} alt={i.alt} loading="lazy" /><figcaption><strong>{i.titulo}</strong><span className="m">{i.credito}</span><span>{i.autorizada ? <Et c="ok">Autorizada</Et> : <Et c="al">Falta autorizar</Et>} {i.ilustracao_ia && <Et>IA</Et>}</span></figcaption></figure></Link>)}</div> : <Caixa><p className="m">Nenhuma imagem{q ? " para essa busca" : " na biblioteca"}.</p></Caixa>}
    <div className="lin" style={{ margin: "14px 0" }}>{p > 1 && <Link className="bt s" href={`?q=${encodeURIComponent(q)}&p=${p - 1}`}>Anteriores</Link>}{l.length > 30 && <Link className="bt s" href={`?q=${encodeURIComponent(q)}&p=${p + 1}`}>Próximas</Link>}</div>
    <Caixa t="Enviar imagem"><Form acao={enviarImagem}><label>Arquivo (JPG, PNG, WebP ou AVIF, até 20 MB)<input type="file" name="arquivo" accept="image/jpeg,image/png,image/webp,image/avif" required /></label><Campos cs={cs} /><Ck r="Guardar mesmo que exista uma parecida" n="parecida" /><div><button className="bt">Enviar</button></div></Form></Caixa>
    <Caixa t="Importar do Wikimedia Commons"><p className="m" style={{ marginBottom: 10 }}>Encontre a foto no <a href="https://commons.wikimedia.org/wiki/Main_Page" target="_blank" rel="noopener noreferrer"><u>site da Wikimedia</u></a> e cole aqui o link da página dela. O sistema lê autor e licença e recusa as que não permitem uso comercial. A licença não cobre os direitos de imagem de quem aparece.</p><Form acao={importarCommons}><Cp r="Link da página da imagem" n="link" type="url" required placeholder="https://commons.wikimedia.org/wiki/File:…" /><div><button className="bt s">Importar</button></div></Form></Caixa></>;
}
