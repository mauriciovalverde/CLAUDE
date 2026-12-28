import "./env";
import { sql } from "../src/lib/db";
import { criarHashSenha, token } from "../src/lib/cripto";
// Uso: npm run criar-proprietario -- email@dominio "Nome"        (cria)
//      npm run criar-proprietario -- email@dominio --redefinir   (nova senha e desliga o 2FA: perda do celular)
const [email, nome] = process.argv.slice(2);
if (!email?.includes("@") || !nome) { console.error('Uso: npm run criar-proprietario -- email@dominio "Nome" | --redefinir'); process.exit(1); }
const senha = process.env.SENHA_INICIAL ?? token(12), hash = await criarHashSenha(senha), e = email.toLowerCase();
if (nome === "--redefinir") {
  const r = await sql`update usuarios set senha_hash=${hash}, totp_ativo=false, totp_cifrado=null, falhas=0, bloqueado_ate=null where email=${e} returning id`;
  if (!r.length) { console.error("Usuário não encontrado"); process.exit(1); }
  await sql`delete from sessoes where usuario_id=${r[0]!.id}`;
} else await sql`insert into usuarios (nome,email,senha_hash,papel) values (${nome},${e},${hash},'proprietario')`;
console.log(`Acesso: ${e}\nSenha provisória: ${senha}\nTroque a senha e ligue o 2FA em Painel > Segurança.`);
await sql.end();
