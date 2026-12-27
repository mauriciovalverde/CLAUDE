"use server";
import { acao, idDe, idOu, lig, lista, num, quandoBr, txt, umDe, urlHttps } from "@/lib/acao";
import { pode, type Usuario } from "@/lib/auth";
import { sql, json } from "@/lib/db";
import { agendar, corrigir, mudarStatus, publicar, restaurar, salvarMateria, TIPOS } from "@/lib/materias";
import { avaliarManchete, CANAIS, type Canal } from "@/lib/seo";
import { baixarImagem, buscarNoCommons, guardarImagem } from "@/lib/imagens";
import { mdParaTexto } from "@/lib/html";
import { slugNome } from "@/lib/texto";
import { auditar } from "@/lib/registro";
import { limparMemoria } from "@/lib/memoria";
import { enfileirar } from "@/lib/fila";
import { PAGINAS } from "@/lib/institucional";

const RESERVADOS = new Set([...Object.keys(PAGINAS), "admin", "entrar", "api", "autor", "tag", "busca", "midia", "ultimas", "videos", "especiais", "colunistas", "newsletter", "meus-assuntos", "personagem", "instituicao", "partido", "assunto", "projeto-de-lei", "processo", "empresa", "municipio", "estado", "_next"]);
/** Endereço público que mudou deixa 301, sem corrente nem volta. */
async function mover(de: string, para: string) { if (de === para) return; await sql.begin(async (tx) => { await tx`update redirecionamentos set para=${para} where para=${de}`; await tx`insert into redirecionamentos (de,para) values (${de},${para}) on conflict (de) do update set para=excluded.para`; await tx`delete from redirecionamentos where de=${para}`; }); }
const MODO = ["", "manual", "semi", "automatico"] as const;
const modo = (fd: FormData) => umDe(fd, "modo", MODO) || null;

