// Leitura de arquivos de contatos (CSV, VCF e linhas vindas do Excel) — funções puras, testadas em tests/disparos.test.ts.

export type LinhaContato = {
  nome?: string; telefone?: string; cidade?: string; bairro?: string; uf?: string;
  categoria?: string; etiquetas?: string; origem?: string; consentimento?: string;
};
export type CampoImport = keyof LinhaContato;

export const CAMPOS_IMPORT: { k: CampoImport; l: string }[] = [
  { k: "nome", l: "Nome" }, { k: "telefone", l: "Telefone (com DDD)" }, { k: "cidade", l: "Cidade" }, { k: "bairro", l: "Bairro" },
  { k: "uf", l: "UF" }, { k: "categoria", l: "Categoria" }, { k: "etiquetas", l: "Etiquetas" }, { k: "origem", l: "Origem" },
  { k: "consentimento", l: "Autorizou receber? (sim/não)" },
];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const SINONIMOS: [CampoImport, RegExp][] = [
  ["telefone", /^(telefone|tel|fone|celular|cel|whats ?app|whats|wpp|zap|numero|n[uú]mero|phone|mobile|contato telefonico)/],
  ["nome", /^(nome|name|contato|nome completo|full name|cliente|participante)/],
  ["cidade", /^(cidade|municipio|city|localidade)/],
  ["bairro", /^(bairro|distrito|neighborhood|regiao)/],
  ["uf", /^(uf|estado|state)$/],
  ["categoria", /^(categoria|category|tipo|segmento|grupo)/],
  ["etiquetas", /^(etiquetas?|tags?|marcadores?|rotulos?)/],
  ["origem", /^(origem|fonte|source|evento|captacao)/],
  ["consentimento", /^(consentimento|autoriz|aceit|opt ?in|lgpd|permite|aceita receber)/],
];

/** Sugere qual coluna do arquivo corresponde a cada campo, pelo título. */
export function sugerirMapeamento(cabecalho: string[]): Partial<Record<CampoImport, number>> {
  const m: Partial<Record<CampoImport, number>> = {};
  cabecalho.forEach((h, i) => {
    const t = semAcento(String(h ?? ""));
    for (const [campo, re] of SINONIMOS) {
      if (m[campo] === undefined && re.test(t)) { m[campo] = i; break; }
    }
  });
  return m;
}

/** Transforma linhas (com cabeçalho na primeira) em contatos usando o mapeamento escolhido. Ignora linhas sem telefone. */
export function linhasParaContatos(linhas: unknown[][], mapa: Partial<Record<CampoImport, number>>): LinhaContato[] {
  const out: LinhaContato[] = [];
  for (const l of linhas.slice(1)) {
    const c: LinhaContato = {};
    for (const [campo, idx] of Object.entries(mapa) as [CampoImport, number | undefined][]) {
      if (idx === undefined || idx < 0) continue;
      const v = l[idx];
      const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
      if (s) c[campo] = s;
    }
    if (c.telefone || c.nome) out.push(c);
  }
  return out;
}

/** CSV com separador detectado (; , ou tab), aspas e quebras de linha dentro de aspas. Remove BOM. */
export function lerCSV(texto: string): string[][] {
  const t = texto.replace(/^﻿/, "");
  const primeira = t.split(/\r?\n/, 1)[0] ?? "";
  const conta = (ch: string) => primeira.split(ch).length - 1;
  const sep = [";", ",", "\t"].sort((a, b) => conta(b) - conta(a))[0];
  const linhas: string[][] = [];
  let campo = "", linha: string[] = [], aspas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; }
      else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some((x) => x.trim() !== "")) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo);
  if (linha.some((x) => x.trim() !== "")) linhas.push(linha);
  return linhas;
}

function decodQP(s: string): string {
  const bytes: number[] = [];
  const t = s.replace(/=\r?\n/g, "");
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(t[i]));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
const desescapar = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

