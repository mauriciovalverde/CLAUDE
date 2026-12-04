// Testes das funções puras da Central de Disparos. Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { lerCSV, lerVCF, linhasParaContatos, normalizarTelefone, sugerirMapeamento, telefoneBonito } from "../src/lib/disparos-import.ts";
import { contarVariaveis, erroRetentavel, extrairErro, montarPayload, renderizarModelo, renderizarTexto, valorVariavel, type ItemFila } from "../supabase/functions/_shared/wa-core.ts";

test("telefone: mesmas regras do banco", () => {
  assert.equal(normalizarTelefone("(73) 99123-4567"), "5573991234567");
  assert.equal(normalizarTelefone("073 9 9123-4567"), "5573991234567");
  assert.equal(normalizarTelefone("+55 73 9123-4567"), "5573991234567");
  assert.equal(normalizarTelefone("73 3525-1234"), "557335251234");
  assert.equal(normalizarTelefone("+1 415 555 2671"), "14155552671");
  assert.equal(normalizarTelefone("123"), null);
  assert.equal(telefoneBonito("5573991234567"), "+55 (73) 99123-4567");
});

test("CSV com ponto e vírgula, aspas, BOM e mapeamento automático", () => {
  const linhas = lerCSV('﻿Nome;WhatsApp;Município;Tags;Autoriza?\r\n"Souza; Maria";(73) 99123-4567;Jequié;"evento, líder";Sim\r\n;;;\r\nJoão;71 98888-0000;Salvador;;não\r\n');
  assert.equal(linhas.length, 3);
  const mapa = sugerirMapeamento(linhas[0]);
  assert.deepEqual(mapa, { nome: 0, telefone: 1, cidade: 2, etiquetas: 3, consentimento: 4 });
  const c = linhasParaContatos(linhas, mapa);
  assert.equal(c[0].nome, "Souza; Maria");
  assert.equal(c[0].etiquetas, "evento, líder");
  assert.equal(c[1].consentimento, "não");
});

test("CSV com vírgula e quebra de linha dentro de aspas", () => {
  const l = lerCSV('nome,telefone\n"Ana\nPaula",73999990000\n');
  assert.deepEqual(l[1], ["Ana\nPaula", "73999990000"]);
});

test("VCF: vários cartões, prefere celular, endereço, categorias e quoted-printable", () => {
  const vcf = [
    "BEGIN:VCARD", "VERSION:3.0", "FN:Maria Souza", "TEL;TYPE=HOME:7335251234", "TEL;TYPE=CELL:+55 73 99123-4567",
    "ADR;TYPE=HOME:;Centro;Rua A\\, 10;Jequié;BA;45200-000;Brasil", "CATEGORIES:Evento,Líder", "END:VCARD",
    "BEGIN:VCARD", "VERSION:2.1", "N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Concei=C3=A7=C3=A3o;Jos=C3=A9;;;", "TEL;CELL:71988880000", "END:VCARD",
    "BEGIN:VCARD", "FN:Sem telefone", "END:VCARD",
  ].join("\r\n");
  const c = lerVCF(vcf);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0], { nome: "Maria Souza", telefone: "+55 73 99123-4567", cidade: "Jequié", bairro: "Centro", uf: "BA", etiquetas: "Evento, Líder" });
  assert.equal(c[1].nome, "José Conceição");
});

const item = (over: Partial<ItemFila> = {}): ItemFila => ({
  id: "1", telefone: "5573991234567", contato: { nome: "maria  souza", cidade: "Jequié" },
  campanha: { tipo: "modelo", texto: null, variaveis: [], midia_tipo: "nenhuma", midia_url: null, midia_nome: null },
  modelo: { nome_meta: "convite_evento", idioma: "pt_BR", corpo: "Olá {{1}}! Evento em {{2}}.", variaveis: ["primeiro_nome", "cidade"], cabecalho_tipo: "nenhum", cabecalho_texto: null },
  ...over,
});

test("variáveis e prévia", () => {
  assert.equal(contarVariaveis("Oi {{1}}, {{ 3 }}"), 3);
  assert.equal(renderizarModelo("Olá {{1}}! Evento em {{2}}.", ["primeiro_nome", "cidade"], { nome: "maria souza", cidade: "Jequié" }), "Olá Maria! Evento em Jequié.");
  assert.equal(valorVariavel("cidade", { nome: "X" }), "sua cidade");
  assert.equal(valorVariavel("fixo:Sábado\n9h", {}), "Sábado 9h");
  assert.equal(renderizarTexto("Oi {primeiro_nome} de {cidade}", { nome: "Ana", cidade: "Salvador" }), "Oi Ana de Salvador");
});

test("payload de modelo (Cloud API)", () => {
  const p = montarPayload(item()) as any;
  assert.equal(p.messaging_product, "whatsapp");
  assert.equal(p.type, "template");
  assert.equal(p.template.name, "convite_evento");
  assert.deepEqual(p.template.language, { code: "pt_BR" });
  assert.deepEqual(p.template.components, [{ type: "body", parameters: [{ type: "text", text: "Maria" }, { type: "text", text: "Jequié" }] }]);
});

test("payload de modelo com imagem no cabeçalho exige anexo", () => {
  const m = { ...item().modelo!, cabecalho_tipo: "imagem" };
  assert.throws(() => montarPayload(item({ modelo: m })));
  const p = montarPayload(item({ modelo: m, campanha: { ...item().campanha, midia_tipo: "imagem", midia_url: "https://x/y.jpg" } })) as any;
  assert.deepEqual(p.template.components[0], { type: "header", parameters: [{ type: "image", image: { link: "https://x/y.jpg" } }] });
});

test("payload de texto livre e documento", () => {
  const t = montarPayload(item({ modelo: null, campanha: { tipo: "texto", texto: "Oi {primeiro_nome}", variaveis: null, midia_tipo: "nenhuma", midia_url: null, midia_nome: null } })) as any;
  assert.deepEqual(t.text, { body: "Oi Maria", preview_url: true });
  const d = montarPayload(item({ modelo: null, campanha: { tipo: "texto", texto: "Segue", variaveis: null, midia_tipo: "documento", midia_url: "https://x/a.pdf", midia_nome: "a.pdf" } })) as any;
  assert.deepEqual(d.document, { link: "https://x/a.pdf", filename: "a.pdf", caption: "Segue" });
});

test("erros da Graph API", () => {
  assert.deepEqual(extrairErro({ error: { code: 131026, message: "Message undeliverable", error_data: { details: "x" } } }, 400), { codigo: 131026, titulo: "Message undeliverable — x" });
  assert.equal(erroRetentavel(130429), true);
  assert.equal(erroRetentavel(131026), false);
  assert.equal(erroRetentavel(-1), false);
});
