import { useState } from "react";
import { Copy, Megaphone, Pencil, Plus, Trash2, Upload, Users, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Card, Carregando, Chip, Modal, Vazio, inputCls, textareaCls } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { db, rpc, type Grupo } from "@/lib/disparos";
import { useOpcoes, CHAVE_SELECAO } from "./Contatos";
import { Importar } from "./Importar";
import { Marca, useCentral } from "./ui";

const CORES = ["#0868D0", "#008A4C", "#C2530A", "#D1252E", "#7C3AED", "#0E7490", "#B45309", "#082F70"];
const EXEMPLOS = ["Grupo 01 — Lideranças de Jequié", "Grupo 02 — Contatos de Salvador", "Grupo 03 — Parceiros Comerciais", "Grupo 04 — Participantes de Eventos", "Grupo 05 — Clientes Cadastrados"];

export function Grupos() {
  const { nivel, ir } = useCentral();
  const [v, setV] = useState(0);
  const opcoes = useOpcoes(v);
  const [editando, setEditando] = useState<Partial<Grupo> | null>(null);
  const [auto, setAuto] = useState(false);
  const [importarEm, setImportarEm] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const recarregar = () => setV((x) => x + 1);
  const grupos = opcoes?.grupos ?? null;

  async function duplicar(g: Grupo) {
    const nome = prompt("Nome da cópia:", `${g.nome} (cópia)`);
    if (!nome) return;
    try { await rpc("wa_duplicar_grupo", { _id: g.id, _nome: nome }); toast.success("Grupo duplicado."); recarregar(); }
    catch (e) { toast.error((e as Error).message.includes("wa_grupos_nome") ? "Já existe um grupo com esse nome." : (e as Error).message); }
  }
  async function excluir(g: Grupo & { n: number }) {
    if (!confirm(`Excluir o grupo "${g.nome}"? Os ${g.n} contatos continuam cadastrados; só a lista é apagada.`)) return;
    const { error } = await db.from("wa_grupos").delete().eq("id", g.id);
    error ? toast.error(error.message) : (toast.success("Grupo excluído."), recarregar());
  }
  async function criarExemplos() {
    const { error } = await db.from("wa_grupos").insert(EXEMPLOS.map((nome, i) => ({ nome, cor: CORES[i] })));
    error ? toast.error(error.message.includes("wa_grupos_nome") ? "Algum desses grupos já existe." : error.message) : (toast.success("Grupos criados. Agora adicione contatos a eles."), recarregar());
  }
  function campanha() {
    sessionStorage.setItem(CHAVE_SELECAO, JSON.stringify({ contatos: [], grupos: sel, filtros: null, excluir: [] }));
    ir("nova");
  }

  return (
    <div className="flex flex-col gap-4">
      <Aviso>Grupos de disparo são <b>listas internas de destinatários</b> do AMPARO. Eles não criam grupos de conversa no WhatsApp: cada pessoa recebe a mensagem individualmente.</Aviso>
      <div className="flex flex-wrap gap-2">
        {nivel >= 2 && <Btn onClick={() => setEditando({ cor: CORES[0] })}><Plus className="h-5 w-5" /> Novo grupo</Btn>}
        {nivel >= 2 && <Btn v="soft" onClick={() => setAuto(true)}><Wand2 className="h-5 w-5" /> Criar automaticamente</Btn>}
        {nivel >= 2 && <Btn v="outline" onClick={() => setImportarEm("")}><Upload className="h-5 w-5" /> Importar lista pronta</Btn>}
        {sel.length > 0 && <Btn v="wa" onClick={campanha}><Megaphone className="h-5 w-5" /> Campanha com {sel.length} grupo(s)</Btn>}
      </div>
      {!grupos ? <Carregando /> : grupos.length === 0 ? (
        <Vazio icon={Users} titulo="Nenhum grupo de disparo ainda" texto="Crie listas como as do exemplo abaixo e adicione contatos a partir da tela Contatos.">
          {nivel >= 2 && <Btn v="soft" onClick={criarExemplos}>Criar os 5 grupos de exemplo</Btn>}
          <ul className="mt-2 text-sm text-muted-foreground">{EXEMPLOS.map((e) => <li key={e}>{e}</li>)}</ul>
        </Vazio>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {grupos.map((g) => (
            <Card key={g.id} className={cn("flex flex-col gap-3 p-4", sel.includes(g.id) && "border-primary")}>
              <div className="flex items-start gap-3">
                <Marca marcado={sel.includes(g.id)} onChange={() => setSel(sel.includes(g.id) ? sel.filter((x) => x !== g.id) : [...sel, g.id])} rotulo={`Selecionar ${g.nome}`} />
                <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: g.cor }} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <b className="block font-display">{g.nome}</b>
                  {g.descricao && <p className="text-sm text-muted-foreground">{g.descricao}</p>}
                  <div className="mt-1 flex flex-wrap gap-1"><Chip tom="blue"><Users className="h-3 w-3" /> {g.n} integrante(s)</Chip>{g.origem && g.origem !== "manual" && <Chip tom="navy">{{ automatico: "Automático", importado: "Importado", duplicado: "Cópia" }[g.origem] ?? g.origem}</Chip>}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Btn v="soft" className="min-h-10 px-3 text-sm" onClick={() => ir("contatos", { grupo: g.id })}>Ver integrantes</Btn>
                {nivel >= 2 && <>
                  <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => setImportarEm(g.id)}><Upload className="h-4 w-4" /> Importar</Btn>
                  <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => setEditando(g)} aria-label={`Editar ${g.nome}`}><Pencil className="h-4 w-4" /></Btn>
                  <Btn v="ghost" className="min-h-10 px-3 text-sm" onClick={() => duplicar(g)} aria-label={`Duplicar ${g.nome}`}><Copy className="h-4 w-4" /></Btn>
                  <Btn v="ghost" className="min-h-10 px-3 text-sm text-emergency" onClick={() => excluir(g)} aria-label={`Excluir ${g.nome}`}><Trash2 className="h-4 w-4" /></Btn>
                </>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editando && <GrupoForm g={editando} onFechar={() => setEditando(null)} onSalvo={() => { setEditando(null); recarregar(); }} />}
      {auto && <Automatico onFechar={() => setAuto(false)} onFeito={() => { setAuto(false); recarregar(); }} />}
      {importarEm !== null && <Importar opcoes={opcoes} grupoInicial={importarEm || "__novo"} onFechar={() => setImportarEm(null)} onConcluido={recarregar} />}
    </div>
  );
}

function GrupoForm({ g, onFechar, onSalvo }: { g: Partial<Grupo>; onFechar: () => void; onSalvo: () => void }) {
  const [f, setF] = useState({ nome: g.nome ?? "", descricao: g.descricao ?? "", cor: g.cor ?? CORES[0] });
  async function salvar() {
    if (f.nome.trim().length < 2) return toast.error("Dê um nome ao grupo.");
    const dados = { nome: f.nome.trim(), descricao: f.descricao.trim() || null, cor: f.cor, atualizado_em: new Date().toISOString() };
    const { error } = g.id ? await db.from("wa_grupos").update(dados).eq("id", g.id) : await db.from("wa_grupos").insert(dados);
    if (error) return toast.error(error.message.includes("wa_grupos_nome") ? "Já existe um grupo com esse nome." : error.message);
    toast.success("Grupo salvo."); onSalvo();
  }
  return (
    <Modal titulo={g.id ? "Editar grupo" : "Novo grupo de disparo"} onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <Campo id="g-n" label="Nome" obrigatorio><input id="g-n" className={inputCls} maxLength={100} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Grupo 01 — Lideranças de Jequié" /></Campo>
        <Campo id="g-d" label="Descrição"><textarea id="g-d" className={textareaCls} maxLength={500} value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
        <fieldset className="flex flex-col gap-2"><legend className="text-sm font-semibold text-navy">Cor</legend>
          <div className="flex flex-wrap gap-2">{CORES.map((c) => <button key={c} type="button" onClick={() => setF({ ...f, cor: c })} className={cn("h-10 w-10 rounded-full border-4", f.cor === c ? "border-navy" : "border-transparent")} style={{ background: c }} aria-label={`Cor ${c}`} aria-pressed={f.cor === c} />)}</div>
        </fieldset>
        <div className="flex gap-2"><Btn onClick={salvar}>Salvar</Btn><Btn v="ghost" onClick={onFechar}>Cancelar</Btn></div>
      </div>
    </Modal>
  );
}

function Automatico({ onFechar, onFeito }: { onFechar: () => void; onFeito: () => void }) {
  const [campo, setCampo] = useState("cidade");
  const [prefixo, setPrefixo] = useState("");
  const [rodando, setRodando] = useState(false);
  async function criar() {
    setRodando(true);
    try { const n = await rpc<number>("wa_grupos_automaticos", { _campo: campo, _prefixo: prefixo || null }); toast.success(`${n} grupo(s) novo(s); os existentes foram atualizados com os novos contatos.`); onFeito(); }
    catch (e) { toast.error((e as Error).message); }
    setRodando(false);
  }
  return (
    <Modal titulo="Criar grupos automaticamente" onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">Cria um grupo para cada valor encontrado nos contatos (ex.: “Contatos de Jequié”, “Contatos de Salvador”). Se o grupo já existir, só acrescenta os contatos que faltam.</p>
        <Campo id="a-c" label="Separar por" obrigatorio>
          <select id="a-c" className={inputCls} value={campo} onChange={(e) => setCampo(e.target.value)}>
            <option value="cidade">Cidade</option><option value="bairro">Bairro</option><option value="categoria">Categoria</option><option value="etiqueta">Etiqueta</option>
          </select>
        </Campo>
        <Campo id="a-p" label="Começo do nome" dica="Vazio = padrão (Contatos de / Bairro / Categoria: / Etiqueta:)"><input id="a-p" className={inputCls} value={prefixo} onChange={(e) => setPrefixo(e.target.value)} /></Campo>
        <div className="flex gap-2"><Btn onClick={criar} disabled={rodando}><Wand2 className="h-4 w-4" /> Criar grupos</Btn><Btn v="ghost" onClick={onFechar}>Cancelar</Btn></div>
      </div>
    </Modal>
  );
}
