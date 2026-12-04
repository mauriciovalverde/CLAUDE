import { useState } from "react";
import { CheckCircle2, FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { Aviso, Btn, Campo, Card, Chip, Modal, inputCls, textareaCls } from "@/components/app/kit";
import { db, rpc, type Opcoes } from "@/lib/disparos";
import { CAMPOS_IMPORT, lerCSV, lerVCF, linhasParaContatos, normalizarTelefone, sugerirMapeamento, telefoneBonito, type CampoImport, type LinhaContato } from "@/lib/disparos-import";

const LOTE = 1000;
type Resultado = { recebidos: number; inseridos: number; atualizados: number; ja_existentes_ou_repetidos: number; invalidos: number; descadastrados: number; adicionados_ao_grupo: number; erros: { linha: number; motivo: string }[] };

/** Importação de contatos por Excel (.xlsx), CSV ou VCF, com mapeamento de colunas, consentimento e grupo de destino. */
export function Importar({ opcoes, grupoInicial, onFechar, onConcluido }: { opcoes: Opcoes | null; grupoInicial?: string; onFechar: () => void; onConcluido: () => void }) {
  const [arquivo, setArquivo] = useState<string>("");
  const [tabela, setTabela] = useState<unknown[][] | null>(null);    // planilha/CSV (com cabeçalho)
  const [vcf, setVcf] = useState<LinhaContato[] | null>(null);
  const [mapa, setMapa] = useState<Partial<Record<CampoImport, number>>>({});
  const [op, setOp] = useState({ origem: "", consentimento_padrao: "pendente", evidencia: "", grupo_id: grupoInicial ?? "", novo_grupo: "", atualizar_existentes: false });
  const [progresso, setProgresso] = useState<number | null>(null);
  const [res, setRes] = useState<Resultado | null>(null);

  async function ler(f: File) {
    setArquivo(f.name); setRes(null); setTabela(null); setVcf(null);
    const nome = f.name.toLowerCase();
    try {
      if (nome.endsWith(".vcf")) { const c = lerVCF(await f.text()); setVcf(c); setOp((o) => ({ ...o, origem: o.origem || `Agenda (${f.name})` })); return; }
      let linhas: unknown[][];
      if (nome.endsWith(".xlsx")) {
        const { readSheet } = await import("read-excel-file/browser");
        linhas = (await readSheet(f)) as unknown[][];
      } else if (nome.endsWith(".xls")) {
        return toast.error("Formato .xls antigo: abra no Excel e salve como .xlsx ou CSV.");
      } else linhas = lerCSV(await f.text());
      if (linhas.length < 2) return toast.error("O arquivo não tem linhas de contato.");
      setTabela(linhas); setMapa(sugerirMapeamento(linhas[0].map((x) => String(x ?? ""))));
      setOp((o) => ({ ...o, origem: o.origem || `Importação (${f.name})` }));
    } catch (e) { toast.error(`Não foi possível ler o arquivo: ${(e as Error).message}`); }
  }

  const contatos: LinhaContato[] = vcf ?? (tabela ? linhasParaContatos(tabela, mapa) : []);
  const invalidos = contatos.filter((c) => !normalizarTelefone(c.telefone ?? "")).length;

  async function importar() {
    if (!contatos.length) return toast.error("Nenhum contato para importar.");
    if (mapa.telefone === undefined && !vcf) return toast.error("Indique a coluna do telefone.");
    if (op.consentimento_padrao === "autorizado" && op.evidencia.trim().length < 10) return toast.error("Descreva como esses contatos autorizaram (evidência).");
    let grupo = op.grupo_id;
    if (grupo === "__novo") {
      if (op.novo_grupo.trim().length < 2) return toast.error("Dê um nome ao novo grupo.");
      const { data, error } = await db.from("wa_grupos").insert({ nome: op.novo_grupo.trim(), origem: "importado" }).select("id").single();
      if (error) return toast.error(error.message.includes("wa_grupos_nome") ? "Já existe um grupo com esse nome." : error.message);
      grupo = data.id;
    }
    const total: Resultado = { recebidos: 0, inseridos: 0, atualizados: 0, ja_existentes_ou_repetidos: 0, invalidos: 0, descadastrados: 0, adicionados_ao_grupo: 0, erros: [] };
    setProgresso(0);
    try {
      for (let i = 0; i < contatos.length; i += LOTE) {
        const r = await rpc<Resultado>("wa_importar_contatos", {
          _linhas: contatos.slice(i, i + LOTE),
          _op: { origem: op.origem, consentimento_padrao: op.consentimento_padrao, evidencia: op.evidencia, grupo_id: grupo || null, atualizar_existentes: op.atualizar_existentes },
        });
        (Object.keys(total) as (keyof Resultado)[]).forEach((k) => {
          if (k === "erros") total.erros.push(...r.erros.map((e) => ({ ...e, linha: e.linha + i })));
          else (total[k] as number) += r[k] as number;
        });
        setProgresso(Math.min(contatos.length, i + LOTE));
      }
      setRes(total); onConcluido();
      toast.success(`${total.inseridos} contato(s) importado(s).`);
    } catch (e) { toast.error((e as Error).message); }
    setProgresso(null);
  }

  return (
    <Modal titulo="Importar contatos" onFechar={onFechar} largura="max-w-3xl">
      {res ? (
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 font-display text-lg font-bold"><CheckCircle2 className="h-6 w-6 text-success" /> Importação concluída</p>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            {([["Linhas lidas", res.recebidos], ["Novos contatos", res.inseridos], ["Atualizados", res.atualizados], ["Já existiam / repetidos", res.ja_existentes_ou_repetidos], ["Telefones inválidos", res.invalidos], ["Descadastrados (bloqueados)", res.descadastrados], ...(res.adicionados_ao_grupo ? [["Adicionados ao grupo", res.adicionados_ao_grupo]] : [])] as [string, number][]).map(([l, n]) => (
              <Card key={l} className="p-3"><b className="font-display text-2xl">{n}</b><div className="text-muted-foreground">{l}</div></Card>
            ))}
          </div>
          {res.descadastrados > 0 && <Aviso tom="amber">Alguns números já tinham pedido para sair e continuam bloqueados para envio.</Aviso>}
          {res.erros.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer font-semibold">Linhas recusadas ({res.erros.length})</summary>
              <ul className="mt-2 max-h-48 overflow-y-auto">{res.erros.map((e) => <li key={e.linha}>Linha {e.linha + 1}: {e.motivo}</li>)}</ul>
            </details>
          )}
          <Btn onClick={onFechar} className="self-start">Fechar</Btn>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-center hover:border-primary">
            <FileUp className="h-8 w-8 text-primary" />
            <b>{arquivo || "Escolher arquivo"}</b>
            <span className="text-sm text-muted-foreground">Excel (.xlsx), CSV (separado por ; ou ,) ou VCF (contatos exportados do celular)</span>
            <input type="file" accept=".xlsx,.csv,.txt,.vcf,text/csv,text/vcard,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => e.target.files?.[0] && ler(e.target.files[0])} />
          </label>

          {tabela && (
            <div className="flex flex-col gap-2">
              <h3 className="font-display font-bold">Qual coluna é qual?</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {CAMPOS_IMPORT.map(({ k, l }) => (
                  <label key={k} className="flex flex-col gap-1 text-sm font-semibold text-navy">{l}{k === "telefone" && <span className="text-emergency"> *</span>}
                    <select className={inputCls} value={mapa[k] ?? -1} onChange={(e) => setMapa({ ...mapa, [k]: Number(e.target.value) < 0 ? undefined : Number(e.target.value) })}>
                      <option value={-1}>— não usar —</option>
                      {tabela[0].map((h, i) => <option key={i} value={i}>{String(h ?? `Coluna ${i + 1}`)}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}

          {contatos.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2"><Chip tom="blue">{contatos.length} contato(s) no arquivo</Chip>{invalidos > 0 && <Chip tom="red">{invalidos} telefone(s) inválido(s) serão ignorados</Chip>}</div>
              <div className="overflow-x-auto rounded-xl border border-border text-sm">
                <table className="w-full"><thead className="bg-muted/60 text-left text-xs"><tr><th className="p-2">Nome</th><th className="p-2">Telefone</th><th className="p-2">Cidade</th><th className="p-2">Bairro</th><th className="p-2">Categoria</th><th className="p-2">Etiquetas</th><th className="p-2">Autorizou</th></tr></thead>
                  <tbody>{contatos.slice(0, 5).map((c, i) => {
                    const t = normalizarTelefone(c.telefone ?? "");
                    return <tr key={i} className="border-t border-border"><td className="p-2">{c.nome}</td><td className={t ? "p-2" : "p-2 text-emergency"}>{t ? telefoneBonito(t) : `${c.telefone ?? ""} (inválido)`}</td><td className="p-2">{c.cidade}</td><td className="p-2">{c.bairro}</td><td className="p-2">{c.categoria}</td><td className="p-2">{c.etiquetas}</td><td className="p-2">{c.consentimento}</td></tr>;
                  })}</tbody>
                </table>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="i-o" label="Origem destes contatos" obrigatorio dica="Fica registrada em cada contato (ex.: Evento Jequié 03/12/2026)"><input id="i-o" className={inputCls} value={op.origem} onChange={(e) => setOp({ ...op, origem: e.target.value })} /></Campo>
                <Campo id="i-g" label="Colocar no grupo">
                  <select id="i-g" className={inputCls} value={op.grupo_id} onChange={(e) => setOp({ ...op, grupo_id: e.target.value })}>
                    <option value="">Nenhum</option><option value="__novo">+ Criar novo grupo</option>
                    {(opcoes?.grupos ?? []).map((g) => <option key={g.id} value={g.id}>{g.nome} ({g.n})</option>)}
                  </select>
                </Campo>
                {op.grupo_id === "__novo" && <Campo id="i-ng" label="Nome do novo grupo" obrigatorio><input id="i-ng" className={inputCls} value={op.novo_grupo} onChange={(e) => setOp({ ...op, novo_grupo: e.target.value })} placeholder="Ex.: Grupo 04 — Participantes de Eventos" /></Campo>}
                <Campo id="i-c" label="Autorização (quando a coluna não informar)" obrigatorio>
                  <select id="i-c" className={inputCls} value={op.consentimento_padrao} onChange={(e) => setOp({ ...op, consentimento_padrao: e.target.value })}>
                    <option value="pendente">Sem consentimento registrado (não recebem mensagens)</option>
                    <option value="autorizado">Todos autorizaram receber mensagens</option>
                  </select>
                </Campo>
              </div>
              {op.consentimento_padrao === "autorizado" && (
                <Campo id="i-e" label="Como esses contatos autorizaram?" obrigatorio dica="Ex.: ficha de inscrição com a opção “aceito receber mensagens pelo WhatsApp”, arquivada na secretaria">
                  <textarea id="i-e" className={textareaCls} value={op.evidencia} onChange={(e) => setOp({ ...op, evidencia: e.target.value })} />
                </Campo>
              )}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={op.atualizar_existentes} onChange={(e) => setOp({ ...op, atualizar_existentes: e.target.checked })} /> Atualizar dados de quem já está cadastrado (cidade, bairro, categoria, etiquetas)</label>
              <Aviso>Telefones repetidos no arquivo ou já cadastrados não viram contatos duplicados. Quem já pediu para sair continua bloqueado, e a importação nunca reativa um descadastro.</Aviso>
              <div className="flex flex-wrap items-center gap-2">
                <Btn onClick={importar} disabled={progresso !== null}><Upload className="h-5 w-5" /> {progresso !== null ? `Importando… ${progresso}/${contatos.length}` : `Importar ${contatos.length - invalidos} contato(s)`}</Btn>
                <Btn v="ghost" onClick={onFechar}>Cancelar</Btn>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
