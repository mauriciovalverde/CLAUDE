"use server";
import { acao, idDe, idOu, lig, num, quandoBr, txt, umDe, urlHttps } from "@/lib/acao";
import { sql } from "@/lib/db";
import { testarFonte } from "@/lib/coleta";
import { enfileirar } from "@/lib/fila";
import { auditar } from "@/lib/registro";
import { ETAPAS, iniciarProducao, reprocessar, type NomeEtapa } from "@/lib/producao";
import { responderPedido } from "@/lib/ia/chamar";
import { ESQUEMAS } from "@/lib/ia/tarefas";
import { sha256 } from "@/lib/cripto";
import { normalizar } from "@/lib/texto";
import { config } from "@/lib/config";
import { CANAIS_API } from "@/lib/distribuicao";
import { enviarEmail, montarEdicao } from "@/lib/newsletter";
import { inspecionar } from "@/lib/google";
import { SITE } from "@/lib/config";
import { relatorioDiario } from "@/lib/audiencia";
import { salvarMateria } from "@/lib/materias";

const METODOS = ["rss", "sitemap", "api_ibge", "api_camara_votacoes", "manual"] as const;
export const salvarFonte = acao("radar", async (fd, u) => {
  if (!["proprietario", "administrador", "editor_chefe"].includes(u.papel)) throw new Error("Só a chefia altera fontes");
  const id = idOu(fd, "id"), nome = txt(fd, "nome", 120); if (!nome) throw new Error("Escreva o nome");
  const v = { nome, site: urlHttps(txt(fd, "site", 500), "site"), url: decodeURI(urlHttps(txt(fd, "url", 1000), "endereço de coleta")).replaceAll("%7Bano%7D", "{ano}"), categoria: txt(fd, "categoria", 80), metodo: umDe(fd, "metodo", METODOS), tipo: umDe(fd, "tipo", ["oficial", "agencia_publica", "imprensa"] as const), permissao: umDe(fd, "permissao", ["titulo_link", "trecho", "texto_integral"] as const), licenca: txt(fd, "licenca", 500), observacao: txt(fd, "observacao", 500), intervalo_min: num(fd, "intervalo_min", 1, 1440), prioridade: num(fd, "prioridade", 1, 10), concorrente: lig(fd, "concorrente"), ativo: lig(fd, "ativo"), modo: umDe(fd, "modo", ["", "manual", "semi", "automatico"] as const) || null, seletor_texto: txt(fd, "seletor_texto", 200) };
  if (v.tipo === "imprensa" && v.permissao === "texto_integral") throw new Error("De veículo de imprensa, guarde só título e link ou trecho, salvo contrato registrado como agência");
  if (v.metodo === "manual") v.ativo = false;
  if (id) { await sql`update fontes set ${sql(v)}, etag=null, modificado_em=null, proxima_verificacao=now(), falhas_seguidas=0 where id=${id}`; await auditar(u, "fonte alterada", nome); return "Fonte salva."; }
  const [f] = await sql`insert into fontes ${sql(v)} returning id`; await auditar(u, "fonte criada", nome); return { ok: "Fonte criada.", ir: `/admin/fontes/${f!.id}/` };
});
export const provarFonte = acao("radar", async (fd) => {
  const [f] = await sql`select url, metodo from fontes where id=${idDe(fd)}`; if (!f) throw new Error("Fonte não encontrada"); if (f.metodo === "manual") throw new Error("Fonte manual não tem endereço para testar");
  const r = await testarFonte(f as never); if (!r.ok) throw new Error(`Respondeu HTTP ${r.http} em ${r.ms} ms, mas nenhuma notícia foi reconhecida`);
  return `Funciona: HTTP ${r.http} em ${r.ms} ms, ${r.lidos} notícias. Mais recente: “${r.amostra[0]!.titulo}”`;
});
export const coletarAgora = acao("radar", async (fd) => { const id = idDe(fd); await enfileirar("coletar", { fonte: id }, { grupo: "coleta", chave: `col-${id}`, prioridade: 1, max: 1 }); return "Coleta pedida. O resultado aparece no histórico em instantes."; });
export const excluirFonte = acao("radar", async (fd, u) => { if (!["proprietario", "administrador"].includes(u.papel)) throw new Error("Só administradores excluem fontes"); const [f] = await sql`delete from fontes where id=${idDe(fd)} returning nome`; await auditar(u, "fonte excluída", f?.nome ?? ""); return { ok: "Excluída.", ir: "/admin/fontes/" }; });
export const cadastrarItem = acao("radar", async (fd, u) => {
  const [f] = await sql`select id, permissao from fontes where id=${idDe(fd, "fonte_id")}`; if (!f) throw new Error("Escolha a fonte"); const titulo = txt(fd, "titulo", 300), texto = txt(fd, "texto", 60_000); if (titulo.length < 10) throw new Error("Escreva o título do documento");
  await sql`insert into itens (fonte_id,url,titulo,resumo,texto,publicado_em,assinatura) values (${f.id},${urlHttps(txt(fd, "url", 2000), "link")},${titulo},${txt(fd, "resumo", 1000)},${f.permissao === "titulo_link" ? "" : texto},${txt(fd, "quando") ? quandoBr(txt(fd, "quando")) : new Date()},${sha256(normalizar(titulo))})`;
  await sql`update fontes set total_itens=total_itens+1 where id=${f.id}`; await enfileirar("agrupar", {}, { chave: "agrupar", prioridade: 1 }); await auditar(u, "documento cadastrado", titulo); return "Cadastrado. Vira pauta em instantes.";
});

