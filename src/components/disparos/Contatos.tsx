import { useEffect, useMemo, useState } from "react";
import { Copy, Download, FileSpreadsheet, Megaphone, Pencil, Plus, ShieldCheck, Tag, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Card, Carregando, Chip, Modal, Vazio, inputCls, textareaCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { fData, fDataHora } from "@/lib/br";
import { CONSENT, db, exportarCSV, exportarExcel, rpc, type Consent, type Contato, type Filtros, type Opcoes, type Tabela } from "@/lib/disparos";
import { telefoneBonito } from "@/lib/disparos-import";
import { FiltrosPainel } from "./FiltrosPainel";
import { Importar } from "./Importar";
import { Marca, Paginacao, useCentral } from "./ui";

const POR_PAGINA = 50;
export const CHAVE_SELECAO = "wa-selecao-campanha";

type Lista = { total: number; elegiveis: number; linhas: Contato[] };

export function Contatos({ filtroInicial }: { filtroInicial?: Filtros }) {
  const { nivel, ir } = useCentral();
  const [filtros, setFiltros] = useState<Filtros>(filtroInicial ?? {});
  const [ordem, setOrdem] = useState("nome");
  const [pagina, setPagina] = useState(0);
  const [lista, setLista] = useState<Lista | null>(null);
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [todosDoFiltro, setTodosDoFiltro] = useState(false);
  const [editando, setEditando] = useState<Partial<Contato> | null>(null);
  const [importando, setImportando] = useState(false);
  const [duplicados, setDuplicados] = useState(false);
  const [massa, setMassa] = useState<null | "grupo" | "remover_grupo" | "etiqueta" | "remover_etiqueta" | "categoria" | "consentimento">(null);
  const [v, setV] = useState(0);
  const recarregar = () => setV((x) => x + 1);

  useEffect(() => { rpc<Opcoes>("wa_opcoes_filtro").then(setOpcoes).catch(() => {}); }, [v]);
  useEffect(() => {
    const t = setTimeout(() => {
      rpc<Lista>("wa_listar_contatos", { _f: filtros, _limite: POR_PAGINA, _offset: pagina * POR_PAGINA, _ordem: ordem })
        .then(setLista).catch((e) => toast.error(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [filtros, pagina, ordem, v]);
  useEffect(() => { setPagina(0); setSel(new Set()); setTodosDoFiltro(false); }, [filtros]);

  const linhas = lista?.linhas ?? [];
  const todosPagina = linhas.length > 0 && linhas.every((c) => sel.has(c.id));
  const qtdSel = todosDoFiltro ? lista?.total ?? 0 : sel.size;
  const alvo = () => (todosDoFiltro ? { _ids: null, _filtros: filtros } : { _ids: [...sel], _filtros: null });
  const alternar = (id: string) => { setTodosDoFiltro(false); const s = new Set(sel); s.has(id) ? s.delete(id) : s.add(id); setSel(s); };

  async function acao(a: Record<string, unknown>, msg: string) {
    try {
      const n = await rpc<number>("wa_acao_em_massa", { ...alvo(), _acao: a });
      toast.success(`${msg}: ${n} contato(s).`);
      setSel(new Set()); setTodosDoFiltro(false); setMassa(null); recarregar();
    } catch (e) { toast.error((e as Error).message); }
  }
  async function excluir() {
    if (!confirm(`Excluir ${qtdSel} contato(s)? O histórico das campanhas fica sem nome e telefone (LGPD). Quem pediu para sair continua bloqueado.`)) return;
    await acao({ tipo: "excluir" }, "Excluídos");
  }
  async function idsSelecionados(): Promise<string[]> {
    return todosDoFiltro ? rpc<string[]>("wa_ids_filtro", { _f: filtros }) : [...sel];
  }
  async function campanhaComSelecao() {
    const ids = await idsSelecionados();
    sessionStorage.setItem(CHAVE_SELECAO, JSON.stringify(todosDoFiltro ? { contatos: [], grupos: [], filtros, excluir: [] } : { contatos: ids, grupos: [], filtros: null, excluir: [] }));
    ir("nova");
  }
  async function exportar(tipo: "csv" | "xlsx") {
    // sem seleção: exporta tudo o que o filtro mostra; com seleção: só os marcados (que estão dentro do filtro)
    const ids = sel.size && !todosDoFiltro ? new Set(sel) : null;
    const todas: Contato[] = [];
    for (let p = 0; ; p++) {
      const r = await rpc<Lista>("wa_listar_contatos", { _f: filtros, _limite: 500, _offset: p * 500, _ordem: "nome" });
      todas.push(...r.linhas.filter((c) => !ids || ids.has(c.id)));
      if (r.linhas.length < 500) break;
    }
    const t: Tabela = [["Nome", "Telefone", "Cidade", "Bairro", "UF", "Categoria", "Etiquetas", "Grupos", "Origem", "Consentimento", "Origem do consentimento", "Data do consentimento", "Cadastrado em"],
      ...todas.map((c) => [c.nome, c.telefone, c.cidade, c.bairro, c.uf, c.categoria, c.etiquetas.join(", "), (c.grupos ?? []).map((g) => g.nome).join(", "), c.origem, CONSENT[c.consentimento].l, c.consentimento_origem, c.consentimento_em ? fDataHora(c.consentimento_em) : "", fData(c.created_at)])];
    tipo === "csv" ? exportarCSV("contatos-whatsapp", t) : await exportarExcel("contatos-whatsapp", t);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {nivel >= 2 && <Btn onClick={() => setEditando({ consentimento: "pendente", etiquetas: [] })}><UserPlus className="h-5 w-5" /> Novo contato</Btn>}
        {nivel >= 2 && <Btn v="soft" onClick={() => setImportando(true)}><Upload className="h-5 w-5" /> Importar Excel, CSV ou VCF</Btn>}
        <Btn v="outline" onClick={() => setDuplicados(true)}><Copy className="h-5 w-5" /> Duplicados</Btn>
        <Btn v="outline" onClick={() => exportar("xlsx")}><FileSpreadsheet className="h-5 w-5" /> Excel</Btn>
        <Btn v="outline" onClick={() => exportar("csv")}><Download className="h-5 w-5" /> CSV</Btn>
      </div>

      <FiltrosPainel valor={filtros} onChange={setFiltros} opcoes={opcoes} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Chip tom="blue"><Users className="h-3.5 w-3.5" /> {lista?.total ?? "…"} contato(s)</Chip>
        <Chip tom="green"><ShieldCheck className="h-3.5 w-3.5" /> {lista?.elegiveis ?? "…"} autorizado(s)</Chip>
        <span className="flex-1" />
        <label className="flex items-center gap-2">Ordenar
          <select className={cn(inputCls, "min-h-10 w-auto")} value={ordem} onChange={(e) => setOrdem(e.target.value)}>
            <option value="nome">Nome</option><option value="cidade">Cidade</option><option value="recentes">Mais recentes</option>
          </select>
        </label>
      </div>

      {/* seleção em massa */}
      {(lista?.total ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-secondary p-3 text-sm">
          <Marca marcado={todosPagina || todosDoFiltro} parcial={!todosPagina && sel.size > 0} rotulo="Selecionar todos desta página"
            onChange={() => { setTodosDoFiltro(false); const s = new Set(sel); todosPagina ? linhas.forEach((c) => s.delete(c.id)) : linhas.forEach((c) => s.add(c.id)); setSel(s); }} />
          <span className="font-semibold">{qtdSel ? `${qtdSel} selecionado(s)` : "Selecionar"}</span>
          {!todosDoFiltro && (lista?.total ?? 0) > linhas.length && <button className="tap rounded-full px-2 font-semibold text-primary underline" onClick={() => setTodosDoFiltro(true)}>Selecionar todos os {lista?.total}</button>}
          {(lista?.elegiveis ?? 0) > 0 && !filtros.somente_elegiveis && (
            <button className="tap rounded-full px-2 font-semibold text-success underline" onClick={() => { setFiltros({ ...filtros, somente_elegiveis: true }); setTimeout(() => setTodosDoFiltro(true), 400); }}>
              Selecionar só os {lista?.elegiveis} autorizados
            </button>
          )}
          {qtdSel > 0 && <button className="tap rounded-full px-2 text-muted-foreground underline" onClick={() => { setSel(new Set()); setTodosDoFiltro(false); }}>Limpar</button>}
        </div>
      )}
      {qtdSel > 0 && (
        <div className="sticky bottom-20 z-20 flex flex-wrap gap-2 rounded-2xl border border-primary/30 bg-card p-3 shadow-float lg:bottom-4">
          <Btn className="min-h-11" onClick={campanhaComSelecao}><Megaphone className="h-4 w-4" /> Criar campanha</Btn>
          {nivel >= 2 && <>
            <Btn v="soft" className="min-h-11" onClick={() => setMassa("grupo")}><Plus className="h-4 w-4" /> Adicionar a grupo</Btn>
            <Btn v="soft" className="min-h-11" onClick={() => setMassa("remover_grupo")}>Remover de grupo</Btn>
            <Btn v="soft" className="min-h-11" onClick={() => setMassa("etiqueta")}><Tag className="h-4 w-4" /> Etiqueta</Btn>
            <Btn v="soft" className="min-h-11" onClick={() => setMassa("remover_etiqueta")}>Tirar etiqueta</Btn>
            <Btn v="soft" className="min-h-11" onClick={() => setMassa("categoria")}>Categoria</Btn>
            <Btn v="soft" className="min-h-11" onClick={() => setMassa("consentimento")}><ShieldCheck className="h-4 w-4" /> Consentimento</Btn>
            <Btn v="ghost" className="min-h-11 text-emergency" onClick={excluir}><Trash2 className="h-4 w-4" /> Excluir</Btn>
          </>}
        </div>
      )}

      {!lista ? <Carregando /> : linhas.length === 0 ? (
        <Vazio icon={Users} titulo="Nenhum contato encontrado" texto={Object.keys(filtros).length ? "Mude os filtros ou a pesquisa." : "Cadastre contatos ou importe uma planilha para começar."} />
      ) : (
        <>
          {/* computador: tabela */}
          <div className="hidden overflow-x-auto rounded-2xl border border-border bg-card md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="w-12 p-3" /><th className="p-3">Nome</th><th className="p-3">Telefone</th><th className="p-3">Cidade / bairro</th><th className="p-3">Categoria e etiquetas</th><th className="p-3">Consentimento</th><th className="w-12 p-3" /></tr>
              </thead>
              <tbody>
                {linhas.map((c) => (
                  <tr key={c.id} className={cn("border-t border-border align-top", (sel.has(c.id) || todosDoFiltro) && "bg-primary-soft/40")}>
                    <td className="p-3"><Marca marcado={sel.has(c.id) || todosDoFiltro} onChange={() => alternar(c.id)} rotulo={`Selecionar ${c.nome}`} /></td>
                    <td className="p-3"><b>{c.nome}</b><div className="mt-1 flex flex-wrap gap-1">{(c.grupos ?? []).map((g) => <span key={g.id} className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: g.cor }}>{g.nome}</span>)}</div></td>
                    <td className="whitespace-nowrap p-3">{telefoneBonito(c.telefone)}</td>
                    <td className="p-3">{c.cidade ?? "—"}{c.uf ? `/${c.uf}` : ""}<div className="text-xs text-muted-foreground">{c.bairro}</div></td>
                    <td className="p-3">{c.categoria && <Chip tom="navy">{c.categoria}</Chip>} <span className="text-xs text-muted-foreground">{c.etiquetas.join(", ")}</span></td>
                    <td className="p-3"><Chip tom={CONSENT[c.consentimento].tom}>{CONSENT[c.consentimento].l}</Chip><div className="mt-1 text-xs text-muted-foreground">{c.consentimento_origem}</div></td>
                    <td className="p-3">{nivel >= 2 && <button className="tap grid min-w-11 place-items-center rounded-full hover:bg-muted" onClick={() => setEditando(c)} aria-label={`Editar ${c.nome}`}><Pencil className="h-4 w-4" /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* celular: cartões */}
          <div className="flex flex-col gap-2 md:hidden">
            {linhas.map((c) => (
              <Card key={c.id} className={cn("flex items-start gap-3 p-3", (sel.has(c.id) || todosDoFiltro) && "border-primary")}>
                <Marca marcado={sel.has(c.id) || todosDoFiltro} onChange={() => alternar(c.id)} rotulo={`Selecionar ${c.nome}`} />
                <button className="min-w-0 flex-1 text-left" onClick={() => nivel >= 2 && setEditando(c)}>
                  <b className="block">{c.nome}</b>
                  <span className="block text-sm">{telefoneBonito(c.telefone)}</span>
                  <span className="block text-xs text-muted-foreground">{[c.cidade, c.bairro, c.categoria].filter(Boolean).join(" · ")}</span>
                  <span className="mt-1 flex flex-wrap gap-1"><Chip tom={CONSENT[c.consentimento].tom}>{CONSENT[c.consentimento].l}</Chip>{(c.grupos ?? []).slice(0, 2).map((g) => <span key={g.id} className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: g.cor }}>{g.nome}</span>)}</span>
                </button>
              </Card>
            ))}
          </div>
          <Paginacao pagina={pagina} total={lista.total} porPagina={POR_PAGINA} onChange={setPagina} />
        </>
      )}

      {editando && <ContatoForm contato={editando} opcoes={opcoes} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); recarregar(); }} />}
      {importando && <Importar opcoes={opcoes} onFechar={() => setImportando(false)} onConcluido={recarregar} />}
      {duplicados && <Duplicados onFechar={() => { setDuplicados(false); recarregar(); }} />}
      {massa && <AcaoMassa tipo={massa} qtd={qtdSel} opcoes={opcoes} onFechar={() => setMassa(null)} onAplicar={acao} />}
    </div>
  );
}

function AcaoMassa({ tipo, qtd, opcoes, onFechar, onAplicar }: {
  tipo: "grupo" | "remover_grupo" | "etiqueta" | "remover_etiqueta" | "categoria" | "consentimento"; qtd: number; opcoes: Opcoes | null;
  onFechar: () => void; onAplicar: (a: Record<string, unknown>, msg: string) => void;
}) {
  const [valor, setValor] = useState("");
  const [origem, setOrigem] = useState("");
  const [evid, setEvid] = useState("");
  const [novoGrupo, setNovoGrupo] = useState("");
  const titulo = { grupo: "Adicionar a um grupo", remover_grupo: "Remover de um grupo", etiqueta: "Adicionar etiqueta", remover_etiqueta: "Remover etiqueta", categoria: "Definir categoria", consentimento: "Registrar consentimento" }[tipo];
  async function aplicar() {
    if (tipo === "grupo" || tipo === "remover_grupo") {
      let gid = valor;
      if (tipo === "grupo" && valor === "__novo") {
        if (novoGrupo.trim().length < 2) return toast.error("Dê um nome ao grupo.");
        const { data, error } = await db.from("wa_grupos").insert({ nome: novoGrupo.trim() }).select("id").single();
        if (error) return toast.error(error.message.includes("wa_grupos_nome") ? "Já existe um grupo com esse nome." : error.message);
        gid = data.id;
      }
      if (!gid) return toast.error("Escolha o grupo.");
      return onAplicar({ tipo: tipo === "grupo" ? "add_grupo" : "remover_grupo", grupo_id: gid }, tipo === "grupo" ? "Adicionados ao grupo" : "Removidos do grupo");
    }
    if (tipo === "consentimento") {
      if (!valor) return toast.error("Escolha a situação.");
      if (valor === "autorizado" && origem.trim().length < 3) return toast.error("Informe a origem da autorização.");
      return onAplicar({ tipo: "consentimento", valor, origem, evidencia: evid }, "Consentimento atualizado");
    }
    if (!valor.trim() && tipo !== "categoria") return toast.error("Preencha o valor.");
    onAplicar({ tipo: tipo === "etiqueta" ? "add_etiqueta" : tipo, valor: valor.trim() }, "Atualizados");
  }
  return (
    <Modal titulo={titulo} onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">Vale para {qtd} contato(s) selecionado(s).</p>
        {(tipo === "grupo" || tipo === "remover_grupo") && (
          <Campo id="m-g" label="Grupo" obrigatorio>
            <select id="m-g" className={inputCls} value={valor} onChange={(e) => setValor(e.target.value)}>
              <option value="">Escolha</option>
              {tipo === "grupo" && <option value="__novo">+ Criar novo grupo</option>}
              {(opcoes?.grupos ?? []).map((g) => <option key={g.id} value={g.id}>{g.nome} ({g.n})</option>)}
            </select>
          </Campo>
        )}
        {valor === "__novo" && <Campo id="m-ng" label="Nome do novo grupo" obrigatorio><input id="m-ng" className={inputCls} value={novoGrupo} onChange={(e) => setNovoGrupo(e.target.value)} placeholder="Ex.: Grupo 04 — Participantes de Eventos" /></Campo>}
        {(tipo === "etiqueta" || tipo === "remover_etiqueta") && (
          <Campo id="m-e" label="Etiqueta" obrigatorio><input id="m-e" className={inputCls} list="m-e-l" value={valor} onChange={(e) => setValor(e.target.value)} /><datalist id="m-e-l">{(opcoes?.etiquetas ?? []).map((x) => <option key={x.v} value={x.v} />)}</datalist></Campo>
        )}
        {tipo === "categoria" && (
          <Campo id="m-c" label="Categoria" dica="Deixe vazio para tirar a categoria"><input id="m-c" className={inputCls} list="m-c-l" value={valor} onChange={(e) => setValor(e.target.value)} /><datalist id="m-c-l">{(opcoes?.categorias ?? []).map((x) => <option key={x.v} value={x.v} />)}</datalist></Campo>
        )}
        {tipo === "consentimento" && <>
          <Campo id="m-s" label="Situação" obrigatorio>
            <select id="m-s" className={inputCls} value={valor} onChange={(e) => setValor(e.target.value)}>
              <option value="">Escolha</option>{(Object.keys(CONSENT) as Consent[]).map((k) => <option key={k} value={k}>{CONSENT[k].l}</option>)}
            </select>
          </Campo>
          {valor === "autorizado" && <>
            <Campo id="m-o" label="Origem da autorização" obrigatorio dica="Onde e como a pessoa autorizou (ex.: ficha de inscrição do evento de 03/12)"><input id="m-o" className={inputCls} value={origem} onChange={(e) => setOrigem(e.target.value)} /></Campo>
            <Campo id="m-ev" label="Evidência"><textarea id="m-ev" className={textareaCls} value={evid} onChange={(e) => setEvid(e.target.value)} placeholder="Ex.: lista de presença assinada, arquivada na secretaria" /></Campo>
            <Aviso tom="amber">Só marque como autorizado quem realmente aceitou receber mensagens. Contatos que pediram para sair não são reativados em massa.</Aviso>
          </>}
        </>}
        <div className="flex gap-2"><Btn onClick={aplicar}>Aplicar</Btn><Btn v="ghost" onClick={onFechar}>Cancelar</Btn></div>
      </div>
    </Modal>
  );
}

export function ContatoForm({ contato, opcoes, onFechar, onSalvo }: { contato: Partial<Contato>; opcoes: Opcoes | null; onFechar: () => void; onSalvo: () => void }) {
  const [f, setF] = useState({
    nome: contato.nome ?? "", telefone: contato.telefone ?? "", cidade: contato.cidade ?? "", bairro: contato.bairro ?? "", uf: contato.uf ?? "",
    categoria: contato.categoria ?? "", etiquetas: (contato.etiquetas ?? []).join(", "), origem: contato.origem ?? "", observacoes: contato.observacoes ?? "",
    consentimento: (contato.consentimento ?? "pendente") as Consent, consentimento_origem: contato.consentimento_origem ?? "", consentimento_evidencia: contato.consentimento_evidencia ?? "",
  });
  const [grupos, setGrupos] = useState<string[]>((contato.grupos ?? []).map((g) => g.id));
  const [hist, setHist] = useState<any[]>([]);
  const [salvando, setSalvando] = useState(false);
  const mudouConsent = f.consentimento !== (contato.consentimento ?? "pendente");
  useEffect(() => {
    if (contato.id) db.from("wa_consentimentos").select("*").eq("contato_id", contato.id).order("created_at", { ascending: false }).limit(20).then(({ data }: any) => setHist(data ?? []));
  }, [contato.id]);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });

  async function salvar() {
    if (f.nome.trim().length < 1) return toast.error("Informe o nome.");
    if (f.telefone.replace(/\D/g, "").length < 10) return toast.error("Informe o telefone com DDD.");
    if (f.consentimento === "autorizado" && mudouConsent && f.consentimento_origem.trim().length < 3) return toast.error("Informe a origem da autorização.");
    setSalvando(true);
    const dados = {
      nome: f.nome, telefone: f.telefone, cidade: f.cidade || null, bairro: f.bairro || null, uf: f.uf || null, categoria: f.categoria || null,
      etiquetas: f.etiquetas.split(",").map((x) => x.trim()).filter(Boolean), origem: f.origem || null, observacoes: f.observacoes || null,
      consentimento: f.consentimento, consentimento_origem: f.consentimento_origem || null, consentimento_evidencia: f.consentimento_evidencia || null,
    };
    const q = contato.id ? db.from("wa_contatos").update(dados).eq("id", contato.id).select("id").single() : db.from("wa_contatos").insert(dados).select("id").single();
    const { data, error } = await q;
    if (error) { setSalvando(false); return toast.error(error.code === "23505" ? "Já existe um contato com esse telefone." : error.message); }
    const antes = (contato.grupos ?? []).map((g) => g.id);
    const add = grupos.filter((g) => !antes.includes(g)), rem = antes.filter((g) => !grupos.includes(g));
    if (add.length) await db.from("wa_grupo_membros").insert(add.map((g) => ({ grupo_id: g, contato_id: data.id })));
    if (rem.length) await db.from("wa_grupo_membros").delete().eq("contato_id", data.id).in("grupo_id", rem);
    setSalvando(false); toast.success("Contato salvo."); onSalvo();
  }
  async function excluir() {
    if (!contato.id || !confirm(`Excluir ${contato.nome}? O histórico das campanhas fica anonimizado.`)) return;
    try { await rpc("wa_acao_em_massa", { _ids: [contato.id], _filtros: null, _acao: { tipo: "excluir" } }); toast.success("Contato excluído."); onSalvo(); }
    catch (e) { toast.error((e as Error).message); }
  }

  return (
    <Modal titulo={contato.id ? "Editar contato" : "Novo contato"} onFechar={onFechar} largura="max-w-2xl">
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo id="c-n" label="Nome" obrigatorio><input id="c-n" className={inputCls} maxLength={120} value={f.nome} onChange={(e) => set({ nome: e.target.value })} /></Campo>
          <Campo id="c-t" label="Telefone com DDD" obrigatorio dica="Ex.: (73) 99123-4567. Para outro país, comece com +"><input id="c-t" className={inputCls} inputMode="tel" value={f.telefone} onChange={(e) => set({ telefone: e.target.value })} /></Campo>
          <Campo id="c-c" label="Cidade"><input id="c-c" className={inputCls} list="c-c-l" value={f.cidade} onChange={(e) => set({ cidade: e.target.value })} /><datalist id="c-c-l">{(opcoes?.cidades ?? []).map((x) => <option key={x.v} value={x.v} />)}</datalist></Campo>
          <Campo id="c-b" label="Bairro"><input id="c-b" className={inputCls} list="c-b-l" value={f.bairro} onChange={(e) => set({ bairro: e.target.value })} /><datalist id="c-b-l">{(opcoes?.bairros ?? []).map((x) => <option key={x.v} value={x.v} />)}</datalist></Campo>
          <Campo id="c-u" label="UF"><input id="c-u" className={inputCls} maxLength={2} value={f.uf} onChange={(e) => set({ uf: e.target.value.toUpperCase() })} /></Campo>
          <Campo id="c-k" label="Categoria"><input id="c-k" className={inputCls} list="c-k-l" value={f.categoria} onChange={(e) => set({ categoria: e.target.value })} /><datalist id="c-k-l">{(opcoes?.categorias ?? []).map((x) => <option key={x.v} value={x.v} />)}</datalist></Campo>
          <Campo id="c-e" label="Etiquetas" dica="Separe por vírgula"><input id="c-e" className={inputCls} value={f.etiquetas} onChange={(e) => set({ etiquetas: e.target.value })} /></Campo>
          <Campo id="c-o" label="Origem do cadastro" dica="Ex.: Evento de 03/12, formulário do site"><input id="c-o" className={inputCls} list="c-o-l" value={f.origem} onChange={(e) => set({ origem: e.target.value })} /><datalist id="c-o-l">{(opcoes?.origens ?? []).map((x) => <option key={x.v} value={x.v} />)}</datalist></Campo>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold text-navy">Grupos de disparo</legend>
          <div className="flex flex-wrap gap-2">
            {(opcoes?.grupos ?? []).map((g) => (
              <button key={g.id} type="button" onClick={() => setGrupos(grupos.includes(g.id) ? grupos.filter((x) => x !== g.id) : [...grupos, g.id])}
                className={cn("tap rounded-full border px-3 text-sm font-semibold", grupos.includes(g.id) ? "border-primary bg-primary-soft text-primary" : "border-border bg-card")} aria-pressed={grupos.includes(g.id)}>
                {grupos.includes(g.id) && "✓ "}{g.nome}
              </button>
            ))}
            {!opcoes?.grupos.length && <span className="text-sm text-muted-foreground">Nenhum grupo criado ainda.</span>}
          </div>
        </fieldset>
        <Card className="flex flex-col gap-3 bg-muted/40 p-4">
          <h3 className="flex items-center gap-2 font-display font-bold"><ShieldCheck className="h-5 w-5 text-success" /> Autorização de mensagens (LGPD)</h3>
          <Campo id="c-s" label="Situação" obrigatorio>
            <select id="c-s" className={inputCls} value={f.consentimento} onChange={(e) => set({ consentimento: e.target.value as Consent })}>
              {(Object.keys(CONSENT) as Consent[]).map((k) => <option key={k} value={k}>{CONSENT[k].l}</option>)}
            </select>
          </Campo>
          {(f.consentimento === "autorizado" || f.consentimento_origem) && (
            <Campo id="c-so" label="Origem da autorização" obrigatorio={f.consentimento === "autorizado"} dica="Onde e quando a pessoa aceitou receber mensagens"><input id="c-so" className={inputCls} value={f.consentimento_origem} onChange={(e) => set({ consentimento_origem: e.target.value })} /></Campo>
          )}
          {(f.consentimento === "autorizado" || f.consentimento_evidencia) && (
            <Campo id="c-se" label="Evidência" obrigatorio={contato.consentimento === "revogado" && f.consentimento === "autorizado"} dica={contato.consentimento === "revogado" ? "Esta pessoa pediu para sair. Descreva a NOVA autorização (mín. 10 caracteres)." : "Ex.: ficha assinada, mensagem recebida, gravação do atendimento"}>
              <textarea id="c-se" className={textareaCls} value={f.consentimento_evidencia} onChange={(e) => set({ consentimento_evidencia: e.target.value })} />
            </Campo>
          )}
          {contato.descadastrado_em && <p className="text-sm text-emergency">Pediu para sair em {fDataHora(contato.descadastrado_em)}.</p>}
          {hist.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer font-semibold">Histórico de consentimento ({hist.length})</summary>
              <ul className="mt-2 flex flex-col gap-1">{hist.map((h) => <li key={h.id}><Chip tom={CONSENT[h.situacao as Consent].tom}>{CONSENT[h.situacao as Consent].l}</Chip> {fDataHora(h.created_at)} · {h.canal}{h.origem ? ` · ${h.origem}` : ""}</li>)}</ul>
            </details>
          )}
        </Card>
        <Campo id="c-ob" label="Observações"><textarea id="c-ob" className={textareaCls} maxLength={1000} value={f.observacoes} onChange={(e) => set({ observacoes: e.target.value })} /></Campo>
        <div className="flex flex-wrap gap-2">
          <Btn onClick={salvar} disabled={salvando}>Salvar</Btn><Btn v="ghost" onClick={onFechar}>Cancelar</Btn>
          <span className="flex-1" />
          {contato.id && <Btn v="ghost" className="text-emergency" onClick={excluir}><Trash2 className="h-4 w-4" /> Excluir</Btn>}
        </div>
      </div>
    </Modal>
  );
}