/** Colunista só mexe no que é seu; matéria no ar ou agendada só com permissão de publicar. */
async function podeEditar(id: number, u: Usuario) {
  const [m] = await sql`select id, status, autor_id, titulo, corpo_md, palavra_chave from materias where id=${id}`; if (!m) throw new Error("Matéria não encontrada");
  if (u.papel === "colunista" && (!u.autor_id || m.autor_id !== u.autor_id)) throw new Error("Você só pode editar as suas matérias");
  if (["publicada", "agendada"].includes(m.status) && !pode(u, "publicar")) throw new Error("Só quem publica pode alterar matéria no ar ou agendada");
  return m;
}
export const criarMateria = acao("redacao", async (fd, u) => {
  if (u.papel === "colunista" && !u.autor_id) throw new Error("Peça a um administrador para ligar seu usuário a uma página de autor");
  const id = await salvarMateria(null, { titulo: txt(fd, "titulo", 200) || "Sem título", tipo: u.papel === "colunista" ? "opiniao" : umDe(fd, "tipo", Object.keys(TIPOS)), ...(u.autor_id ? { autor_id: u.autor_id } : {}), criado_por: u.id }, u);
  await auditar(u, "matéria criada", `materia:${id}`); return { ok: "Criada.", ir: `/admin/materias/${id}/` };
});
export const salvarTexto = acao("redacao", async (fd, u) => {
  const id = idDe(fd), m = await podeEditar(id, u), noAr = m.status === "publicada", mudanca = noAr ? umDe(fd, "mudanca", ["ajuste", "novo", "correcao"] as const) : "ajuste", motivo = txt(fd, "motivo", 600);
  if (mudanca === "correcao" && motivo.length < 10) throw new Error("Descreva a correção: o que estava errado e o que ficou certo");
  const faq = lista(fd, "faq", /\n\s*\n/).map((b) => { const [p, ...r] = b.split("\n"); return { pergunta: p!.trim(), resposta: r.join(" ").trim() }; }).filter((x) => x.resposta), titulo = txt(fd, "titulo", 200); if (!titulo) throw new Error("Escreva o título");
  const tipo = umDe(fd, "tipo", Object.keys(TIPOS)); if (u.papel === "colunista" && !["opiniao", "analise"].includes(tipo)) throw new Error("Colunistas publicam opinião ou análise");
  await salvarMateria(id, { titulo, subtitulo: txt(fd, "subtitulo", 400), tipo, titulo_seo: txt(fd, "titulo_seo", 200), meta_descricao: txt(fd, "meta_descricao", 400), ...(txt(fd, "slug") ? { slug: txt(fd, "slug", 120) } : {}), categoria_id: idDe(fd, "categoria_id"), subcategoria_id: idOu(fd, "subcategoria_id"), ...(u.papel === "colunista" ? {} : { autor_id: idDe(fd, "autor_id") }), corpo_md: String(fd.get("corpo_md") ?? "").slice(0, 200_000), o_fator: txt(fd, "o_fator", 500), faq, palavra_chave: txt(fd, "palavra_chave", 100), palavras_secundarias: lista(fd, "palavras_secundarias"), imagem_id: idOu(fd, "imagem_id"), urgente: lig(fd, "urgente"), especial: lig(fd, "especial"), patrocinador: txt(fd, "patrocinador", 120) }, u, { tags: lista(fd, "tags") });
  if (mudanca === "novo") await sql`update materias set atualizada_em=now() where id=${id}`;
  if (mudanca === "correcao") await corrigir(id, motivo, u);
  if (noAr) { limparMemoria(); await enfileirar("pos_publicacao", { materia: id }, { chave: `pos-${id}` }); }
  await auditar(u, noAr ? `edição de matéria no ar (${mudanca})` : "matéria editada", `materia:${id}`);
  return mudanca === "correcao" ? "Correção publicada e registrada no pé da matéria." : "Salvo.";
});
export const enviarAprovacao = acao("redacao", async (fd, u) => { const id = idDe(fd), m = await podeEditar(id, u); if (m.status !== "rascunho") throw new Error("Só rascunhos vão para aprovação"); await mudarStatus(id, "aprovacao", u); return "Enviada para aprovação."; });
export const publicarMateria = acao("publicar", async (fd, u) => { await publicar(idDe(fd), u); return "Publicada."; });
export const agendarMateria = acao("publicar", async (fd, u) => { await agendar(idDe(fd), quandoBr(txt(fd, "quando")), u); return "Agendada."; });
export const rejeitarMateria = acao("publicar", async (fd, u) => { const motivo = txt(fd, "motivo", 600); if (motivo.length < 5) throw new Error("Diga o motivo da rejeição"); await mudarStatus(idDe(fd), "rejeitada", u, motivo); return "Rejeitada."; });
export const voltarRascunho = acao("publicar", async (fd, u) => { await mudarStatus(idDe(fd), "rascunho", u); return "Voltou a rascunho e saiu do ar."; });
export const excluirMateria = acao("redacao", async (fd, u) => { const id = idDe(fd); await podeEditar(id, u); await mudarStatus(id, "excluida", u); return { ok: "Na lixeira.", ir: "/admin/materias/?v=excluida" }; });
export const restaurarMateria = acao("redacao", async (fd, u) => { const id = idDe(fd); await podeEditar(id, u); await restaurar(id, u); return "Restaurada como rascunho."; });
export const voltarVersao = acao("redacao", async (fd, u) => {
  const id = idDe(fd); await podeEditar(id, u); const [v] = await sql`select dados from materia_versoes where id=${idDe(fd, "versao")} and materia_id=${id}`; if (!v) throw new Error("Versão não encontrada");
  await salvarMateria(id, v.dados, u); await auditar(u, "versão recuperada", `materia:${id}`, { versao: fd.get("versao") }); return "Versão recuperada. A anterior também ficou guardada.";
});
export const conferidaFonte = acao("publicar", async (fd, u) => { const id = idDe(fd); await sql`update materias set alerta_fonte='' where id=${id}`; await auditar(u, "mudança na fonte conferida", `materia:${id}`); return "Marcada como conferida."; });
export const adicionarFonte = acao("redacao", async (fd, u) => { const id = idDe(fd); await podeEditar(id, u); const veiculo = txt(fd, "veiculo", 120), titulo = txt(fd, "titulo", 300); if (!veiculo || !titulo) throw new Error("Informe o veículo e o título"); await sql`insert into materia_fontes (materia_id,veiculo,titulo,url) values (${id},${veiculo},${titulo},${urlHttps(txt(fd, "url", 2000), "link")}) on conflict do nothing`; limparMemoria(); return "Fonte incluída."; });
export const tirarFonte = acao("redacao", async (fd, u) => { const id = idDe(fd); await podeEditar(id, u); await sql`delete from materia_fontes where id=${idDe(fd, "fonte")} and materia_id=${id}`; limparMemoria(); return "Fonte retirada."; });
export const salvarManchetes = acao("redacao", async (fd, u) => {
  const id = idDe(fd), m = await podeEditar(id, u);
  for (const c of Object.keys(CANAIS) as Canal[]) { const t = txt(fd, c, 200); if (!t) { await sql`delete from manchetes where materia_id=${id} and canal=${c}`; continue; } const a = avaliarManchete(t, c, mdParaTexto(m.corpo_md), m.palavra_chave); await sql`insert into manchetes (materia_id,canal,texto,nota,detalhe,em_teste) values (${id},${c},${t},${a.nota},${json(a.detalhe)},${lig(fd, `teste_${c}`)}) on conflict (materia_id,canal) do update set impressoes=case when manchetes.texto=excluded.texto then manchetes.impressoes else 0 end, cliques=case when manchetes.texto=excluded.texto then manchetes.cliques else 0 end, texto=excluded.texto, nota=excluded.nota, detalhe=excluded.detalhe, em_teste=excluded.em_teste`; }
  limparMemoria(); return "Manchetes salvas.";
});

