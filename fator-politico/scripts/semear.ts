import "./env";
import { sql } from "../src/lib/db";
import { slugNome } from "../src/lib/texto";
// Idempotente: só acrescenta o que falta, nunca desfaz ajustes feitos no painel.
const cats: [string, string, number, string?][] = [["Política", "politica", 1], ["Economia", "economia", 2], ["Justiça", "justica", 3], ["Eleições", "eleicoes", 4], ["Brasil", "brasil", 5], ["Mundo", "mundo", 6], ["Segurança Pública", "seguranca-publica", 7],
  ["Presidência", "presidencia", 20, "politica"], ["Congresso", "congresso", 21, "politica"], ["Senado", "senado", 22, "politica"], ["Câmara", "camara", 23, "politica"], ["STF", "stf", 24, "justica"], ["Impostos", "impostos", 25, "economia"], ["Contas Públicas", "contas-publicas", 26, "economia"], ["Bahia", "bahia", 27, "brasil"]];
for (const [nome, slug, ordem, pai] of cats) await sql`insert into categorias (nome,slug,ordem,pai_id,no_menu) values (${nome},${slug},${ordem},${pai ? sql`(select id from categorias where slug=${pai})` : null},${!pai}) on conflict (slug) do nothing`;
await sql`insert into autores (nome,slug,tipo,bio) values ('Redação Fator Político','redacao','redacao','Assinatura coletiva das matérias produzidas pela redação do Fator Político, com apoio de inteligência artificial e revisão conforme a política editorial.') on conflict (slug) do nothing`;

type F = [nome: string, site: string, url: string, metodo: string, tipo: string, permissao: string, categoria: string, min: number, prio: number, ativo: boolean, licenca: string, obs?: string];
const EBC = "Agência Brasil: reprodução gratuita com citação da fonte. Confira a política de uso vigente antes de reproduzir trechos longos ou fotos.";
const PUB = "Informação de órgão público. Cite a fonte e confira a política de uso do portal.";
const IMP = "Conteúdo protegido. Uso só interno: título, resumo do feed e link. Nada é reproduzido nem ilustrado com fotos do veículo.";
const CONF = "Inativa até alguém da equipe conferir os termos de uso do veículo. O endereço respondeu em 27/12/2026.";
const fontes: F[] = [
  ["Agência Brasil", "https://agenciabrasil.ebc.com.br", "https://agenciabrasil.ebc.com.br/rss/politica/feed.xml", "rss", "agencia_publica", "texto_integral", "Política", 5, 2, true, EBC],
  ["Agência Brasil: últimas", "https://agenciabrasil.ebc.com.br", "https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml", "rss", "agencia_publica", "texto_integral", "Geral", 5, 2, true, EBC],
  ["Agência Senado", "https://www12.senado.leg.br", "https://www12.senado.leg.br/noticias/rss", "rss", "oficial", "texto_integral", "Senado", 5, 1, true, PUB],
  ["Agência Câmara", "https://www.camara.leg.br", "https://www.camara.leg.br/noticias/rss/ultimas-noticias", "rss", "oficial", "texto_integral", "Câmara", 5, 1, true, PUB],
  ["Câmara: votações (dados abertos)", "https://dadosabertos.camara.leg.br", "https://dadosabertos.camara.leg.br/api/v2/votacoes?idOrgao=180&itens=30&ordem=DESC&ordenarPor=dataHoraRegistro", "api_camara_votacoes", "oficial", "texto_integral", "Câmara", 10, 3, true, "Dados abertos da Câmara dos Deputados."],
  ["Banco Central", "https://www.bcb.gov.br", "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/notasImprensa?ano={ano}", "rss", "oficial", "trecho", "Economia", 15, 3, true, PUB, "{ano} no endereço vira o ano corrente."],
  ["IBGE", "https://agenciadenoticias.ibge.gov.br", "https://servicodados.ibge.gov.br/api/v3/noticias/?qtd=30", "api_ibge", "oficial", "texto_integral", "Economia", 30, 4, true, PUB],
  ["STF", "https://noticias.stf.jus.br", "https://noticias.stf.jus.br/feed/", "rss", "oficial", "trecho", "Justiça", 10, 1, false, PUB, "Em 27/12/2026 o site respondeu 403 (recusa robôs). Peça liberação à assessoria ou use cadastro manual."],
  ["TSE", "https://www.tse.jus.br", "https://www.tse.jus.br/comunicacao/noticias/rss", "rss", "oficial", "trecho", "Eleições", 10, 2, false, PUB, "Em 27/12/2026 o site respondeu 403 (recusa robôs). Peça liberação à assessoria ou use cadastro manual."],
  ["Ministério Público Federal", "https://www.mpf.mp.br", "https://www.mpf.mp.br/", "manual", "oficial", "trecho", "Justiça", 15, 3, false, PUB, "Feed público não localizado. Informe o endereço quando houver."],
  ["Polícia Federal", "https://www.gov.br/pf", "https://www.gov.br/pf/pt-br/assuntos/noticias", "manual", "oficial", "trecho", "Segurança Pública", 15, 3, false, PUB, "Feed público não localizado. Informe o endereço quando houver."],
  ["Diário Oficial da União", "https://www.in.gov.br", "https://www.in.gov.br/", "manual", "oficial", "trecho", "Governo", 60, 3, false, PUB, "Sem RSS. A base completa (INLABS) exige cadastro da empresa."],
  ["Portal da Transparência", "https://portaldatransparencia.gov.br", "https://portaldatransparencia.gov.br/", "manual", "oficial", "trecho", "Contas Públicas", 60, 4, false, PUB, "A API oficial exige chave gratuita, pedida pelo gov.br."],
  ["Metrópoles", "https://www.metropoles.com", "https://www.metropoles.com/feed", "rss", "imprensa", "titulo_link", "Geral", 5, 4, false, IMP, CONF],
  ["Poder360", "https://www.poder360.com.br", "https://www.poder360.com.br/feed/", "rss", "imprensa", "titulo_link", "Política", 5, 4, false, IMP, CONF],
  ["G1 Política", "https://g1.globo.com", "https://g1.globo.com/rss/g1/politica/", "rss", "imprensa", "titulo_link", "Política", 5, 4, false, IMP, CONF],
  ["CNN Brasil", "https://www.cnnbrasil.com.br", "https://www.cnnbrasil.com.br/feed/", "rss", "imprensa", "titulo_link", "Geral", 5, 4, false, IMP, CONF],
  ["Estadão Política", "https://www.estadao.com.br", "https://www.estadao.com.br/arc/outboundfeeds/feeds/rss/sections/politica/", "rss", "imprensa", "titulo_link", "Política", 10, 5, false, IMP, CONF],
  ["O Globo Política", "https://oglobo.globo.com", "https://oglobo.globo.com/rss/oglobo/politica", "rss", "imprensa", "titulo_link", "Política", 10, 5, false, IMP, CONF],
  ["Gazeta do Povo", "https://www.gazetadopovo.com.br", "https://www.gazetadopovo.com.br/feed/rss/republica.xml", "rss", "imprensa", "titulo_link", "Política", 10, 5, false, IMP, CONF],
  ["Revista Oeste", "https://revistaoeste.com", "https://revistaoeste.com/feed/", "rss", "imprensa", "titulo_link", "Política", 10, 5, false, IMP, CONF],
  ["O Antagonista", "https://oantagonista.com.br", "https://oantagonista.com.br/feed/", "rss", "imprensa", "titulo_link", "Política", 10, 5, false, IMP, CONF],
  ["Jovem Pan", "https://jovempan.com.br", "https://jovempan.com.br/feed", "rss", "imprensa", "titulo_link", "Geral", 10, 5, false, IMP, CONF],
  ["UOL Notícias", "https://noticias.uol.com.br", "https://rss.uol.com.br/feed/noticias.xml", "rss", "imprensa", "titulo_link", "Geral", 10, 5, false, IMP, CONF],
];
for (const [nome, site, url, metodo, tipo, permissao, categoria, min, prio, ativo, licenca, obs] of fontes)
  if (!(await sql`select 1 from fontes where nome=${nome}`).length)
    await sql`insert into fontes (nome,site,url,metodo,tipo,permissao,categoria,intervalo_min,prioridade,ativo,concorrente,licenca,observacao) values (${nome},${site},${url},${metodo},${tipo},${permissao},${categoria},${min},${prio},${ativo},${tipo === "imprensa"},${licenca},${obs ?? ""})`;

