import Link from "next/link";
import { exigir, pode } from "@/lib/auth";
import { sql } from "@/lib/db";
import { config, segredosConfigurados } from "@/lib/config";
import { CANAIS_API, CANAIS_TEXTO } from "@/lib/distribuicao";
import { dataHora } from "@/lib/texto";
import { Caixa, Et, Tabela, Titulo } from "@/componentes/painel";
export const metadata = { title: "Redes sociais" };
export default async function P() {
  const u = await exigir("distribuicao"), c = await config("distribuicao"), s = await segredosConfigurados(), l = await sql`select m.id, m.titulo, m.publicada_em, json_agg(json_build_object('c',d.canal,'s',d.status) order by d.id) d from materias m join distribuicoes d on d.materia_id=m.id where m.status='publicada' group by m.id order by m.publicada_em desc limit 40`;
  const lig: Record<string, boolean> = { telegram: !!s.TELEGRAM_BOT_TOKEN && !!c.telegram_chat, facebook: !!s.FACEBOOK_PAGE_TOKEN && !!c.facebook_pagina, webhook: !!s.WEBHOOK_SEGREDO && !!c.webhook_url };
  return <><Titulo t="Redes sociais" d="Cada matéria publicada ganha textos prontos para todos os canais. Onde há API oficial configurada, dá para enviar daqui.">{pode(u, "config") && <Link className="bt s" href="/admin/configuracoes/?v=canais">Configurar canais</Link>}</Titulo>
    <Caixa t="Canais com envio"><Tabela cols={["Canal", "Situação", "Automático"]} linhas={Object.entries(CANAIS_API).map(([k, n]) => ({ k, c: [n, lig[k] ? <Et key="a" c="ok">Configurado</Et> : <Et key="a">Falta configurar</Et>, c.automatica && c.canais[k] ? "Sim" : "Não"] }))} /><p className="m" style={{ marginTop: 8 }}>WhatsApp, X, Instagram, Reels e Shorts: copie o texto na matéria e publique no aplicativo.</p></Caixa>
    <Caixa t="Matérias recentes"><Tabela cols={["Matéria", "Envios", ""]} vazio="Publique uma matéria para gerar os textos." linhas={l.map((m) => ({ k: m.id, c: [<><strong>{m.titulo}</strong><p className="m">{dataHora(m.publicada_em)}</p></>, <span key="e" className="lin">{m.d.filter((d: any) => d.s !== "pronto").map((d: any) => <Et key={d.c} c={d.s === "enviado" ? "ok" : d.s === "falhou" ? "er" : "al"}>{CANAIS_TEXTO[d.c] ?? "Webhook"}: {d.s}</Et>)}{m.d.every((d: any) => d.s === "pronto") && <span className="m">Nenhum envio pelo painel</span>}</span>, <Link key="l" className="bt s p" href={`/admin/materias/${m.id}/?v=redes`}>Textos</Link>] }))} /></Caixa></>;
}