export const produzirPauta = acao("radar", async (fd, u) => { const id = await iniciarProducao(idDe(fd), u.nome); await auditar(u, "produção iniciada", `execucao:${id}`); return { ok: "Produção iniciada.", ir: `/admin/redacao/${id}/` }; });
export const descartarPauta = acao("radar", async (fd, u) => { const id = idDe(fd), v = txt(fd, "voltar") ? "nova" : "descartada"; await sql`update pautas set status=${v} where id=${id} and status in ('nova','descartada')`; await auditar(u, `pauta ${v}`, `pauta:${id}`); return v === "nova" ? "De volta à lista." : "Descartada."; });
export const escreverPauta = acao("redacao", async (fd, u) => {
  const id = idDe(fd), [p] = await sql`select * from pautas where id=${id}`; if (!p) throw new Error("Pauta não encontrada");
  const m = await salvarMateria(null, { pauta_id: id, titulo: p.titulo, ...(p.categoria_id ? { categoria_id: p.categoria_id } : {}), ...(u.autor_id ? { autor_id: u.autor_id } : {}), criado_por: u.id }, u);
  await sql`insert into materia_fontes (materia_id,item_id,veiculo,titulo,url) select ${m}, i.id, f.nome, i.titulo, i.url from itens i join fontes f on f.id=i.fonte_id where i.pauta_id=${id} order by (f.tipo<>'imprensa') desc limit 6 on conflict do nothing`; return { ok: "Criada.", ir: `/admin/materias/${m}/` };
});
export const reprocessarEtapa = acao("radar", async (fd, u) => { const id = idDe(fd), e = umDe(fd, "etapa", ETAPAS.map(([n]) => n)) as NomeEtapa; await reprocessar(id, e); await auditar(u, "etapa reprocessada", `execucao:${id}`, { etapa: e }); return "Reprocessando a partir desta etapa."; });
export const cancelarExecucao = acao("radar", async (fd, u) => { const id = idDe(fd); const [e] = await sql`update execucoes set status='cancelada', terminado_em=now() where id=${id} and status in ('rodando','aguardando','falhou') returning pauta_id`; if (e) await sql`update pautas set status='nova' where id=${e.pauta_id} and status='em_producao'`; await auditar(u, "execução cancelada", `execucao:${id}`); return "Cancelada."; });
export const responderIa = acao("radar", async (fd, u) => {
  const id = idDe(fd), ex = await responderPedido(id, txt(fd, "resposta", 200_000), ESQUEMAS); if (ex) await enfileirar("produzir", { execucao: ex }, { grupo: "ia", chave: `prod-${ex}`, prioridade: 2 });
  await auditar(u, "resposta assistida enviada", `pedido:${id}`); return "Resposta aceita. A produção continua.";
});

