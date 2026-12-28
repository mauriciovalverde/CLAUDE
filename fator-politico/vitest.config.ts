import { defineConfig } from "vitest/config";
import path from "node:path";
// O banco dos testes é apagado a cada execução. Nunca aponte TESTE_DATABASE_URL para o banco real.
const banco = process.env.TESTE_DATABASE_URL ?? "postgres://postgres@localhost:5433/fator_teste";
export default defineConfig({ resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } }, test: { include: ["testes/**/*.test.ts"], fileParallelism: false, testTimeout: 20_000, hookTimeout: 40_000, env: { DATABASE_URL: banco, APP_CHAVE: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", SITE_URL: "https://fatorpolitico.com.br", TZ: "UTC" } } });
