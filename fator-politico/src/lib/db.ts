import postgres from "postgres";

type Global = typeof globalThis & { __sql?: postgres.Sql<{ bigint: number }> };
const g = globalThis as Global;

function criar() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não configurada");
  return postgres(url, {
    max: Number(process.env.DB_CONEXOES ?? 10),
    onnotice: () => {},
    types: {
      // ids são bigint; cabem em Number com folga para este sistema
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  }) as unknown as postgres.Sql<{ bigint: number }>;
}

/** Conexão criada no primeiro uso: o build não precisa de banco. */
export const sql = new Proxy((() => {}) as unknown as postgres.Sql<{ bigint: number }>, {
  apply: (_t, _this, args) => (g.__sql ??= criar())(...(args as [never])),
  get: (_t, p) => {
    const s = (g.__sql ??= criar());
    const v = s[p as keyof typeof s] as unknown;
    return typeof v === "function" ? (v as () => unknown).bind(s) : v;
  },
});

export type Tx = postgres.TransactionSql<{ bigint: number }> | postgres.Sql<{ bigint: number }>;
export const json = (v: unknown) => sql.json(v as postgres.JSONValue);
