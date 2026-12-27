/** Cache curto em memória, por processo, com uma só consulta simultânea por chave. */
const g = globalThis as typeof globalThis & { __mem?: Map<string, { ate: number; v: Promise<unknown> }> };
const m = (g.__mem ??= new Map());
export function memoria<T>(chave: string, segundos: number, f: () => Promise<T>): Promise<T> {
  const a = m.get(chave);
  if (a && a.ate > Date.now()) return a.v as Promise<T>;
  if (m.size > 2000) m.clear();
  const v = f(); m.set(chave, { ate: Date.now() + segundos * 1000, v }); v.catch(() => m.delete(chave));
  return v;
}
export const limparMemoria = () => m.clear();
