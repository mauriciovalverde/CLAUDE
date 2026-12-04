import { useEffect, useState } from "react";
import { Copy, FileText, Pencil, Plus, RefreshCw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Card, Carregando, Chip, Modal, Vazio, inputCls, textareaCls } from "@/components/app/kit";
import { fDataHora } from "@/lib/br";
import { CATEGORIA_MODELO, STATUS_MODELO, db, waApi, type Contato, type Modelo } from "@/lib/disparos";
import { CAMPOS_VARIAVEIS, contarVariaveis, renderizarModelo } from "../../../supabase/functions/_shared/wa-core.ts";
import { BolhaWhatsApp, useCentral } from "./ui";

const EXEMPLO_CONTATO = { nome: "Maria Souza", cidade: "Jequié", bairro: "Centro", categoria: "Liderança" };
export const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);

export function Modelos() {
  const { nivel, conectado } = useCentral();
  const [lista, setLista] = useState<Modelo[] | null>(null);
  const [editando, setEditando] = useState<Partial<Modelo> | null>(null);
  const [testando, setTestando] = useState<Modelo | null>(null);
  const [sinc, setSinc] = useState(false);
  const carregar = () => db.from("wa_modelos").select("*").order("atualizado_em", { ascending: false }).then(({ data }: any) => setLista(data ?? []));
  useEffect(() => { carregar(); }, []);

  async function sincronizar() {
    setSinc(true);
    const r = await waApi("sincronizar_modelos");
    setSinc(false);
    if (r.erro || r.ok === false) return toast.error(r.erro ?? "Falha ao sincronizar.");
    toast.success(`${r.modelos_na_meta} modelo(s) na Meta; situação atualizada.`); carregar();
  }
  async function enviar(m: Modelo) {
    if (!confirm(`Enviar "${m.nome}" para aprovação da Meta? Depois de enviado, o texto não pode ser alterado.`)) return;
    const r = await waApi("enviar_modelo", { id: m.id });
    if (r.erro || r.ok === false) return toast.error(r.erro ?? "A Meta recusou o envio.");
    toast.success(`Enviado. Situação na Meta: ${r.status ?? "em análise"}.`); carregar();
  }
  async function excluir(m: Modelo) {
    if (!confirm(`Excluir o modelo "${m.nome}" do AMPARO? (Na Meta ele continua existindo.)`)) return;
    const { error } = await db.from("wa_modelos").delete().eq("id", m.id);
    error ? toast.error(error.code === "23503" ? "Este modelo foi usado em campanhas e não pode ser excluído." : error.message) : carregar();
  }
  const duplicar = (m: Modelo) => setEditando({ ...m, id: undefined, nome: `${m.nome} (nova versão)`, nome_meta: m.nome_meta ? `${m.nome_meta}_v2` : null, status_meta: "rascunho" });

  return (
    <div className="flex flex-col gap-4">
      <Aviso>
        Para iniciar uma conversa (mensagem em massa), o WhatsApp exige um <b>modelo aprovado pela Meta</b>. Crie o modelo aqui e envie para aprovação,
        ou crie no Gerenciador do WhatsApp e use “Sincronizar com a Meta”. Texto livre só pode ir para quem escreveu para o AMPARO nas últimas 24 horas.
      </Aviso>
      <div className="flex flex-wrap gap-2">
        {nivel >= 2 && <Btn onClick={() => setEditando({ idioma: "pt_BR", categoria: "MARKETING", cabecalho_tipo: "nenhum", corpo: "", variaveis: [], botoes: [], exemplos: [] })}><Plus className="h-5 w-5" /> Novo modelo</Btn>}
        {nivel >= 2 && <Btn v="soft" onClick={sincronizar} disabled={sinc}><RefreshCw className={sinc ? "h-5 w-5 animate-spin" : "h-5 w-5"} /> Sincronizar com a Meta</Btn>}
      </div>
      {!lista ? <Carregando /> : lista.length === 0 ? <Vazio icon={FileText} titulo="Nenhum modelo ainda" texto="Crie um modelo de mensagem para usar nas campanhas." /> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {lista.map((m) => (
            <Card key={m.id} className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center gap-2"><b className="font-display">{m.nome}</b><Chip tom={STATUS_MODELO[m.status_meta].tom}>{STATUS_MODELO[m.status_meta].l}</Chip><Chip tom="navy">{CATEGORIA_MODELO[m.categoria]}</Chip></div>
              <p className="text-xs text-muted-foreground">{m.nome_meta ? `Nome técnico: ${m.nome_meta} · ${m.idioma}` : "Sem nome técnico"}{m.sincronizado_em ? ` · verificado em ${fDataHora(m.sincronizado_em)}` : ""}</p>
              {m.motivo_meta && <p className="text-sm text-emergency">Motivo da Meta: {m.motivo_meta}</p>}
              <BolhaWhatsApp cabecalho={m.cabecalho_tipo === "texto" ? m.cabecalho_texto : null} texto={renderizarModelo(m.corpo, m.variaveis, EXEMPLO_CONTATO)} rodape={m.rodape} botoes={(m.botoes ?? []).map((b) => b.texto)} midia={{ tipo: m.cabecalho_tipo }} />
              <div className="flex flex-wrap gap-1.5">
                {nivel >= 2 && m.status_meta === "rascunho" && <Btn className="min-h-10 px-3 text-sm" onClick={() => enviar(m)} disabled={!conectado} title={conectado ? "" : "Teste a conexão primeiro"}><Send className="h-4 w-4" /> Enviar para aprovação</Btn>}
                {nivel >= 3 && m.status_meta === "aprovado" && <Btn v="soft" className="min-h-10 px-3 text-sm" onClick={() => setTestando(m)} disabled={!conectado}>Enviar teste</Btn>}
                {nivel >= 2 && <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => (["rascunho", "rejeitado"].includes(m.status_meta) ? setEditando(m) : duplicar(m))}><Pencil className="h-4 w-4" /> {["rascunho", "rejeitado"].includes(m.status_meta) ? "Editar" : "Nova versão"}</Btn>}
                {nivel >= 2 && <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => duplicar(m)} aria-label="Duplicar"><Copy className="h-4 w-4" /></Btn>}
                {nivel >= 2 && <Btn v="ghost" className="min-h-10 px-3 text-sm text-emergency" onClick={() => excluir(m)} aria-label="Excluir"><Trash2 className="h-4 w-4" /></Btn>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editando && <ModeloForm m={editando} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); carregar(); }} />}
      {testando && <TesteEnvio m={testando} onFechar={() => setTestando(null)} />}
    </div>
  );
}

