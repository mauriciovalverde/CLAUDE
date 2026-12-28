import { sql, json } from "./db";
import { emAlta } from "./pautas";
import { gastos } from "./ia/chamar";
import { config } from "./config";

export async function resumo(horas = 24) {
  const [g] = await sql`select count(*)::int visualizacoes, count(distinct visitante)::int visitantes, coalesce(avg(segundos) filter (where materia_id is not null and segundos>0),0)::float segundos, coalesce(avg(rolagem) filter (where materia_id is not null),0)::float rolagem from visitas where quando > now()-${horas}*interval '1 hour'`;
  const [ant] = await sql`select count(*)::int visualizacoes, count(distinct visitante)::int visitantes from visitas where quando between now()-${horas * 2}*interval '1 hour' and now()-${horas}*interval '1 hour'`;
  const [v] = await sql`select count(distinct visitante)::int agora from visitas where visto_em > now()-interval '5 minutes'`;
  return { visualizacoes: g!.visualizacoes as number, visitantes: g!.visitantes as number, segundos: g!.segundos as number, rolagem: g!.rolagem as number, antes: ant as unknown as { visualizacoes: number; visitantes: number }, agora: v!.agora as number };
}
export const maisLidas = (horas = 24, n = 10) => sql<{ id: number; titulo: string; slug: string; cat: string; leituras: number; antes: number; segundos: number }[]>`
  select m.id, m.titulo, m.slug, c.slug cat, count(*)::int leituras, coalesce(avg(nullif(v.segundos,0)),0)::int segundos, (select count(*)::int from visitas x where x.materia_id=m.id and x.quando between now()-${horas * 2}*interval '1 hour' and now()-${horas}*interval '1 hour') antes
  from visitas v join materias m on m.id=v.materia_id join categorias c on c.id=m.categoria_id where v.quando > now()-${horas}*interval '1 hour' and m.status='publicada' group by m.id, c.slug order by leituras desc limit ${n}`;
export const vitais = () => sql<{ metrica: string; p75: number; n: number }[]>`select metrica, percentile_cont(0.75) within group (order by valor)::float p75, count(*)::int n from vitais where quando > now()-interval '28 days' group by metrica`;

export async function relatorioDiario() {
  const r = await resumo(), lidas = await maisLidas(24, 5), g = await gastos(), alta = await emAlta(24, 5), rec: string[] = [];
  const naoCobertas = await sql`select titulo, pontuacao from pautas where status='nova' and ultimo_em > now()-interval '24 hours' and pontuacao >= 65 order by pontuacao desc limit 5`;
  const fracas = await sql`select id, titulo, seo_pontos from materias where status='publicada' and publicada_em > now()-interval '7 days' and seo_pontos < 70 order by seo_pontos limit 5`;
  const [t] = await sql`select count(*) filter (where status='publicada' and publicada_em > now()-interval '24 hours')::int publicadas, count(*) filter (where status='aprovacao')::int aguardando, count(*) filter (where alerta_fonte<>'')::int alertas from materias`;
  if (t!.aguardando) rec.push(`${t!.aguardando} matéria(s) esperam aprovação.`);
  if (t!.alertas) rec.push(`${t!.alertas} matéria(s) usam fonte que mudou ou se retratou: reveja.`);
  if (!t!.publicadas) rec.push("Nada foi publicado nas últimas 24 horas.");
  for (const p of naoCobertas) rec.push(`Pauta sem cobertura (${p.pontuacao}/100): ${p.titulo}`);
  for (const f of fracas) rec.push(`SEO em ${f.seo_pontos}/100: ${f.titulo}`);
  for (const l of lidas) if (l.leituras > 20 && l.leituras > l.antes * 2) rec.push(`Em crescimento, vale desdobrar: ${l.titulo}`);
  const c = await config("ia"); if (c.limite_mes_usd && g.mes > c.limite_mes_usd * 0.7) rec.push(`IA já usou US$ ${g.mes.toFixed(2)} do limite mensal de US$ ${c.limite_mes_usd.toFixed(2)}.`);
  const dados = { audiencia: r, maisLidas: lidas, emAlta: alta, producao: t, gastoIaDia: g.dia, recomendacoes: rec };
  await sql`insert into relatorios (dia,dados) values ((now() at time zone 'America/Sao_Paulo')::date, ${json(dados)}) on conflict (dia) do update set dados=excluded.dados, criado_em=now()`;
  return dados;
}