function Duplicados({ onFechar }: { onFechar: () => void }) {
  const [pares, setPares] = useState<{ motivo: string; a: Contato; b: Contato }[] | null>(null);
  const { nivel } = useCentral();
  const carregar = () => rpc<any[]>("wa_possiveis_duplicados").then(setPares).catch((e) => toast.error(e.message));
  useEffect(() => { carregar(); }, []);
  async function mesclar(manter: Contato, remover: Contato) {
    if (!confirm(`Manter "${manter.nome}" (${telefoneBonito(manter.telefone)}) e apagar "${remover.nome}" (${telefoneBonito(remover.telefone)})? Grupos e etiquetas são somados; prevalece a autorização mais restritiva.`)) return;
    try { await rpc("wa_mesclar_contatos", { _manter: manter.id, _remover: remover.id }); toast.success("Contatos mesclados."); carregar(); }
    catch (e) { toast.error((e as Error).message); }
  }
  const linha = (c: Contato) => (
    <div className="min-w-0 flex-1 text-sm"><b>{c.nome}</b><div>{telefoneBonito(c.telefone)}</div><div className="text-xs text-muted-foreground">{c.cidade} · <Chip tom={CONSENT[c.consentimento].tom}>{CONSENT[c.consentimento].l}</Chip></div></div>
  );
  return (
    <Modal titulo="Possíveis duplicados" onFechar={onFechar} largura="max-w-3xl">
      {!pares ? <Carregando /> : pares.length === 0 ? <Vazio icon={Copy} titulo="Nenhum duplicado encontrado" texto="Telefones iguais já são bloqueados no cadastro. Aqui aparecem o mesmo número com e sem o 9 e nomes iguais na mesma cidade." /> : (
        <div className="flex flex-col gap-3">
          {pares.map((p) => (
            <Card key={p.a.id + p.b.id} className="flex flex-col gap-2 p-3">
              <Chip tom="amber" className="self-start">{p.motivo}</Chip>
              <div className="flex flex-col gap-3 sm:flex-row">{linha(p.a)}{linha(p.b)}</div>
              {nivel >= 2 && <div className="flex flex-wrap gap-2"><Btn v="soft" className="min-h-10" onClick={() => mesclar(p.a, p.b)}>Manter o 1º</Btn><Btn v="soft" className="min-h-10" onClick={() => mesclar(p.b, p.a)}>Manter o 2º</Btn></div>}
            </Card>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function useOpcoes(dep = 0) {
  const [o, setO] = useState<Opcoes | null>(null);
  useEffect(() => { rpc<Opcoes>("wa_opcoes_filtro").then(setO).catch(() => {}); }, [dep]);
  return useMemo(() => o, [o]);
}
