// Lógica pura da Central de Disparos (sem dependências): usada pelo app (prévia) e pelas Edge Functions (envio).
// Formato das mensagens conforme a WhatsApp Business Platform – Cloud API (/{phone_number_id}/messages).

export type ContatoMsg = { nome?: string | null; cidade?: string | null; bairro?: string | null; categoria?: string | null; uf?: string | null };

export const CAMPOS_VARIAVEIS: { v: string; l: string; exemplo: string }[] = [
  { v: "primeiro_nome", l: "Primeiro nome", exemplo: "Maria" },
  { v: "nome", l: "Nome completo", exemplo: "Maria Souza" },
  { v: "cidade", l: "Cidade", exemplo: "Jequié" },
  { v: "bairro", l: "Bairro", exemplo: "Centro" },
  { v: "categoria", l: "Categoria", exemplo: "Liderança" },
];

const FALLBACK: Record<string, string> = { primeiro_nome: "tudo bem", nome: "tudo bem", cidade: "sua cidade", bairro: "seu bairro", categoria: "-" };

const capitalizar = (s: string) => s.toLowerCase().replace(/(^|\s|-)(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());

/** Valor de uma variável para um contato. "fixo:texto" devolve o texto fixo. Nunca devolve vazio (a Meta recusa parâmetro vazio). */
export function valorVariavel(campo: string, c: ContatoMsg): string {
  if (campo.startsWith("fixo:")) return limparParametro(campo.slice(5)) || "-";
  let v = "";
  if (campo === "primeiro_nome") v = capitalizar(String(c.nome ?? "").trim().split(/\s+/)[0] ?? "");
  else if (campo === "nome") v = String(c.nome ?? "").trim();
  else if (campo === "cidade" || campo === "bairro" || campo === "categoria" || campo === "uf") v = String(c[campo] ?? "").trim();
  return limparParametro(v) || FALLBACK[campo] || "-";
}

/** A Cloud API não aceita quebra de linha, tab nem mais de 4 espaços seguidos dentro de um parâmetro. */
export function limparParametro(s: string): string {
  return s.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 1000);
}

/** Maior índice {{n}} usado no texto do modelo. */
export function contarVariaveis(corpo: string): number {
  let max = 0;
  for (const m of corpo.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** Texto final de um modelo ({{1}}, {{2}}...) para um contato. */
export function renderizarModelo(corpo: string, variaveis: string[], c: ContatoMsg): string {
  return corpo.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => valorVariavel(variaveis[Number(n) - 1] ?? "primeiro_nome", c));
}

/** Texto livre com marcadores {nome}, {primeiro_nome}, {cidade}, {bairro}, {categoria}. */
export function renderizarTexto(texto: string, c: ContatoMsg): string {
  return texto.replace(/\{(primeiro_nome|nome|cidade|bairro|categoria)\}/g, (_m, campo: string) => valorVariavel(campo, c));
}

export type ItemFila = {
  id: string; telefone: string; contato: ContatoMsg;
  campanha: { tipo: "modelo" | "texto"; texto: string | null; variaveis: string[] | null; midia_tipo: string; midia_url: string | null; midia_nome: string | null };
  modelo: { nome_meta: string; idioma: string; corpo: string; variaveis: string[] | null; cabecalho_tipo: string; cabecalho_texto: string | null } | null;
};

const MIDIA: Record<string, "image" | "video" | "document"> = { imagem: "image", video: "video", documento: "document" };

/** Corpo JSON da chamada POST /{phone_number_id}/messages para um destinatário. */
export function montarPayload(item: ItemFila): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: item.telefone };
  const k = item.campanha;
  const midia = MIDIA[k.midia_tipo] && k.midia_url ? MIDIA[k.midia_tipo] : null;
  const objMidia = (tipo: string) => (tipo === "document" ? { link: k.midia_url, filename: k.midia_nome || "documento.pdf" } : { link: k.midia_url });

  if (k.tipo === "texto" || !item.modelo) {
    const texto = renderizarTexto(k.texto ?? "", item.contato);
    if (midia) return { ...base, type: midia, [midia]: { ...objMidia(midia), ...(midia !== "video" || texto ? { caption: texto.slice(0, 1024) } : {}) } };
    return { ...base, type: "text", text: { body: texto.slice(0, 4096), preview_url: true } };
  }

  const m = item.modelo;
  const vars = k.variaveis && k.variaveis.length ? k.variaveis : m.variaveis ?? [];
  const components: Record<string, unknown>[] = [];
  const tipoCab = MIDIA[m.cabecalho_tipo];
  if (tipoCab) {
    if (!k.midia_url) throw new Error("Modelo com cabeçalho de mídia exige anexo na campanha.");
    components.push({ type: "header", parameters: [{ type: tipoCab, [tipoCab]: objMidia(tipoCab) }] });
  } else if (m.cabecalho_tipo === "texto" && m.cabecalho_texto && /\{\{\s*1\s*\}\}/.test(m.cabecalho_texto)) {
    components.push({ type: "header", parameters: [{ type: "text", text: valorVariavel(vars[0] ?? "primeiro_nome", item.contato) }] });
  }
  const n = contarVariaveis(m.corpo);
  if (n > 0) {
    components.push({ type: "body", parameters: Array.from({ length: n }, (_v, i) => ({ type: "text", text: valorVariavel(vars[i] ?? "primeiro_nome", item.contato) })) });
  }
  return { ...base, type: "template", template: { name: m.nome_meta, language: { code: m.idioma || "pt_BR" }, ...(components.length ? { components } : {}) } };
}