export const guardarTexto = acao("distribuicao", async (fd) => { const c = txt(fd, "conteudo", 5000); if (!c) throw new Error("O texto está vazio"); await sql`update distribuicoes set conteudo=${c} where id=${idDe(fd)} and status in ('pronto','falhou')`; return "Texto salvo."; });
export const enviarCanal = acao("distribuicao", async (fd, u) => { const m = idDe(fd, "materia"), c = umDe(fd, "canal", Object.keys(CANAIS_API)); if ((await sql`select 1 from distribuicoes where materia_id=${m} and canal=${c} and status in ('enviado','enviando')`).length) throw new Error("Já foi enviada neste canal"); await enfileirar("enviar", { materia: m, canal: c }, { chave: `env-${m}-${c}`, max: 1, prioridade: 1 }); await auditar(u, `envio para ${c}`, `materia:${m}`); return "Envio pedido."; });
export const resolverEnvio = acao("distribuicao", async (fd) => { await sql`update distribuicoes set status=${umDe(fd, "para", ["pronto", "enviado"] as const)} where id=${idDe(fd)} and status='enviando'`; return "Atualizado."; });

export const criarEdicao = acao("distribuicao", async (fd, u) => { const id = await montarEdicao(txt(fd, "patrocinador", 120)); await auditar(u, "newsletter montada", `edicao:${id}`); return "Edição montada. Confira antes de enviar."; });
export const testarEdicao = acao("distribuicao", async (fd, u) => { const [n] = await sql`select * from newsletters where id=${idDe(fd)}`; if (!n) throw new Error("Edição não encontrada"); await enviarEmail(u.email, `[teste] ${n.assunto}`, n.html.replaceAll("{{cancelar}}", SITE())); return "Teste enviado para o seu e-mail."; });
export const salvarAssunto = acao("distribuicao", async (fd) => { const a = txt(fd, "assunto", 160); if (!a) throw new Error("Escreva o assunto"); await sql`update newsletters set assunto=${a} where id=${idDe(fd)} and status in ('rascunho','falhou')`; return "Assunto salvo."; });
export const dispararEdicao = acao("distribuicao", async (fd, u) => { const id = idDe(fd); await enfileirar("newsletter", { edicao: id }, { chave: `nl-${id}`, max: 1 }); await auditar(u, "newsletter enviada", `edicao:${id}`); return "Envio iniciado."; });

export const tratarMensagem = acao("mensagens", async (fd, u) => { const id = idDe(fd), s = umDe(fd, "status", ["nova", "em_analise", "resolvida"] as const); await sql`update mensagens set status=${s} where id=${id}`; await auditar(u, `mensagem ${s}`, `mensagem:${id}`); return "Atualizada."; });
export const excluirMensagem = acao("mensagens", async (fd, u) => { const id = idDe(fd); await sql`delete from mensagens where id=${id}`; await auditar(u, "mensagem excluída", `mensagem:${id}`); return { ok: "Excluída.", ir: "/admin/mensagens/" }; });
export const lerAlertas = acao(undefined, async (fd) => { const id = idOu(fd, "id"); if (id) await sql`update alertas set lido=true where id=${id}`; else await sql`update alertas set lido=true where not lido`; return "Marcado como lido."; });

export const auditarAgora = acao("seo", async () => { await enfileirar("auditar_seo", {}, { chave: "auditar_seo", prioridade: 2 }); return "Varredura pedida. Atualize em alguns instantes."; });
export const inspecionarUrl = acao("seo", async (fd) => { const r = await inspecionar(urlHttps(txt(fd, "url", 1000), "página")); return `${r.cobertura ?? "Sem informação"}${r.ultimo ? `, lida pelo Google em ${new Date(r.ultimo).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}`; });
export const sincronizarGoogle = acao("audiencia", async () => { const g = await config("google"); if (!g.gsc_site && !g.ga4_propriedade) throw new Error("Configure o Google em Configurações"); if (g.gsc_site) await enfileirar("gsc", {}, { chave: "gsc" }); if (g.ga4_propriedade) await enfileirar("ga4", {}, { chave: "ga4" }); return "Sincronização pedida."; });
export const gerarRelatorio = acao("audiencia", async () => { await relatorioDiario(); return "Relatório gerado."; });
export const tentarDeNovo = acao("logs", async (fd, u) => { const id = idDe(fd); await sql`update fila set status='pendente', tentativas=0, executar_em=now(), erro=null, terminado_em=null where id=${id} and status='falhou' and not exists (select 1 from fila f where f.chave=fila.chave and f.status in ('pendente','rodando'))`; await auditar(u, "tarefa repetida", `fila:${id}`); return "De volta à fila."; });