export const salvarCapa = acao("capa", async (fd, u) => {
  const ids = (k: string) => txt(fd, k).split(",").filter(Boolean).map(Number), m = ids("manchete").slice(0, 1), s = ids("secundarias").filter((x) => !m.includes(x)).slice(0, 5), todos = [...m, ...s];
  if (todos.some((x) => !Number.isSafeInteger(x))) throw new Error("Seleção inválida");
  if (todos.length && (await sql`select 1 from materias where id = any(${todos}) and status='publicada'`).length !== new Set(todos).size) throw new Error("Só matérias publicadas entram na capa");
  await sql.begin(async (tx) => { await tx`delete from capa`; for (const [i, x] of m.entries()) await tx`insert into capa values ('manchete',${i},${x})`; for (const [i, x] of s.entries()) await tx`insert into capa values ('secundarias',${i},${x})`; });
  limparMemoria(); await auditar(u, "capa alterada", "", { manchete: m, secundarias: s }); return "Capa publicada.";
});

export const salvarCategoria = acao("taxonomia", async (fd, u) => {
  const id = idOu(fd, "id"), nome = txt(fd, "nome", 80), s = slugNome(txt(fd, "slug", 80) || nome), pai = idOu(fd, "pai_id"); if (!nome || !s) throw new Error("Escreva o nome");
  if (RESERVADOS.has(s)) throw new Error(`O endereço /${s}/ já é usado pelo portal`); if (pai && pai === id) throw new Error("A categoria não pode ficar dentro dela mesma");
  const v = { nome, slug: s, pai_id: pai, descricao: txt(fd, "descricao", 300), ordem: num(fd, "ordem", 0, 9999), no_menu: lig(fd, "no_menu"), ativo: lig(fd, "ativo"), modo: modo(fd), patrocinador: txt(fd, "patrocinador", 120) };
  if (id) await sql.begin(async (tx) => {
    const [a] = await tx`select slug from categorias where id=${id} for update`; if (!a) throw new Error("Categoria não encontrada"); await tx`update categorias set ${tx(v)} where id=${id}`;
    // Mudou o endereço da categoria: a página dela e cada matéria já publicada ganham 301.
    if (a.slug !== s) await tx`insert into redirecionamentos (de,para) select '/'||${a.slug}::text||'/', '/'||${s}::text||'/' union all select '/'||${a.slug}::text||'/'||slug||'/', '/'||${s}::text||'/'||slug||'/' from materias where categoria_id=${id} and publicada_em is not null on conflict (de) do update set para=excluded.para`;
    if (a.slug !== s) { await tx`update redirecionamentos set para='/'||${s}::text||substr(para, ${a.slug.length + 2}) where para like ${`/${a.slug}/%`}`; await tx`delete from redirecionamentos where de=para or de=${`/${s}/`} or de in (select '/'||${s}::text||'/'||slug||'/' from materias where categoria_id=${id})`; }
  }); else await sql`insert into categorias ${sql(v)}`;
  limparMemoria(); await auditar(u, "categoria salva", s); return "Categoria salva.";
});
export const salvarTag = acao("taxonomia", async (fd, u) => {
  const id = idDe(fd), nome = txt(fd, "nome", 80), juntar = txt(fd, "juntar", 80); if (!nome) throw new Error("Escreva o nome");
  if (juntar) { const [o] = await sql`select id from tags where slug=${slugNome(juntar)}`; if (!o || o.id === id) throw new Error("Tag de destino não encontrada"); await sql.begin(async (tx) => { await tx`insert into materia_tags select materia_id, ${o.id} from materia_tags where tag_id=${id} on conflict do nothing`; const [t] = await tx`delete from tags where id=${id} returning slug`; await tx`insert into redirecionamentos (de,para) values (${`/tag/${t!.slug}/`},${`/tag/${slugNome(juntar)}/`}) on conflict (de) do update set para=excluded.para`; }); limparMemoria(); await auditar(u, "tags unidas", juntar); return "Tags unidas."; }
  await sql`update tags set nome=${nome} where id=${id}`; limparMemoria(); return "Tag salva.";
});
export const excluirTag = acao("taxonomia", async (fd, u) => { const [t] = await sql`delete from tags where id=${idDe(fd)} returning nome`; limparMemoria(); await auditar(u, "tag excluída", t?.nome ?? ""); return "Tag excluída."; });
export const salvarAutor = acao("taxonomia", async (fd, u) => {
  const id = idOu(fd, "id"), nome = txt(fd, "nome", 120), redes = Object.fromEntries(lista(fd, "redes").map((r, i) => [String(i), urlHttps(r, "redes")])); if (nome.length < 3) throw new Error("Escreva o nome completo");
  const v = { nome, slug: slugNome(txt(fd, "slug", 80) || nome), cargo: txt(fd, "cargo", 120), bio: txt(fd, "bio", 1200), colunista: lig(fd, "colunista"), ativo: lig(fd, "ativo"), foto_id: idOu(fd, "foto_id"), redes: json(redes) as never };
  if (id) { const [a] = await sql`select slug from autores where id=${id}`; await sql`update autores set ${sql(v)} where id=${id}`; if (a) await mover(`/autor/${a.slug}/`, `/autor/${v.slug}/`); } else { if (!lig(fd, "real")) throw new Error("Confirme que é uma pessoa real. O portal não usa autores fictícios."); await sql`insert into autores ${sql(v)}`; }
  limparMemoria(); await auditar(u, "autor salvo", nome); return "Autor salvo.";
});

