import { exigir, PAPEIS, PERMISSOES } from "@/lib/auth";
import { sql } from "@/lib/db";
import { haQuanto } from "@/lib/texto";
import { Caixa, Ck, Cp, Oc, Sel, Tabela, Titulo } from "@/componentes/painel";
import { Form } from "@/componentes/painelc";
import { salvarUsuario } from "../acoes/sistema";
export const metadata = { title: "Usuários e permissões" };
export default async function P() {
  await exigir("usuarios"); const l = await sql`select id, nome, email, papel, autor_id, totp_ativo, ativo, ultimo_acesso from usuarios order by nome`, as = await sql`select id, nome from autores where tipo='pessoa' order by nome`, op = Object.entries(PAPEIS).map(([k, p]) => [k, p.nome] as [string, string]);
  const f = (u?: any) => <Form acao={salvarUsuario} limpar={!u}>{u && <Oc d={{ id: u.id }} />}<div className="r"><Cp r="Nome" n="nome" v={u?.nome} required /><Cp r="E-mail" n="email" type="email" v={u?.email} required /></div><div className="r"><Sel r="Perfil" n="papel" v={u?.papel ?? "jornalista"} op={op} /><Sel r="Página de autor" n="autor_id" v={u?.autor_id} vazio="Nenhuma" op={as.map((a) => [a.id, a.nome])} d="Necessária para colunistas." /><Cp r={u ? "Nova senha (deixe em branco para manter)" : "Senha inicial"} n="senha" type="password" autoComplete="new-password" required={!u} /></div>{u && <><Ck r="Ativo" n="ativo" v={u.ativo} />{u.totp_ativo && <Ck r="Zerar segundo fator (perdeu o aparelho)" n="zerar2fa" />}</>}<div><button className="bt">Salvar</button></div></Form>;
  return <><Titulo t="Usuários e permissões" d="Proprietários e administradores só trabalham com segundo fator ativo." />{l.map((u) => <Caixa key={u.id}><details><summary>{u.nome} <span className="m">{PAPEIS[u.papel as keyof typeof PAPEIS].nome}{!u.ativo && ", desativado"}, {u.totp_ativo ? "com" : "sem"} segundo fator, {u.ultimo_acesso ? `acesso ${haQuanto(u.ultimo_acesso)}` : "nunca entrou"}</span></summary>{f(u)}</details></Caixa>)}<Caixa t="Novo usuário">{f()}</Caixa><Caixa t="O que cada perfil pode fazer"><Tabela cols={["Perfil", "Acessos"]} linhas={Object.entries(PAPEIS).map(([k, p]) => ({ k, c: [<strong key="n">{p.nome}</strong>, p.pode.length === Object.keys(PERMISSOES).length ? "Tudo" : p.pode.map((x) => PERMISSOES[x]).join(", ")] }))} /></Caixa></>;
}
