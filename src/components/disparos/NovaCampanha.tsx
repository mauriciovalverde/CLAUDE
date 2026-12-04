import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Check, Paperclip, Plus, Save, Search, Send, ShieldCheck, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Card, Carregando, Chip, inputCls, textareaCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import {
  CATEGORIA_MODELO, FUSOS, STATUS_MODELO, db, fDataHoraFuso, fMoeda, filtrosAtivos, isoParaLocal, localParaISO, rpc, selecaoVazia, waApi,
  type Campanha, type Contato, type Modelo, type Selecao,
} from "@/lib/disparos";
import { telefoneBonito } from "@/lib/disparos-import";
import { CAMPOS_VARIAVEIS, contarVariaveis, renderizarModelo, renderizarTexto } from "../../../supabase/functions/_shared/wa-core.ts";
import { CHAVE_SELECAO, useOpcoes } from "./Contatos";
import { FiltrosPainel } from "./FiltrosPainel";
import { ModeloForm } from "./Modelos";
import { BolhaWhatsApp, Marca, useCentral } from "./ui";

const PASSOS = ["Nome", "Destinatários", "Mensagem", "Anexo", "Prévia", "Envio", "Confirmar"];
type Contagem = { selecionados: number; unicos: number; elegiveis: number; bloqueados: number; motivos: Record<string, number> };
const LIMITE_MIDIA: Record<string, { mb: number; tipos: string; rotulo: string }> = {
  imagem: { mb: 5, tipos: "image/jpeg,image/png", rotulo: "JPG ou PNG até 5 MB" },
  video: { mb: 16, tipos: "video/mp4,video/3gpp", rotulo: "MP4 até 16 MB" },
  documento: { mb: 16, tipos: "application/pdf", rotulo: "PDF até 16 MB" },
};