export const enviarImagem = acao("midia", async (fd, u) => {
  const a = fd.get("arquivo"); if (!(a instanceof File) || !a.size) throw new Error("Escolha um arquivo"); if (a.size > 20_000_000) throw new Error("O arquivo passa de 20 MB");
  const d = dadosImagem(fd); if (!d.titulo || !d.credito || !d.licenca || !d.alt) throw new Error("Preencha título, texto alternativo, crédito e licença");
  const id = await guardarImagem(Buffer.from(await a.arrayBuffer()), d, u.id, lig(fd, "parecida")); await auditar(u, "imagem enviada", `imagem:${id}`); return { ok: "Imagem guardada.", ir: `/admin/imagens/${id}/` };
});
const dadosImagem = (fd: FormData) => ({ titulo: txt(fd, "titulo", 160), alt: txt(fd, "alt", 300), legenda: txt(fd, "legenda", 400), credito: txt(fd, "credito", 160), origem: txt(fd, "origem", 160), origem_url: txt(fd, "origem_url", 1000) ? urlHttps(txt(fd, "origem_url", 1000), "origem") : null, licenca: txt(fd, "licenca", 160), restricoes: txt(fd, "restricoes", 300), autorizada: lig(fd, "autorizada"), ilustracao_ia: lig(fd, "ilustracao_ia"), personalidades: lista(fd, "personalidades"), acontecimento: txt(fd, "acontecimento", 200), categoria_id: idOu(fd, "categoria_id") });
export const salvarImagem = acao("midia", async (fd, u) => { const id = idDe(fd), d = dadosImagem(fd); if (!d.credito || !d.licenca) throw new Error("Crédito e licença são obrigatórios"); await sql`update imagens set ${sql(d)} where id=${id}`; limparMemoria(); await auditar(u, "imagem editada", `imagem:${id}`); return "Dados salvos."; });
export const importarCommons = acao("midia", async (fd, u) => {
  // Crédito e licença vêm da página da Wikimedia, lida no servidor.
  const r = await buscarNoCommons(txt(fd, "link", 1000));
  const id = await guardarImagem(await baixarImagem(r.url), { titulo: r.titulo.slice(0, 160), alt: "", credito: `${r.credito} / Wikimedia Commons, ${r.licenca}`.slice(0, 160), origem: "Wikimedia Commons", origem_url: r.pagina, licenca: r.licenca, restricoes: r.restricoes, autorizada: false }, u.id);
  await auditar(u, "imagem importada", `imagem:${id}`); return { ok: "Importada. Confira licença, texto alternativo e autorize o uso.", ir: `/admin/imagens/${id}/` };
});