// Só nome e apelidos, para o radar reconhecer quem é citado. Nenhum dado biográfico: isso a redação verifica e publica.
const ent: [string, string, string[]?][] = [["personagem", "Lula", ["Luiz Inácio Lula da Silva"]], ["personagem", "Jair Bolsonaro", ["Bolsonaro"]], ["personagem", "Alexandre de Moraes", ["Moraes"]], ["personagem", "Flávio Bolsonaro"], ["personagem", "Tarcísio de Freitas", ["Tarcísio"]], ["personagem", "Fernando Haddad", ["Haddad"]], ["personagem", "Hugo Motta"], ["personagem", "Davi Alcolumbre", ["Alcolumbre"]], ["personagem", "Donald Trump", ["Trump"]],
  ["instituicao", "STF", ["Supremo Tribunal Federal", "Supremo"]], ["instituicao", "TSE", ["Tribunal Superior Eleitoral"]], ["instituicao", "Senado Federal", ["Senado"]], ["instituicao", "Câmara dos Deputados", ["Câmara"]], ["instituicao", "Banco Central", ["BC"]], ["instituicao", "Polícia Federal", ["PF"]], ["instituicao", "PGR", ["Procuradoria-Geral da República"]], ["instituicao", "Receita Federal"],
  ["assunto", "Reforma tributária", ["reforma tributária"]], ["assunto", "Banco Master", ["Master"]], ["assunto", "Emendas parlamentares", ["emendas parlamentares"]], ["partido", "PT"], ["partido", "PL"], ["partido", "PSD"], ["partido", "MDB"], ["partido", "União Brasil"], ["partido", "Republicanos"], ["partido", "PP"], ["estado", "Bahia"]];
for (const [tipo, nome, ap] of ent) await sql`insert into entidades (tipo,nome,slug,apelidos) values (${tipo},${nome},${slugNome(nome)},${ap ?? []}) on conflict do nothing`;
console.log("dados iniciais prontos");
await sql.end();
