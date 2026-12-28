import { connection } from "next/server";
import { exigir, PAPEIS, pode, precisa2fa, type Permissao } from "@/lib/auth";
import { sql } from "@/lib/db";
import { config } from "@/lib/config";
import { Casca } from "@/componentes/painelc";
import { fazerLogout } from "../entrar/acoes";

const MENU: [string, [string, string, Permissao | null][]][] = [
  ["Início", [["/admin/", "Visão geral", null], ["/admin/alertas/", "Notificações", null]]],
  ["Apuração", [["/admin/radar/", "Radar de notícias", "radar"], ["/admin/pautas/", "Pautas", "radar"], ["/admin/fontes/", "Fontes monitoradas", "radar"], ["/admin/concorrencia/", "Concorrência", "radar"]]],
  ["Redação", [["/admin/redacao/", "Redação IA", "radar"], ["/admin/materias/", "Matérias", "redacao"], ["/admin/capa/", "Capa", "capa"], ["/admin/imagens/", "Imagens", "midia"], ["/admin/videos/", "Vídeos", "midia"], ["/admin/categorias/", "Categorias", "taxonomia"], ["/admin/tags/", "Tags", "taxonomia"], ["/admin/autores/", "Autores e colunistas", "taxonomia"], ["/admin/acervo/", "Acervo", "acervo"]]],
  ["Crescimento", [["/admin/audiencia/", "Audiência", "audiencia"], ["/admin/seo/", "SEO", "seo"], ["/admin/google/", "Google e Discover", "audiencia"], ["/admin/distribuicao/", "Redes sociais", "distribuicao"], ["/admin/newsletter/", "Newsletter", "distribuicao"], ["/admin/mensagens/", "Mensagens", "mensagens"]]],
  ["Negócio", [["/admin/publicidade/", "Publicidade", "comercial"], ["/admin/ia/", "Custos da IA", "ia"]]],
  ["Sistema", [["/admin/usuarios/", "Usuários e permissões", "usuarios"], ["/admin/registros/", "Registros", "logs"], ["/admin/configuracoes/", "Configurações", "config"], ["/admin/seguranca/", "Minha segurança", null]]]];
export default async function L({ children }: { children: React.ReactNode }) {
  await connection();
  const u = await exigir(undefined, { livre2fa: true }), so2fa = precisa2fa(u), [n] = await sql`select (select count(*)::int from materias where status='aprovacao') aprov, (select count(*)::int from alertas where not lido) alertas, (select count(*)::int from ia_pedidos p join execucoes e on e.id=p.execucao_id where p.status='aberto' and e.status='aguardando') ia, (select count(*)::int from mensagens where status='nova') msg`, { parada } = await config("publicacao");
  const cont: Record<string, number> = { "/admin/materias/": n!.aprov, "/admin/alertas/": n!.alertas, "/admin/redacao/": n!.ia, "/admin/mensagens/": n!.msg };
  const menu = so2fa ? [{ g: "Primeiro acesso", l: [["/admin/seguranca/", "Minha segurança"] as [string, string]] }] : MENU.map(([g, l]) => ({ g, l: l.filter(([, , p]) => !p || pode(u, p)).map(([h, t]) => [h, t, cont[h]] as [string, string, number?]) })).filter((g) => g.l.length);
  return <Casca menu={menu}>{parada && <p className="av er" role="alert"><strong>Parada de emergência ativa.</strong> Nenhuma publicação automática ou agendada sai até ser desligada na Visão geral.</p>}{children}<footer className="lin" style={{ marginTop: 34 }}><span className="m">{u.nome}, {PAPEIS[u.papel].nome}</span><form action={fazerLogout}><button className="bt s p">Sair</button></form><a className="bt s p" href="/" target="_blank">Ver o site</a></footer></Casca>;
}