export function NovaCampanha({ campanhaId }: { campanhaId?: string }) {
  const { nivel, conectado, fuso: fusoPadrao, moeda, precos, ir } = useCentral();
  const opcoes = useOpcoes();
  const [passo, setPasso] = useState(0);
  const [id, setId] = useState<string | undefined>(campanhaId);
  const [carregando, setCarregando] = useState(!!campanhaId);
  const [k, setK] = useState({
    nome: "", tipo: "modelo" as Campanha["tipo"], modelo_id: "" as string, texto: "", variaveis: [] as string[],
    midia_tipo: "nenhuma" as Campanha["midia_tipo"], midia_url: "", midia_nome: "", selecao: selecaoVazia(),
    quando: "agora" as "agora" | "agendar", agendada_local: "", fuso: fusoPadrao,
  });
  const set = (p: Partial<typeof k>) => setK((x) => ({ ...x, ...p }));
  const setSel = (p: Partial<Selecao>) => setK((x) => ({ ...x, selecao: { ...x.selecao, ...p } }));
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [novoModelo, setNovoModelo] = useState<Partial<Modelo> | null>(null);
  const [contagem, setContagem] = useState<Contagem | null>(null);
  const [amostra, setAmostra] = useState<Contato[]>([]);
  const [aceite, setAceite] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [nomes, setNomes] = useState<Record<string, string>>({});

  const carregarModelos = () => db.from("wa_modelos").select("*").order("nome").then(({ data }: any) => setModelos(data ?? []));
  useEffect(() => { carregarModelos(); }, []);

  // rascunho existente ou seleção vinda de Contatos/Grupos
  useEffect(() => {
    if (campanhaId) {
      db.from("wa_campanhas").select("*").eq("id", campanhaId).single().then(({ data }: any) => {
        if (data) {
          if (data.status !== "rascunho") { toast.error("Esta campanha já foi confirmada."); ir("historico", { campanha: data.id }); return; }
          setK((x) => ({ ...x, nome: data.nome, tipo: data.tipo, modelo_id: data.modelo_id ?? "", texto: data.texto ?? "", variaveis: data.variaveis ?? [], midia_tipo: data.midia_tipo,
            midia_url: data.midia_url ?? "", midia_nome: data.midia_nome ?? "", selecao: { ...selecaoVazia(), ...data.selecao }, fuso: data.fuso,
            quando: data.agendada_para ? "agendar" : "agora", agendada_local: data.agendada_para ? isoParaLocal(data.agendada_para, data.fuso) : "" }));
        }
        setCarregando(false);
      });
      return;
    }
    const s = sessionStorage.getItem(CHAVE_SELECAO);
    if (s) { sessionStorage.removeItem(CHAVE_SELECAO); try { setK((x) => ({ ...x, selecao: { ...selecaoVazia(), ...JSON.parse(s) } })); setPasso(1); } catch { /* ignora */ } }
  }, [campanhaId]);

  // contagem de destinatários únicos e autorizados (atualiza a cada mudança da seleção)
  const selJson = JSON.stringify(k.selecao);
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const c = await rpc<Contagem>("wa_contar_publico", { _sel: k.selecao });
        setContagem(c);
        const { data } = await db.rpc("wa_resolver_publico", { _sel: k.selecao }).eq("elegivel", true).limit(3);
        const ids = (data ?? []).map((r: any) => r.contato_id);
        if (ids.length) { const { data: cs } = await db.from("wa_contatos").select("*").in("id", ids); setAmostra(cs ?? []); } else setAmostra([]);
      } catch (e) { toast.error((e as Error).message); }
    }, 350);
    return () => clearTimeout(t);
  }, [selJson]);

  const modelo = modelos.find((m) => m.id === k.modelo_id);
  const nVars = modelo ? contarVariaveis(modelo.corpo) : 0;
  const vars = Array.from({ length: nVars }, (_v, i) => k.variaveis[i] ?? modelo?.variaveis[i] ?? "primeiro_nome");
  const midiaExigida = modelo && ["imagem", "video", "documento"].includes(modelo.cabecalho_tipo) ? modelo.cabecalho_tipo : null;
  const exemplo = amostra[0] ?? { nome: "Maria Souza", cidade: "Jequié", bairro: "Centro", categoria: "Liderança" };
  const textoFinal = (c: Partial<Contato>) => (k.tipo === "modelo" ? (modelo ? renderizarModelo(modelo.corpo, vars, c) : "") : renderizarTexto(k.texto, c));
  const custo = contagem && modelo && k.tipo === "modelo" ? contagem.elegiveis * (precos[modelo.categoria] ?? 0) : 0;

  function problemas(ate: number): string | null {
    if (ate >= 0 && k.nome.trim().length < 3) return "Dê um nome à campanha (mínimo 3 letras).";
    if (ate >= 1 && !contagem?.unicos) return "Escolha pelo menos um destinatário.";
    if (ate >= 2) {
      if (k.tipo === "modelo" && !modelo) return "Escolha um modelo de mensagem.";
      if (k.tipo === "texto" && !k.texto.trim()) return "Escreva a mensagem.";
    }
    if (ate >= 3 && midiaExigida && (k.midia_tipo !== midiaExigida || !k.midia_url)) return `Este modelo exige um anexo (${midiaExigida}).`;
    if (ate >= 5 && k.quando === "agendar" && (!k.agendada_local || new Date(localParaISO(k.agendada_local, k.fuso)) < new Date())) return "Escolha uma data e hora futuras.";
    return null;
  }
  function avancar() {
    const p = problemas(passo);
    if (p) return toast.error(p);
    setPasso(Math.min(PASSOS.length - 1, passo + 1));
  }

  async function salvar(silencioso = false): Promise<string | null> {
    if (k.nome.trim().length < 3) { toast.error("Dê um nome à campanha."); return null; }
    const dados = {
      nome: k.nome.trim(), tipo: k.tipo, modelo_id: k.tipo === "modelo" ? k.modelo_id || null : null, texto: k.tipo === "texto" ? k.texto : null,
      variaveis: k.tipo === "modelo" ? vars : [], midia_tipo: k.midia_url ? k.midia_tipo : "nenhuma", midia_url: k.midia_url || null, midia_nome: k.midia_nome || null,
      selecao: k.selecao, fuso: k.fuso, agendada_para: k.quando === "agendar" && k.agendada_local ? localParaISO(k.agendada_local, k.fuso) : null,
    };
    const q = id ? db.from("wa_campanhas").update(dados).eq("id", id).select("id").single() : db.from("wa_campanhas").insert(dados).select("id").single();
    const { data, error } = await q;
    if (error) { toast.error(error.message); return null; }
    setId(data.id);
    if (!silencioso) toast.success("Rascunho salvo.");
    return data.id;
  }

  async function confirmar() {
    const p = problemas(PASSOS.length);
    if (p) return toast.error(p);
    if (!aceite) return toast.error("Confirme que os destinatários autorizaram receber mensagens.");
    setEnviando(true);
    const cid = await salvar(true);
    if (!cid) { setEnviando(false); return; }
    try {
      const r = await rpc<{ status: string; destinatarios: number; bloqueados: number }>("wa_confirmar_campanha", {
        _id: cid, _agendar_para: k.quando === "agendar" ? localParaISO(k.agendada_local, k.fuso) : null,
      });
      if (r.status === "agendada") toast.success(`Campanha agendada para ${r.destinatarios} contato(s).`);
      else { toast.success(`Envio iniciado para ${r.destinatarios} contato(s).`); waApi("processar"); }
      ir("historico", { campanha: cid });
    } catch (e) { toast.error((e as Error).message); }
    setEnviando(false);
  }

  async function anexar(f: File) {
    const lim = LIMITE_MIDIA[k.midia_tipo];
    if (!lim) return;
    if (!lim.tipos.split(",").includes(f.type)) return toast.error(`Formato não aceito. Use ${lim.rotulo}.`);
    if (f.size > lim.mb * 1024 * 1024) return toast.error(`Arquivo grande demais. Limite: ${lim.mb} MB.`);
    const nome = f.name.normalize("NFD").replace(/[^\w.-]+/g, "_").slice(-80);
    const caminho = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}-${nome}`;
    const { error } = await db.storage.from("wa-midia").upload(caminho, f, { contentType: f.type });
    if (error) return toast.error(`Falha no envio do arquivo: ${error.message}`);
    set({ midia_url: db.storage.from("wa-midia").getPublicUrl(caminho).data.publicUrl, midia_nome: f.name });
    toast.success("Arquivo anexado.");
  }

  function salvarTextoComoModelo() {
    const ordem: string[] = [];
    const corpo = k.texto.replace(/\{(primeiro_nome|nome|cidade|bairro|categoria)\}/g, (_m, c: string) => { ordem.push(c); return `{{${ordem.length}}}`; });
    setNovoModelo({ nome: k.nome || "Modelo da campanha", idioma: "pt_BR", categoria: "MARKETING", cabecalho_tipo: "nenhum", corpo, variaveis: ordem, botoes: [], exemplos: [] });
  }

  if (carregando) return <Carregando />;

  return (
    <div className="flex flex-col gap-4">
      {/* etapas */}
      <ol className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Etapas da campanha">
        {PASSOS.map((p, i) => (
          <li key={p}>
            <button onClick={() => (i <= passo || !problemas(i - 1)) && setPasso(i)} aria-current={i === passo ? "step" : undefined}
              className={cn("tap inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold", i === passo ? "border-primary bg-primary text-white" : i < passo ? "border-success bg-success-soft text-success" : "border-border bg-card text-muted-foreground")}>
              {i < passo ? <Check className="h-4 w-4" /> : <span>{i + 1}</span>} {p}
            </button>
          </li>
        ))}
      </ol>

      {/* resumo sempre visível: destinatários únicos e autorizados */}
      <Card className="flex flex-wrap items-center gap-2 p-3 text-sm">
        <Users className="h-5 w-5 text-primary" />
        {contagem ? <>
          <Chip tom="navy">{contagem.selecionados} selecionado(s)</Chip>
          <Chip tom="blue">{contagem.unicos} único(s)</Chip>
          <Chip tom="green"><ShieldCheck className="h-3.5 w-3.5" /> {contagem.elegiveis} autorizado(s) vão receber</Chip>
          {contagem.bloqueados > 0 && <Chip tom="red">{contagem.bloqueados} bloqueado(s)</Chip>}
        </> : <span className="text-muted-foreground">Calculando…</span>}
      </Card>

      <Card className="flex flex-col gap-4">
        {passo === 0 && (
          <Campo id="k-n" label="Nome da campanha" obrigatorio dica="Só a equipe vê este nome">
            <input id="k-n" className={inputCls} maxLength={120} value={k.nome} onChange={(e) => set({ nome: e.target.value })} placeholder="Ex.: Convite roda de conversa – Jequié – dezembro" />
          </Campo>
        )}

        {passo === 1 && <Destinatarios k={k} setSel={setSel} opcoes={opcoes} contagem={contagem} nomes={nomes} setNomes={setNomes} />}

        {passo === 2 && (
          <div className="flex flex-col gap-4">
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de mensagem">
              {([["modelo", "Modelo aprovado pela Meta", "Obrigatório para iniciar conversa com qualquer contato autorizado."], ["texto", "Texto livre", "Só chega para quem escreveu ao AMPARO nas últimas 24 h (regra do WhatsApp)."]] as const).map(([v, t, d]) => (
                <button key={v} role="radio" aria-checked={k.tipo === v} onClick={() => set({ tipo: v })} className={cn("rounded-2xl border-2 p-4 text-left", k.tipo === v ? "border-primary bg-primary-soft" : "border-border bg-card")}>
                  <b className="block">{t}</b><span className="text-sm text-muted-foreground">{d}</span>
                </button>
              ))}
            </div>
            {k.tipo === "modelo" ? (
              <>
                <Campo id="k-m" label="Modelo" obrigatorio>
                  <select id="k-m" className={inputCls} value={k.modelo_id} onChange={(e) => { const m = modelos.find((x) => x.id === e.target.value); set({ modelo_id: e.target.value, variaveis: m?.variaveis ?? [], midia_tipo: m && ["imagem", "video", "documento"].includes(m.cabecalho_tipo) ? (m.cabecalho_tipo as Campanha["midia_tipo"]) : "nenhuma", midia_url: "", midia_nome: "" }); }}>
                    <option value="">Escolha</option>
                    {modelos.map((m) => <option key={m.id} value={m.id} disabled={m.status_meta !== "aprovado"}>{m.nome} — {STATUS_MODELO[m.status_meta].l} · {CATEGORIA_MODELO[m.categoria]}</option>)}
                  </select>
                </Campo>
                {!modelos.some((m) => m.status_meta === "aprovado") && <Aviso tom="amber">Nenhum modelo aprovado ainda. Crie um em “Modelos de Mensagens”, envie para aprovação e aguarde a Meta (costuma levar de minutos a 24 h). Você pode salvar esta campanha como rascunho enquanto isso.</Aviso>}
                {nivel >= 2 && <Btn v="outline" className="self-start" onClick={() => setNovoModelo({ idioma: "pt_BR", categoria: "MARKETING", cabecalho_tipo: "nenhum", corpo: "", variaveis: [], botoes: [], exemplos: [] })}><Plus className="h-4 w-4" /> Criar modelo</Btn>}
                {modelo && nVars > 0 && (
                  <div className="flex flex-col gap-2">
                    <b className="text-sm">Variáveis personalizadas</b>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {vars.map((v, i) => (
                        <label key={i} className="flex flex-col gap-1 text-sm font-semibold text-navy">{`{{${i + 1}}}`}
                          <select className={inputCls} value={v.startsWith("fixo:") ? "fixo" : v} onChange={(e) => { const nv = [...vars]; nv[i] = e.target.value === "fixo" ? "fixo:" : e.target.value; set({ variaveis: nv }); }}>
                            {CAMPOS_VARIAVEIS.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}<option value="fixo">Texto fixo…</option>
                          </select>
                          {v.startsWith("fixo:") && <input className={inputCls} value={v.slice(5)} onChange={(e) => { const nv = [...vars]; nv[i] = `fixo:${e.target.value}`; set({ variaveis: nv }); }} />}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <Aviso tom="amber"><b>Atenção:</b> texto livre só é entregue a quem mandou mensagem para o número do AMPARO nas últimas 24 horas. Os demais ficam bloqueados com o motivo registrado. Para falar com todos, use um modelo aprovado.</Aviso>
                <Campo id="k-t" label="Mensagem" obrigatorio dica={`${k.texto.length}/4096`}>
                  <textarea id="k-t" className={textareaCls} rows={7} maxLength={4096} value={k.texto} onChange={(e) => set({ texto: e.target.value })} />
                </Campo>
                <div className="flex flex-wrap gap-2">{CAMPOS_VARIAVEIS.map((c) => <button key={c.v} type="button" className="tap rounded-full border border-border bg-card px-3 text-sm font-semibold" onClick={() => set({ texto: `${k.texto}{${c.v}}` })}>+ {c.l}</button>)}</div>
                {nivel >= 2 && k.texto.trim() && <Btn v="outline" className="self-start" onClick={salvarTextoComoModelo}><Save className="h-4 w-4" /> Salvar como modelo reutilizável</Btn>}
              </>
            )}
          </div>
        )}

        {passo === 3 && (
          <div className="flex flex-col gap-3">
            {midiaExigida ? <p className="text-sm">O modelo escolhido tem <b>{midiaExigida}</b> no cabeçalho: o anexo é obrigatório.</p> : k.tipo === "modelo"
              ? <Aviso>Este modelo não tem mídia no cabeçalho. Para enviar imagem, vídeo ou documento com um modelo, ele precisa ter sido aprovado com cabeçalho de mídia.</Aviso>
              : (
                <Campo id="k-mt" label="Tipo de anexo">
                  <select id="k-mt" className={inputCls} value={k.midia_tipo} onChange={(e) => set({ midia_tipo: e.target.value as Campanha["midia_tipo"], midia_url: "", midia_nome: "" })}>
                    <option value="nenhuma">Sem anexo</option><option value="imagem">Imagem</option><option value="video">Vídeo</option><option value="documento">Documento (PDF)</option>
                  </select>
                </Campo>
              )}
            {k.midia_tipo !== "nenhuma" && LIMITE_MIDIA[k.midia_tipo] && (
              <>
                <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-center hover:border-primary">
                  <Paperclip className="h-7 w-7 text-primary" /><b>{k.midia_nome || "Escolher arquivo"}</b><span className="text-sm text-muted-foreground">{LIMITE_MIDIA[k.midia_tipo].rotulo}</span>
                  <input type="file" accept={LIMITE_MIDIA[k.midia_tipo].tipos} className="sr-only" onChange={(e) => e.target.files?.[0] && anexar(e.target.files[0])} />
                </label>
                <Campo id="k-u" label="…ou link público (https)"><input id="k-u" className={inputCls} value={k.midia_url} onChange={(e) => set({ midia_url: e.target.value.trim() })} placeholder="https://" /></Campo>
                {k.midia_url && <Btn v="ghost" className="self-start text-emergency" onClick={() => set({ midia_url: "", midia_nome: "" })}><Trash2 className="h-4 w-4" /> Remover anexo</Btn>}
                <p className="text-xs text-muted-foreground">O arquivo fica num link público para o WhatsApp conseguir baixá-lo. Não anexe documentos com dados pessoais.</p>
              </>
            )}
          </div>
        )}

        {passo === 4 && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <b className="text-sm">Como {amostra[0] ? amostra[0].nome.split(" ")[0] : "um contato"} vai receber</b>
              <BolhaWhatsApp cabecalho={k.tipo === "modelo" && modelo?.cabecalho_tipo === "texto" ? modelo.cabecalho_texto : null} texto={textoFinal(exemplo)} rodape={k.tipo === "modelo" ? modelo?.rodape : null}
                botoes={k.tipo === "modelo" ? (modelo?.botoes ?? []).map((b) => b.texto) : []} midia={{ tipo: k.midia_tipo, url: k.midia_url, nome: k.midia_nome }} />
            </div>
            <div className="flex flex-col gap-2 text-sm">
              <b>Outros exemplos reais da seleção</b>
              {amostra.slice(1).map((c) => <Card key={c.id} className="p-3"><span className="text-xs text-muted-foreground">{c.nome} · {telefoneBonito(c.telefone)}</span><p className="whitespace-pre-wrap">{textoFinal(c)}</p></Card>)}
              {amostra.length <= 1 && <p className="text-muted-foreground">Sem outros contatos autorizados para mostrar.</p>}
            </div>
          </div>
        )}

        {passo === 5 && (
          <div className="flex flex-col gap-3">
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Quando enviar">
              {([["agora", "Enviar agora", Send], ["agendar", "Agendar", CalendarClock]] as const).map(([v, t, I]) => (
                <button key={v} role="radio" aria-checked={k.quando === v} onClick={() => set({ quando: v })} className={cn("flex items-center gap-3 rounded-2xl border-2 p-4 text-left font-semibold", k.quando === v ? "border-primary bg-primary-soft" : "border-border bg-card")}>
                  <I className="h-6 w-6 text-primary" /> {t}
                </button>
              ))}
            </div>
            {k.quando === "agora" && !conectado && <Aviso tom="amber">A conexão oficial com o WhatsApp ainda não foi testada. Você pode agendar ou salvar como rascunho; o envio imediato fica disponível depois da conexão (Configurações do WhatsApp).</Aviso>}
            {k.quando === "agendar" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="k-d" label="Data e hora" obrigatorio><input id="k-d" type="datetime-local" className={inputCls} value={k.agendada_local} onChange={(e) => set({ agendada_local: e.target.value })} /></Campo>
                <Campo id="k-f" label="Fuso horário" obrigatorio><select id="k-f" className={inputCls} value={k.fuso} onChange={(e) => set({ fuso: e.target.value })}>{FUSOS.map((f) => <option key={f}>{f}</option>)}</select></Campo>
                {k.agendada_local && <p className="text-sm text-muted-foreground sm:col-span-2">Será enviada em {fDataHoraFuso(localParaISO(k.agendada_local, k.fuso), k.fuso)} ({k.fuso}).</p>}
              </div>
            )}
          </div>
        )}

        {passo === 6 && (
          <div className="flex flex-col gap-3">
            <h3 className="font-display text-lg font-bold">Confira antes de confirmar</h3>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted-foreground">Campanha</dt><dd className="font-semibold">{k.nome}</dd></div>
              <div><dt className="text-muted-foreground">Mensagem</dt><dd className="font-semibold">{k.tipo === "modelo" ? `Modelo: ${modelo?.nome ?? "—"}` : "Texto livre (janela de 24 h)"}</dd></div>
              <div><dt className="text-muted-foreground">Vão receber</dt><dd className="font-semibold">{contagem?.elegiveis ?? 0} contato(s) autorizado(s), sem repetição</dd></div>
              <div><dt className="text-muted-foreground">Bloqueados</dt><dd className="font-semibold">{contagem?.bloqueados ?? 0} {contagem && Object.entries(contagem.motivos).map(([m, n]) => `· ${n} ${m.toLowerCase()}`).join(" ")}</dd></div>
              <div><dt className="text-muted-foreground">Quando</dt><dd className="font-semibold">{k.quando === "agora" ? "Imediatamente" : `${fDataHoraFuso(localParaISO(k.agendada_local, k.fuso), k.fuso)} (${k.fuso})`}</dd></div>
              <div><dt className="text-muted-foreground">Custo estimado (tabela configurada)</dt><dd className="font-semibold">{k.tipo === "modelo" ? fMoeda(custo, moeda) : "Sem cobrança dentro da janela de 24 h"}</dd></div>
            </dl>
            <label className="flex items-start gap-2 rounded-2xl bg-success-soft p-3 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5" checked={aceite} onChange={(e) => setAceite(e.target.checked)} /> Confirmo que os destinatários autorizaram receber mensagens do AMPARO pelo WhatsApp e que o conteúdo respeita as políticas do WhatsApp Business.</label>
            {nivel < 3 && <Aviso tom="amber">Seu nível é “Editor”: você pode salvar o rascunho. Uma pessoa com nível “Disparo” ou administrador precisa confirmar o envio.</Aviso>}
          </div>
        )}
      </Card>

      <div className="flex flex-wrap gap-2">
        {passo > 0 && <Btn v="outline" onClick={() => setPasso(passo - 1)}>Voltar</Btn>}
        {passo < PASSOS.length - 1 && <Btn onClick={avancar}>Continuar</Btn>}
        {nivel >= 2 && <Btn v="soft" onClick={() => salvar()}><Save className="h-4 w-4" /> Salvar rascunho</Btn>}
        {passo === PASSOS.length - 1 && nivel >= 3 && (
          <Btn v="wa" onClick={confirmar} disabled={enviando || !aceite}>{k.quando === "agendar" ? <><CalendarClock className="h-5 w-5" /> Confirmar agendamento</> : <><Send className="h-5 w-5" /> Confirmar e enviar</>}</Btn>
        )}
      </div>

      {novoModelo && <ModeloForm m={novoModelo} onFechar={() => setNovoModelo(null)} onSalvo={(mid) => { setNovoModelo(null); carregarModelos(); if (k.tipo === "modelo") set({ modelo_id: mid }); toast.message("O modelo foi salvo como rascunho. Envie para aprovação da Meta em “Modelos de Mensagens”."); }} />}
    </div>
  );
}

function Destinatarios({ k, setSel, opcoes, contagem, nomes, setNomes }: {
  k: { selecao: Selecao }; setSel: (p: Partial<Selecao>) => void; opcoes: ReturnType<typeof useOpcoes>; contagem: Contagem | null;
  nomes: Record<string, string>; setNomes: (n: Record<string, string>) => void;
}) {
  const [aba, setAba] = useState<"grupos" | "filtros" | "contatos">(k.selecao.grupos.length ? "grupos" : filtrosAtivos(k.selecao.filtros) ? "filtros" : k.selecao.contatos.length ? "contatos" : "grupos");
  const [busca, setBusca] = useState("");
  const [res, setRes] = useState<Contato[]>([]);
  useEffect(() => {
    if (aba !== "contatos") return;
    const t = setTimeout(() => rpc<{ linhas: Contato[] }>("wa_listar_contatos", { _f: { busca }, _limite: 20, _offset: 0, _ordem: "nome" }).then((r) => setRes(r.linhas)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [busca, aba]);
  const sel = k.selecao;
  const alternarContato = (c: Contato) => {
    setNomes({ ...nomes, [c.id]: c.nome });
    setSel({ contatos: sel.contatos.includes(c.id) ? sel.contatos.filter((x) => x !== c.id) : [...sel.contatos, c.id] });
  };
  const grupos = opcoes?.grupos ?? [];
  const resumoMotivos = useMemo(() => Object.entries(contagem?.motivos ?? {}), [contagem]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 overflow-x-auto" role="tablist">
        {([["grupos", `Grupos (${sel.grupos.length})`], ["filtros", `Filtros inteligentes${filtrosAtivos(sel.filtros) ? " ✓" : ""}`], ["contatos", `Contatos individuais (${sel.contatos.length})`]] as const).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={aba === v} onClick={() => setAba(v)} className={cn("tap shrink-0 rounded-full border px-4 text-sm font-semibold", aba === v ? "border-primary bg-primary text-white" : "border-border bg-card")}>{l}</button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Você pode combinar grupos, filtros e contatos avulsos. Quem aparecer em mais de um lugar recebe uma única mensagem.</p>

      {aba === "grupos" && (
        grupos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum grupo criado. Use as abas de filtros ou contatos.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {grupos.map((g) => (
              <button key={g.id} onClick={() => setSel({ grupos: sel.grupos.includes(g.id) ? sel.grupos.filter((x) => x !== g.id) : [...sel.grupos, g.id] })}
                className={cn("flex min-h-14 items-center gap-3 rounded-2xl border-2 px-3 text-left", sel.grupos.includes(g.id) ? "border-primary bg-primary-soft" : "border-border bg-card")}>
                <Marca marcado={sel.grupos.includes(g.id)} onChange={() => {}} rotulo={g.nome} />
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: g.cor }} />
                <span className="min-w-0 flex-1 font-semibold">{g.nome}</span><Chip tom="blue">{g.n}</Chip>
              </button>
            ))}
          </div>
        )
      )}

      {aba === "filtros" && (
        <div className="flex flex-col gap-2">
          <p className="text-sm">Exemplo: todos de <b>Jequié</b>, com a etiqueta <b>evento</b>, que <b>autorizaram</b> receber — sem selecionar um por um.</p>
          <FiltrosPainel valor={sel.filtros ?? {}} onChange={(f) => setSel({ filtros: filtrosAtivos(f) ? f : null })} opcoes={opcoes} abertoInicial />
        </div>
      )}

      {aba === "contatos" && (
        <div className="flex flex-col gap-2">
          <label className="relative"><span className="sr-only">Procurar contato</span><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <input className={cn(inputCls, "pl-11")} placeholder="Procurar por nome, telefone ou cidade" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </label>
          {sel.contatos.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {sel.contatos.slice(0, 30).map((cid) => <button key={cid} onClick={() => setSel({ contatos: sel.contatos.filter((x) => x !== cid) })} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-primary-soft px-3 text-sm font-semibold text-primary">{nomes[cid] ?? "Contato"} <X className="h-3.5 w-3.5" /></button>)}
              {sel.contatos.length > 30 && <Chip tom="blue">+{sel.contatos.length - 30}</Chip>}
              <button className="tap px-2 text-sm text-muted-foreground underline" onClick={() => setSel({ contatos: [] })}>Limpar</button>
            </div>
          )}
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
            {res.map((c) => (
              <li key={c.id}>
                <button className="flex min-h-14 w-full items-center gap-3 px-3 text-left" onClick={() => alternarContato(c)}>
                  <Marca marcado={sel.contatos.includes(c.id)} onChange={() => {}} rotulo={c.nome} />
                  <span className="min-w-0 flex-1"><b className="block">{c.nome}</b><span className="text-xs text-muted-foreground">{telefoneBonito(c.telefone)} · {c.cidade ?? "—"}</span></span>
                  {c.consentimento !== "autorizado" && <AlertTriangle className="h-4 w-4 text-warning" aria-label="Sem autorização" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {resumoMotivos.length > 0 && (
        <Aviso tom="amber">Bloqueados automaticamente (não recebem): {resumoMotivos.map(([m, n]) => `${n} — ${m}`).join("; ")}.</Aviso>
      )}
    </div>
  );
}
