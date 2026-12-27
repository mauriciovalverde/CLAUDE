import "./env";
import { readdirSync, readFileSync } from "node:fs";
import { sql } from "../src/lib/db";
const dir = "db/migracoes";
await sql`create table if not exists migracoes (nome text primary key, aplicada_em timestamptz not null default now())`;
for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(4242)`;
    if ((await tx`select 1 from migracoes where nome=${f}`).length) return;
    await tx.unsafe(readFileSync(`${dir}/${f}`, "utf8"));
    await tx`insert into migracoes (nome) values (${f})`;
    console.log("aplicada", f);
  });
}
await sql.end();
