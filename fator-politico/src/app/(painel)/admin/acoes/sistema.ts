"use server";
import { redirect } from "next/navigation";
import { acao, idDe, idOu, lig, lista, num, quandoBr, txt, umDe, urlHttps } from "@/lib/acao";
import { PAPEIS, limitar, sessao, type Papel, type Usuario } from "@/lib/auth";
import { sql } from "@/lib/db";
import { cifrar, conferirSenha, conferirTotp, criarHashSenha, decifrar, gerarSegredoTotp } from "@/lib/cripto";
import { config, salvarConfig, salvarSegredo, SEGREDOS, TAREFAS, type Modo, type Segredo, type TarefaIA } from "@/lib/config";
import { auditar } from "@/lib/registro";
import { limparMemoria } from "@/lib/memoria";

export const emergencia = acao("publicar", async (fd, u) => { const parada = lig(fd, "parada"); await salvarConfig("publicacao", { parada }); await auditar(u, parada ? "PARADA DE EMERGÊNCIA" : "parada de emergência desligada"); return parada ? "Publicações automáticas interrompidas." : "Publicações automáticas liberadas."; });

const senhaBoa = (s: string) => { if (s.length < 12) throw new Error("A senha precisa ter pelo menos 12 letras"); if (/^(.)\1+$/.test(s) || /senha|123456|fatorpolitico/i.test(s)) throw new Error("Escolha uma senha menos previsível"); return s; };
/** Só proprietário mexe em proprietário ou cria outro. */
function hierarquia(u: Usuario, ...papeis: string[]) { if (papeis.includes("proprietario") && u.papel !== "proprietario") throw new Error("Só o proprietário altera proprietários"); }
export const salvarUsuario = acao("usuarios", async (fd, u) => {
  const id = idOu(fd, "id"), papel = umDe(fd, "papel", Object.keys(PAPEIS) as Papel[]), nome = txt(fd, "nome", 120), email = txt(fd, "email", 200).toLowerCase(); if (!nome || !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Informe nome e e-mail válidos"); hierarquia(u, papel);
  const senha = String(fd.get("senha") ?? ""), v = { nome, email, papel, autor_id: idOu(fd, "autor_id") };
  if (!id) { await sql`insert into usuarios ${sql({ ...v, senha_hash: await criarHashSenha(senhaBoa(senha)) })}`; await auditar(u, "usuário criado", email, { papel }); return "Usuário criado. Entregue a senha por um canal seguro."; }
  const [a] = await sql`select papel from usuarios where id=${id}`; if (!a) throw new Error("Usuário não encontrado"); hierarquia(u, a.papel); const ativo = lig(fd, "ativo"); if (id === u.id && (!ativo || papel !== u.papel)) throw new Error("Você não pode desativar nem mudar o próprio perfil");
  await sql`update usuarios set ${sql({ ...v, ativo, ...(senha ? { senha_hash: await criarHashSenha(senhaBoa(senha)) } : {}) })} where id=${id}`;
  if (lig(fd, "zerar2fa")) await sql`update usuarios set totp_ativo=false, totp_cifrado=null, totp_ultimo=0 where id=${id}`;
  if (!ativo || senha || papel !== a.papel || lig(fd, "zerar2fa")) await sql`delete from sessoes where usuario_id=${id} and token_hash<>${(await sessao())?.hash ?? ""}`;
  await auditar(u, "usuário alterado", email, { papel, ativo, senha: !!senha, zerar2fa: lig(fd, "zerar2fa") }); return "Usuário salvo.";
});

const conferirAtual = async (u: Usuario, senha: string) => { if (!(await limitar(`senha:${u.id}`, 6, 900))) throw new Error("Muitas tentativas. Aguarde 15 minutos."); const [x] = await sql`select senha_hash from usuarios where id=${u.id}`; if (!(await conferirSenha(senha, x!.senha_hash))) throw new Error("Senha atual incorreta"); };
export const trocarSenha = acao(undefined, async (fd, u) => { await conferirAtual(u, String(fd.get("atual") ?? "")); await sql`update usuarios set senha_hash=${await criarHashSenha(senhaBoa(String(fd.get("nova") ?? "")))} where id=${u.id}`; await sql`delete from sessoes where usuario_id=${u.id} and token_hash<>${(await sessao())!.hash}`; await auditar(u, "senha trocada"); return "Senha trocada. As outras sessões foram encerradas."; }, { livre2fa: true });
export const prepararTotp = acao(undefined, async (fd, u) => { if (u.totp_ativo) throw new Error("O segundo fator já está ativo"); await conferirAtual(u, String(fd.get("atual") ?? "")); await sql`update usuarios set totp_cifrado=${cifrar(gerarSegredoTotp())} where id=${u.id}`; return "Cadastre o código no aplicativo e confirme abaixo."; }, { livre2fa: true });
export const ativarTotp = acao(undefined, async (fd, u) => {
  if (!(await limitar(`totp:${u.id}`, 6, 300))) throw new Error("Muitas tentativas. Aguarde 5 minutos.");
  const [x] = await sql`select totp_cifrado, totp_ativo from usuarios where id=${u.id}`; if (!x?.totp_cifrado || x.totp_ativo) throw new Error("Comece gerando o código"); const passo = conferirTotp(decifrar(x.totp_cifrado), txt(fd, "codigo").replace(/\D/g, "")); if (!passo) throw new Error("Código incorreto. Confira o relógio do aparelho.");
  await sql`update usuarios set totp_ativo=true, totp_ultimo=${passo} where id=${u.id}`; await sql`update sessoes set mfa_ok=true where token_hash=${(await sessao())!.hash}`; await sql`delete from sessoes where usuario_id=${u.id} and token_hash<>${(await sessao())!.hash}`; await auditar(u, "segundo fator ativado"); return "Segundo fator ativado.";
}, { livre2fa: true });
export const desligarTotp = acao(undefined, async (fd, u) => { if (["proprietario", "administrador"].includes(u.papel)) throw new Error("Para o seu perfil o segundo fator é obrigatório"); await conferirAtual(u, String(fd.get("atual") ?? "")); await sql`update usuarios set totp_ativo=false, totp_cifrado=null where id=${u.id}`; await auditar(u, "segundo fator desligado"); return "Segundo fator desligado."; });
export const encerrarSessoes = acao(undefined, async (_, u) => { await sql`delete from sessoes where usuario_id=${u.id}`; redirect("/entrar/"); }, { livre2fa: true });

const M = ["manual", "semi", "automatico"] as const;
export const salvarPublicacao = acao("config", async (fd, u) => {
  await salvarConfig("publicacao", { modo: umDe(fd, "modo", M) as Modo, max_hora: num(fd, "max_hora", 0, 60), max_dia: num(fd, "max_dia", 0, 500), min_fontes: num(fd, "min_fontes", 1, 10), min_fatos: num(fd, "min_fatos", 1, 30), seo_minimo: num(fd, "seo_minimo", 0, 100), exigir_imagem: lig(fd, "exigir_imagem") });
  await salvarConfig("producao", { automatica: lig(fd, "automatica"), pontuacao_minima: num(fd, "pontuacao_minima", 0, 100), max_dia: num(fd, "producao_dia", 0, 500) }); await auditar(u, "regras de publicação alteradas", "", Object.fromEntries([...fd].filter(([k]) => !k.startsWith("$")))); return "Regras salvas.";
});
export const salvarCapaModo = acao("capa", async (fd, u) => { await salvarConfig("capa", { modo: umDe(fd, "modo", ["automatica", "manual", "hibrida"] as const), teste_manchetes: lig(fd, "teste_manchetes") }); limparMemoria(); await auditar(u, "modo da capa alterado"); return "Modo da capa salvo."; });
export const salvarEmpresa = acao("config", async (fd, u) => { await salvarConfig("empresa", { razao_social: txt(fd, "razao_social", 160), cnpj: txt(fd, "cnpj", 30), endereco: txt(fd, "endereco", 300), email: txt(fd, "email", 200), telefone: txt(fd, "telefone", 40), responsavel: txt(fd, "responsavel", 160), encarregado_lgpd: txt(fd, "encarregado_lgpd", 200), redes: lista(fd, "redes").map((r) => urlHttps(r, "redes")) }); limparMemoria(); await auditar(u, "dados da empresa alterados"); return "Dados salvos."; });
export const salvarGoogle = acao("config", async (fd, u) => {
  const m = txt(fd, "ga4_medicao", 30), p = txt(fd, "ga4_propriedade", 30), ad = txt(fd, "adsense_cliente", 40); if (m && !/^G-[A-Z0-9]+$/.test(m)) throw new Error("O ID de medição começa com G-"); if (p && !/^\d+$/.test(p)) throw new Error("A propriedade do GA4 tem só números"); if (ad && !/^ca-pub-\d+$/.test(ad)) throw new Error("O cliente AdSense começa com ca-pub-");
  await salvarConfig("google", { ga4_medicao: m, ga4_propriedade: p, gsc_site: txt(fd, "gsc_site", 200), verificacao: txt(fd, "verificacao", 200) });
  await salvarConfig("comercial", { adsense_cliente: ad, ads_txt: txt(fd, "ads_txt", 5000), adsense_slots: Object.fromEntries(["topo", "lateral", "materia", "rodape"].map((k) => [k, txt(fd, `slot_${k}`, 20).replace(/\D/g, "")])) }); limparMemoria(); await auditar(u, "Google e AdSense alterados"); return "Dados salvos.";
});
export const salvarCanais = acao("config", async (fd, u) => { const w = txt(fd, "webhook_url", 500); await salvarConfig("distribuicao", { automatica: lig(fd, "automatica"), canais: { telegram: lig(fd, "c_telegram"), facebook: lig(fd, "c_facebook"), webhook: lig(fd, "c_webhook") }, telegram_chat: txt(fd, "telegram_chat", 80), facebook_pagina: txt(fd, "facebook_pagina", 40), webhook_url: w ? urlHttps(w, "webhook") : "" }); await salvarConfig("newsletter", { remetente: txt(fd, "remetente", 200), cloudflare_zona: txt(fd, "cloudflare_zona", 64) }); await auditar(u, "canais alterados"); return "Canais salvos."; });
export const guardarSegredo = acao("config", async (fd, u) => {
  const k = umDe(fd, "chave", Object.keys(SEGREDOS) as Segredo[]), v = txt(fd, "valor", 8000), apagar = lig(fd, "apagar"); if (!v && !apagar) throw new Error("Cole a credencial");
  if (k === "GOOGLE_CONTA_SERVICO" && v) { try { const j = JSON.parse(v); if (!j.client_email || !j.private_key) throw 0; } catch { throw new Error("Cole o arquivo JSON completo da conta de serviço"); } }
  await salvarSegredo(k, apagar ? "" : v); await auditar(u, apagar ? "credencial apagada" : "credencial gravada", k); return apagar ? "Credencial apagada." : "Credencial guardada cifrada. O valor não é mostrado de novo.";
});
export const salvarIa = acao("ia", async (fd, u) => {
  const c = await config("ia"), tarefas = Object.fromEntries((Object.keys(TAREFAS) as TarefaIA[]).map((t) => [t, { provedor: umDe(fd, `p_${t}`, ["assistida", "anthropic", "openai", "gemini", "compativel"] as const), modelo: txt(fd, `m_${t}`, 80) || c.tarefas[t].modelo, esforco: umDe(fd, `e_${t}`, ["low", "medium", "high"] as const) }])) as typeof c.tarefas;
  const precos: Record<string, [number, number]> = {}; for (const l of lista(fd, "precos", /\n/)) { const [m, e, s] = l.split(/[\s;|]+/), a = Number(e?.replace(",", ".")), b = Number(s?.replace(",", ".")); if (!m || !(a > 0) || !(b > 0)) throw new Error(`Preço inválido: “${l}”. Use: modelo entrada saída`); precos[m] = [a, b]; }
  const faltam = Object.values(tarefas).filter((t) => t.provedor !== "assistida" && !precos[t.modelo]).map((t) => t.modelo); if (faltam.length) throw new Error(`Informe o preço de: ${[...new Set(faltam)].join(", ")}`);
  const dia = num(fd, "limite_dia_usd", 0, 100_000), mes = num(fd, "limite_mes_usd", 0, 1_000_000); if (dia > mes) throw new Error("O limite do dia não pode passar do limite do mês");
  await salvarConfig("ia", { limite_dia_usd: dia, limite_mes_usd: mes, alerta_pct: num(fd, "alerta_pct", 10, 100), tarefas, precos }); await auditar(u, "configuração de IA alterada", "", { dia, mes, tarefas }); return "Configuração salva.";
});
export const salvarOperacao = acao("config", async (fd, u) => { await salvarConfig("operacao", { dias_itens: num(fd, "dias_itens", 7, 3650), dias_visitas: num(fd, "dias_visitas", 30, 730) }); await auditar(u, "retenção alterada"); return "Prazos salvos."; });

export const salvarAnuncio = acao("comercial", async (fd, u) => {
  const id = idOu(fd, "id"), inicio = quandoBr(txt(fd, "inicio")), fim = quandoBr(txt(fd, "fim")); if (+fim <= +inicio) throw new Error("O fim precisa ser depois do início");
  const img = idDe(fd, "imagem_id"); if (!(await sql`select 1 from imagens where id=${img} and autorizada`).length) throw new Error("Escolha uma imagem da biblioteca com uso autorizado");
  const v = { nome: txt(fd, "nome", 120), cliente: txt(fd, "cliente", 120), posicao: umDe(fd, "posicao", ["topo", "lateral", "materia", "rodape"] as const), imagem_id: img, destino: urlHttps(txt(fd, "destino", 1000), "destino"), inicio, fim, dispositivo: umDe(fd, "dispositivo", ["todos", "celular", "computador"] as const), categoria_id: idOu(fd, "categoria_id"), receita_centavos: Math.round(num(fd, "receita", 0, 1e8) * 100), ativo: lig(fd, "ativo") }; if (!v.nome || !v.cliente) throw new Error("Informe campanha e cliente");
  if (id) await sql`update anuncios set ${sql(v)} where id=${id}`; else await sql`insert into anuncios ${sql(v)}`; limparMemoria(); await auditar(u, "anúncio salvo", v.nome); return id ? "Anúncio salvo." : { ok: "Criado.", ir: "/admin/publicidade/" };
});