/** Código e descrição do erro devolvido pela Graph API. */
export function extrairErro(resp: unknown, http: number): { codigo: number; titulo: string } {
  const e = (resp as { error?: { code?: number; message?: string; error_data?: { details?: string }; error_user_msg?: string } })?.error;
  if (!e) return { codigo: http >= 500 ? http : 0, titulo: `Erro HTTP ${http}` };
  const det = e.error_data?.details || e.error_user_msg || "";
  return { codigo: Number(e.code ?? http), titulo: `${e.message ?? "Erro"}${det && det !== e.message ? ` — ${det}` : ""}`.slice(0, 300) };
}

/** Erros temporários (instabilidade/limite) que valem nova tentativa. Espelha public.wa_erro_retentavel no banco. */
export function erroRetentavel(codigo: number): boolean {
  return [1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056, 133004].includes(codigo) || (codigo >= 500 && codigo <= 599);
}

/** Descrição em português dos erros mais comuns da Cloud API (para o relatório). */
export const ERROS_CONHECIDOS: Record<number, string> = {
  [-1]: "Envio interrompido sem resposta da API (não repetido para evitar duplicidade)",
  131026: "Mensagem não entregue (número sem WhatsApp ou aplicativo desatualizado)",
  131047: "Fora da janela de 24 h: é preciso usar um modelo aprovado",
  131050: "A pessoa optou por não receber mensagens de marketing desta empresa",
  131049: "A Meta limitou mensagens de marketing para esta pessoa (tente mais tarde)",
  130429: "Limite de envio por segundo atingido (nova tentativa automática)",
  131056: "Muitas mensagens para o mesmo número em pouco tempo (nova tentativa automática)",
  132000: "Quantidade de variáveis diferente da do modelo aprovado",
  132001: "Modelo não existe ou não foi aprovado neste idioma",
  132015: "Modelo pausado pela Meta por baixa qualidade",
  132016: "Modelo desativado pela Meta",
  131008: "Parâmetro obrigatório ausente",
  131051: "Tipo de mensagem não suportado",
  131016: "Serviço do WhatsApp indisponível no momento (nova tentativa automática)",
  131000: "Erro genérico da Meta (nova tentativa automática)",
  190: "Token de acesso inválido ou expirado",
  100: "Parâmetro inválido na chamada",
  368: "Conta temporariamente bloqueada por violação de política",
};