const youtube = (s: string) => s.match(/^[\w-]{11}$/)?.[0] ?? s.match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/)?.[1];
export const salvarVideo = acao("midia", async (fd, u) => {
  const id = idOu(fd, "id"), y = youtube(txt(fd, "youtube", 300)); if (!y) throw new Error("Cole o link de um vídeo do YouTube"); const titulo = txt(fd, "titulo", 160); if (!titulo) throw new Error("Escreva o título");
  const v = { titulo, youtube_id: y, descricao: txt(fd, "descricao", 1000), materia_id: idOu(fd, "materia_id"), categoria_id: idOu(fd, "categoria_id"), duracao_s: txt(fd, "duracao") ? num(fd, "duracao", 1, 86400) : null, ativo: lig(fd, "ativo") };
  if (id) await sql`update videos set ${sql(v)} where id=${id}`; else await sql`insert into videos ${sql({ ...v, publicado_em: txt(fd, "publicado_em") ? quandoBr(txt(fd, "publicado_em")) : new Date() })}`;
  limparMemoria(); await auditar(u, "vídeo salvo", y); return "Vídeo salvo.";
});

const TIPOS_E = ["personagem", "instituicao", "partido", "assunto", "projeto-de-lei", "processo", "empresa", "municipio", "estado"] as const;
export const salvarEntidade = acao("acervo", async (fd, u) => {
  const id = idOu(fd, "id"), nome = txt(fd, "nome", 160); if (!nome) throw new Error("Escreva o nome");
  const linhas = (k: string, campos: [string, string]) => lista(fd, k, /\n/).map((l) => { const [a, ...b] = l.split("|"); return { [campos[0]]: a!.trim(), [campos[1]]: b.join("|").trim() }; }).filter((x) => x[campos[1]]);
  const docs = linhas("documentos", ["titulo", "url"]); docs.forEach((d) => urlHttps(d.url!, "documentos"));
  const descricao = txt(fd, "descricao", 600), verificada = lig(fd, "verificada"); if (verificada && descricao.length < 40) throw new Error("Para marcar como verificada, escreva uma descrição com pelo menos 40 letras");
  const v = { nome, slug: slugNome(txt(fd, "slug", 120) || nome), tipo: umDe(fd, "tipo", TIPOS_E), apelidos: lista(fd, "apelidos"), descricao, corpo_md: txt(fd, "corpo_md", 60_000), cronologia: json(linhas("cronologia", ["data", "texto"])) as never, documentos: json(docs) as never, faq: json(linhas("faq", ["pergunta", "resposta"])) as never, imagem_id: idOu(fd, "imagem_id"), modo: modo(fd), verificada_em: verificada ? new Date() : null, verificada_por: verificada ? u.id : null };
  let eid = id; if (id) { const [a] = await sql`select tipo, slug from entidades where id=${id}`; await sql`update entidades set ${sql(v)} where id=${id}`; if (a) await mover(`/${a.tipo}/${a.slug}/`, `/${v.tipo}/${v.slug}/`); } else eid = (await sql`insert into entidades ${sql(v)} returning id`)[0]!.id;
  limparMemoria(); await auditar(u, "acervo salvo", nome, { verificada }); return id ? "Salvo." : { ok: "Criada.", ir: `/admin/acervo/${eid}/` };
});