/** Arquivo .vcf (agenda do celular). Um contato por cartão; prefere o telefone marcado como celular. */
export function lerVCF(texto: string): LinhaContato[] {
  // linhas dobradas (continuação começa com espaço) e quebras "soft" do quoted-printable
  const t = texto.replace(/\r\n/g, "\n").replace(/=\n/g, "").replace(/\n[ \t]/g, "");
  const out: LinhaContato[] = [];
  for (const bloco of t.split(/BEGIN:VCARD/i).slice(1)) {
    const corpo = bloco.split(/END:VCARD/i)[0];
    let nome = "", nomeN = "", cidade = "", uf = "", bairro = "", etiquetas = "";
    const tels: { v: string; cel: boolean }[] = [];
    for (const raw of corpo.split("\n")) {
      const i = raw.indexOf(":");
      if (i < 0) continue;
      const chave = raw.slice(0, i).toUpperCase();
      let valor = raw.slice(i + 1);
      if (/ENCODING=QUOTED-PRINTABLE/.test(chave)) valor = decodQP(valor);
      const prop = chave.split(";")[0].replace(/^ITEM\d+\./, "");
      if (prop === "FN") nome = desescapar(valor);
      else if (prop === "N") nomeN = valor.split(";").slice(0, 3).reverse().filter(Boolean).map(desescapar).join(" ").replace(/\s+/g, " ").trim();
      else if (prop === "TEL") tels.push({ v: valor.replace(/^tel:/i, "").trim(), cel: /CELL|MOBILE|WHATSAPP/.test(chave) });
      else if (prop === "ADR") {
        const p = valor.split(";").map(desescapar);   // caixa postal; complemento; rua; cidade; estado; CEP; país
        bairro = bairro || p[1] || ""; cidade = cidade || p[3] || ""; uf = uf || (p[4] && p[4].length === 2 ? p[4].toUpperCase() : "");
      } else if (prop === "CATEGORIES") etiquetas = valor.split(",").map(desescapar).filter(Boolean).join(", ");
    }
    const tel = (tels.find((x) => x.cel) ?? tels[0])?.v;
    if (!tel) continue;
    const c: LinhaContato = { nome: nome || nomeN || undefined, telefone: tel };
    if (cidade) c.cidade = cidade;
    if (bairro) c.bairro = bairro;
    if (uf) c.uf = uf;
    if (etiquetas) c.etiquetas = etiquetas;
    out.push(c);
  }
  return out;
}

/** Mesmo critério do banco (wa_normalizar_telefone): só para avisar na prévia quais linhas serão recusadas. */
export function normalizarTelefone(t: string): string | null {
  let d = String(t ?? "").replace(/\D/g, "");
  const mais = String(t ?? "").trim().startsWith("+");
  if (d.startsWith("00")) d = d.slice(2);
  else if (mais) {
    if (d.startsWith("55") && d.length === 12 && "6789".includes(d[4])) d = d.slice(0, 4) + "9" + d.slice(4);
    return d.length >= 8 && d.length <= 15 && d[0] !== "0" && (!d.startsWith("55") || d.length === 12 || d.length === 13) ? d : null;
  }
  if (d.length === 10 || d.length === 11) d = d.replace(/^0+/, "");
  if ((d.length === 11 || d.length === 12) && d[0] === "0") d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (d.startsWith("55") && d.length === 12 && "6789".includes(d[4])) d = d.slice(0, 4) + "9" + d.slice(4);
  if (d.startsWith("55")) return (d.length === 12 || d.length === 13) && d[2] !== "0" ? d : null;
  return d.length >= 8 && d.length <= 15 && d[0] !== "0" ? d : null;
}

/** Exibição: 5573991234567 → +55 (73) 99123-4567 */
export function telefoneBonito(t: string | null | undefined): string {
  const d = String(t ?? "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4), n = d.slice(4);
    return `+55 (${ddd}) ${n.length === 9 ? `${n.slice(0, 5)}-${n.slice(5)}` : `${n.slice(0, 4)}-${n.slice(4)}`}`;
  }
  return d ? `+${d}` : "—";
}
