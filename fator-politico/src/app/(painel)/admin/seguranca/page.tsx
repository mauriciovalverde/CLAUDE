import { exigir, precisa2fa } from "@/lib/auth";
import { sql } from "@/lib/db";
import { decifrar } from "@/lib/cripto";
import { dataHora } from "@/lib/texto";
import { Botao, Caixa, Cp, Et, Tabela, Titulo } from "@/componentes/painel";
import { Copiar, Form } from "@/componentes/painelc";
import { ativarTotp, desligarTotp, encerrarSessoes, prepararTotp, trocarSenha } from "../acoes/sistema";
export const metadata = { title: "Minha segurança" };
export default async function P() {
  const u = await exigir(undefined, { livre2fa: true }), [x] = await sql`select totp_cifrado, totp_ativo from usuarios where id=${u.id}`, ss = await sql`select agente, criado_em from sessoes where usuario_id=${u.id} and expira_em>now() order by criado_em desc`, seg = x!.totp_cifrado && !x!.totp_ativo ? decifrar(x!.totp_cifrado) : null;
  const link = seg && `otpauth://totp/${encodeURIComponent(`Fator Político:${u.email}`)}?secret=${seg}&issuer=${encodeURIComponent("Fator Político")}`;
  return <><Titulo t="Minha segurança" />{precisa2fa(u) && <p className="av al">Seu perfil administra o sistema. Ative o segundo fator para liberar o painel.</p>}
    <Caixa t={<>Segundo fator {x!.totp_ativo ? <Et c="ok">Ativo</Et> : <Et c="al">Desligado</Et>}</>}>{x!.totp_ativo ? (["proprietario", "administrador"].includes(u.papel) ? <p className="m">Obrigatório para o seu perfil.</p> : <Form acao={desligarTotp}><Cp r="Senha atual" n="atual" type="password" required /><div><button className="bt s">Desligar</button></div></Form>) : seg ? <><p>No celular, abra Google Authenticator, Microsoft Authenticator ou outro app do tipo, escolha inserir chave manualmente e digite:</p><p className="pre" style={{ margin: "10px 0", fontSize: 17 }}>{seg.match(/.{1,4}/g)!.join(" ")}</p><div className="lin" style={{ marginBottom: 12 }}><Copiar texto={seg}>Copiar chave</Copiar><a className="bt s p" href={link!}>Abrir no aplicativo deste aparelho</a></div><Form acao={ativarTotp}><Cp r="Código de 6 números" n="codigo" inputMode="numeric" autoComplete="one-time-code" required /><div><button className="bt">Ativar</button></div></Form></> : <Form acao={prepararTotp}><Cp r="Senha atual" n="atual" type="password" autoComplete="current-password" required /><div><button className="bt">Gerar código</button></div></Form>}</Caixa>
    <Caixa t="Trocar senha"><Form acao={trocarSenha} limpar><div className="r"><Cp r="Senha atual" n="atual" type="password" autoComplete="current-password" required /><Cp r="Nova senha (12 letras ou mais)" n="nova" type="password" autoComplete="new-password" minLength={12} required /></div><div><button className="bt s">Trocar</button></div></Form></Caixa>
    <Caixa t="Sessões abertas"><Tabela cols={["Aparelho", "Entrou em"]} linhas={ss.map((s, i) => ({ k: i, c: [s.agente || "Não informado", dataHora(s.criado_em)] }))} /><Botao acao={encerrarSessoes} c="s" confirma="Sair de todos os aparelhos, inclusive deste?">Encerrar todas</Botao></Caixa></>;
}