export function ModeloForm({ m, onFechar, onSalvo }: { m: Partial<Modelo>; onFechar: () => void; onSalvo: (id: string) => void }) {
  const [f, setF] = useState({
    nome: m.nome ?? "", nome_meta: m.nome_meta ?? "", idioma: m.idioma ?? "pt_BR", categoria: m.categoria ?? "MARKETING", cabecalho_tipo: m.cabecalho_tipo ?? "nenhum",
    cabecalho_texto: m.cabecalho_texto ?? "", corpo: m.corpo ?? "", rodape: m.rodape ?? "", variaveis: m.variaveis ?? [], botoes: m.botoes ?? [], exemplos: m.exemplos ?? [],
  });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const n = contarVariaveis(f.corpo);
  const vars = Array.from({ length: n }, (_v, i) => f.variaveis[i] ?? "primeiro_nome");
  function inserir(campo: string) {
    const prox = n + 1;
    set({ corpo: `${f.corpo}{{${prox}}}`, variaveis: [...vars, campo] });
  }
  async function salvar() {
    if (f.nome.trim().length < 2) return toast.error("Dê um nome ao modelo.");
    if (!f.corpo.trim()) return toast.error("Escreva o texto.");
    if (f.nome_meta && !/^[a-z0-9_]+$/.test(f.nome_meta)) return toast.error("Nome técnico: só letras minúsculas, números e _.");
    const faltando = Array.from({ length: n }, (_v, i) => i + 1).filter((i) => !new RegExp(`\\{\\{\\s*${i}\\s*\\}\\}`).test(f.corpo));
    if (faltando.length) return toast.error(`As variáveis precisam ser em sequência: falta {{${faltando[0]}}}.`);
    const dados = { ...f, nome: f.nome.trim(), nome_meta: f.nome_meta || null, cabecalho_texto: f.cabecalho_tipo === "texto" ? f.cabecalho_texto || null : null, rodape: f.rodape || null, variaveis: vars };
    const q = m.id ? db.from("wa_modelos").update(dados).eq("id", m.id).select("id").single() : db.from("wa_modelos").insert(dados).select("id").single();
    const { data, error } = await q;
    if (error) return toast.error(error.code === "23505" ? "Já existe um modelo com esse nome técnico e idioma." : error.message);
    toast.success("Modelo salvo."); onSalvo(data.id);
  }
  return (
    <Modal titulo={m.id ? "Editar modelo" : "Novo modelo de mensagem"} onFechar={onFechar} largura="max-w-4xl">
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="m-n" label="Nome interno" obrigatorio><input id="m-n" className={inputCls} value={f.nome} onChange={(e) => set({ nome: e.target.value, nome_meta: !m.id && (!f.nome_meta || f.nome_meta === slug(f.nome)) ? slug(e.target.value) : f.nome_meta })} /></Campo>
            <Campo id="m-t" label="Nome técnico na Meta" dica="minúsculas, números e _"><input id="m-t" className={inputCls} value={f.nome_meta} onChange={(e) => set({ nome_meta: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} /></Campo>
            <Campo id="m-c" label="Categoria" obrigatorio dica="Marketing: convites e divulgação. Utilidade: avisos sobre algo que a pessoa já pediu.">
              <select id="m-c" className={inputCls} value={f.categoria} onChange={(e) => set({ categoria: e.target.value as Modelo["categoria"] })}>
                <option value="MARKETING">Marketing</option><option value="UTILITY">Utilidade</option>
              </select>
            </Campo>
            <Campo id="m-i" label="Idioma" obrigatorio><select id="m-i" className={inputCls} value={f.idioma} onChange={(e) => set({ idioma: e.target.value })}><option value="pt_BR">Português (Brasil)</option><option value="es">Espanhol</option><option value="en_US">Inglês (EUA)</option></select></Campo>
            <Campo id="m-h" label="Cabeçalho">
              <select id="m-h" className={inputCls} value={f.cabecalho_tipo} onChange={(e) => set({ cabecalho_tipo: e.target.value as Modelo["cabecalho_tipo"] })}>
                <option value="nenhum">Nenhum</option><option value="texto">Texto</option><option value="imagem">Imagem</option><option value="video">Vídeo</option><option value="documento">Documento (PDF)</option>
              </select>
            </Campo>
            {f.cabecalho_tipo === "texto" && <Campo id="m-ht" label="Texto do cabeçalho"><input id="m-ht" className={inputCls} maxLength={60} value={f.cabecalho_texto} onChange={(e) => set({ cabecalho_texto: e.target.value })} /></Campo>}
          </div>
          {["imagem", "video", "documento"].includes(f.cabecalho_tipo) && <Aviso tom="amber">Modelos com mídia no cabeçalho precisam de um arquivo de exemplo enviado à Meta: crie-o no Gerenciador do WhatsApp e sincronize. O arquivo de cada campanha é escolhido na hora do envio.</Aviso>}
          <Campo id="m-b" label="Texto da mensagem" obrigatorio dica={`${f.corpo.length}/1024 · use os botões para inserir variáveis personalizadas`}>
            <textarea id="m-b" className={textareaCls} rows={7} maxLength={1024} value={f.corpo} onChange={(e) => set({ corpo: e.target.value })} placeholder="Olá {{1}}! O AMPARO convida você para..." />
          </Campo>
          <div className="flex flex-wrap gap-2">{CAMPOS_VARIAVEIS.map((c) => <button key={c.v} type="button" className="tap rounded-full border border-border bg-card px-3 text-sm font-semibold" onClick={() => inserir(c.v)}>+ {c.l}</button>)}</div>
          {n > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {vars.map((v, i) => (
                <label key={i} className="flex flex-col gap-1 text-sm font-semibold text-navy">{`{{${i + 1}}}`} =
                  <select className={inputCls} value={v.startsWith("fixo:") ? "fixo" : v} onChange={(e) => { const nv = [...vars]; nv[i] = e.target.value === "fixo" ? "fixo:" : e.target.value; set({ variaveis: nv }); }}>
                    {CAMPOS_VARIAVEIS.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}<option value="fixo">Texto fixo…</option>
                  </select>
                  {v.startsWith("fixo:") && <input className={inputCls} value={v.slice(5)} onChange={(e) => { const nv = [...vars]; nv[i] = `fixo:${e.target.value}`; set({ variaveis: nv }); }} placeholder="Ex.: sábado, 9h" />}
                </label>
              ))}
            </div>
          )}
          <Campo id="m-r" label="Rodapé" dica="Ex.: Responda SAIR para não receber mais mensagens"><input id="m-r" className={inputCls} maxLength={60} value={f.rodape} onChange={(e) => set({ rodape: e.target.value })} /></Campo>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-navy">Botões (até 3)</legend>
            {f.botoes.map((b, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <select className={`${inputCls} w-40`} value={b.tipo} onChange={(e) => { const nb = [...f.botoes]; nb[i] = { ...b, tipo: e.target.value as "resposta" | "url" }; set({ botoes: nb }); }} aria-label="Tipo do botão"><option value="resposta">Resposta rápida</option><option value="url">Abrir site</option></select>
                <input className={`${inputCls} min-w-0 flex-1`} maxLength={25} value={b.texto} onChange={(e) => { const nb = [...f.botoes]; nb[i] = { ...b, texto: e.target.value }; set({ botoes: nb }); }} placeholder="Texto do botão" aria-label="Texto do botão" />
                {b.tipo === "url" && <input className={`${inputCls} min-w-0 flex-1`} value={b.url ?? ""} onChange={(e) => { const nb = [...f.botoes]; nb[i] = { ...b, url: e.target.value }; set({ botoes: nb }); }} placeholder="https://" aria-label="Endereço" />}
                <Btn v="ghost" onClick={() => set({ botoes: f.botoes.filter((_x, j) => j !== i) })} aria-label="Remover botão"><Trash2 className="h-4 w-4" /></Btn>
              </div>
            ))}
            {f.botoes.length < 3 && <Btn v="outline" className="self-start" onClick={() => set({ botoes: [...f.botoes, { tipo: "resposta", texto: "" }] })}><Plus className="h-4 w-4" /> Botão</Btn>}
          </fieldset>
          <div className="flex gap-2"><Btn onClick={salvar}>Salvar modelo</Btn><Btn v="ghost" onClick={onFechar}>Cancelar</Btn></div>
        </div>
        <div className="flex flex-col gap-2">
          <b className="text-sm">Prévia (contato de exemplo)</b>
          <BolhaWhatsApp cabecalho={f.cabecalho_tipo === "texto" ? f.cabecalho_texto : null} texto={renderizarModelo(f.corpo, vars, EXEMPLO_CONTATO)} rodape={f.rodape} botoes={f.botoes.map((b) => b.texto).filter(Boolean)} midia={{ tipo: f.cabecalho_tipo }} />
        </div>
      </div>
    </Modal>
  );
}

function TesteEnvio({ m, onFechar }: { m: Modelo; onFechar: () => void }) {
  const [busca, setBusca] = useState("");
  const [lista, setLista] = useState<Contato[]>([]);
  const [url, setUrl] = useState("");
  useEffect(() => {
    const t = setTimeout(() => db.rpc("wa_listar_contatos", { _f: { busca, somente_elegiveis: true }, _limite: 8, _offset: 0, _ordem: "nome" }).then(({ data }: any) => setLista(data?.linhas ?? [])), 250);
    return () => clearTimeout(t);
  }, [busca]);
  const precisaMidia = ["imagem", "video", "documento"].includes(m.cabecalho_tipo);
  async function enviar(c: Contato) {
    if (precisaMidia && !/^https:\/\//.test(url)) return toast.error("Informe o link https do arquivo do cabeçalho.");
    const r = await waApi("teste_envio", { modelo_id: m.id, contato_id: c.id, midia_tipo: m.cabecalho_tipo === "nenhum" ? "nenhuma" : m.cabecalho_tipo, midia_url: url || null });
    r.ok ? toast.success(`Teste enviado para ${c.nome}. Confira no WhatsApp.`) : toast.error(r.erro ?? "Falha no envio.");
  }
  return (
    <Modal titulo={`Enviar teste: ${m.nome}`} onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">O teste só vai para contatos com autorização registrada (ex.: o seu próprio número cadastrado como contato).</p>
        {precisaMidia && <Campo id="t-u" label="Link do arquivo do cabeçalho" obrigatorio><input id="t-u" className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." /></Campo>}
        <input className={inputCls} placeholder="Procurar contato autorizado" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Procurar contato" />
        <ul className="flex flex-col gap-1">{lista.map((c) => <li key={c.id}><button className="flex min-h-12 w-full items-center justify-between rounded-xl px-3 text-left hover:bg-muted" onClick={() => enviar(c)}><span>{c.nome}</span><Send className="h-4 w-4 text-primary" /></button></li>)}</ul>
      </div>
    </Modal>
  );
}
