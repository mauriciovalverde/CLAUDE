import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { segredo, type Provedor } from "../config";

export type Pedido = { modelo: string; sistema: string; usuario: string; esquema: z.ZodType; esforco: "low" | "medium" | "high"; maxSaida: number };
export type Resposta = { texto: string; modelo: string; entrada: number; saida: number; cacheLida: number; cacheEscrita: number };
export class ErroIA extends Error { constructor(m: string, public definitivo = false, public uso?: Resposta) { super(m); } }

const chaveDe = async (n: Parameters<typeof segredo>[0], rotulo: string) => { const c = await segredo(n); if (!c) throw new ErroIA(`Credencial de ${rotulo} não configurada`, true); return c; };
async function post(url: string, cab: Record<string, string>, corpo: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...cab }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(300_000) });
  const t = await r.text();
  if (!r.ok) throw new ErroIA(`HTTP ${r.status}: ${t.slice(0, 300)}`, [400, 401, 403, 404].includes(r.status));
  return JSON.parse(t);
}

const adaptadores: Record<Exclude<Provedor, "assistida">, (p: Pedido) => Promise<Resposta>> = {
  async anthropic(p) {
    const cliente = new Anthropic({ apiKey: await chaveDe("ANTHROPIC_API_KEY", "Claude"), maxRetries: 2 });
    let r;
    try {
      r = await cliente.beta.messages.create({
        model: p.modelo, max_tokens: p.maxSaida,
        // Se o filtro de segurança do modelo recusar, a própria API tenta o modelo reserva na mesma chamada.
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        system: [{ type: "text", text: p.sistema, cache_control: { type: "ephemeral" } }],
        output_config: { effort: p.esforco, format: zodOutputFormat(p.esquema as never) as never },
        messages: [{ role: "user", content: p.usuario }],
      });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new ErroIA("Claude: limite de requisições atingido");
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.BadRequestError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError) throw new ErroIA(`Claude: ${e.message}`, true);
      throw e;
    }
    const uso: Resposta = { texto: r.content.map((b) => (b.type === "text" ? b.text : "")).join(""), modelo: r.model, entrada: r.usage.input_tokens, saida: r.usage.output_tokens, cacheLida: r.usage.cache_read_input_tokens ?? 0, cacheEscrita: r.usage.cache_creation_input_tokens ?? 0 };
    if (r.stop_reason !== "end_turn") throw new ErroIA(`Claude parou sem resposta utilizável (${r.stop_reason})`, r.stop_reason === "refusal", uso);
    return uso;
  },
  async openai(p) {
    const j = await post("https://api.openai.com/v1/chat/completions", { authorization: `Bearer ${await chaveDe("OPENAI_API_KEY", "OpenAI")}` }, {
      model: p.modelo, max_completion_tokens: p.maxSaida, messages: [{ role: "system", content: p.sistema }, { role: "user", content: p.usuario }],
      response_format: { type: "json_schema", json_schema: { name: "resposta", strict: true, schema: z.toJSONSchema(p.esquema) } } });
    return lerOpenAI(j, p.modelo);
  },
  async compativel(p) {
    const base = (await chaveDe("COMPATIVEL_URL", "serviço compatível (endereço)")).replace(/\/$/, "");
    const k = await segredo("COMPATIVEL_API_KEY");
    const j = await post(`${base}/chat/completions`, k ? { authorization: `Bearer ${k}` } : {}, {
      model: p.modelo, max_tokens: p.maxSaida, messages: [{ role: "system", content: `${p.sistema}\n\nResponda só com JSON neste esquema:\n${JSON.stringify(z.toJSONSchema(p.esquema))}` }, { role: "user", content: p.usuario }], response_format: { type: "json_object" } });
    return lerOpenAI(j, p.modelo);
  },
  async gemini(p) {
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(p.modelo)}:generateContent`, { "x-goog-api-key": await chaveDe("GEMINI_API_KEY", "Gemini") }, {
      systemInstruction: { parts: [{ text: p.sistema }] }, contents: [{ role: "user", parts: [{ text: p.usuario }] }],
      generationConfig: { maxOutputTokens: p.maxSaida, responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(p.esquema) } });
    const u = j.usageMetadata ?? {}, uso: Resposta = { texto: (j.candidates?.[0]?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? "").join(""), modelo: p.modelo, entrada: (u.promptTokenCount ?? 0) - (u.cachedContentTokenCount ?? 0), saida: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), cacheLida: u.cachedContentTokenCount ?? 0, cacheEscrita: 0 };
    if (j.candidates?.[0]?.finishReason !== "STOP") throw new ErroIA(`Gemini parou: ${j.candidates?.[0]?.finishReason ?? j.promptFeedback?.blockReason ?? "sem resposta"}`, false, uso);
    return uso;
  },
};
function lerOpenAI(j: any, modelo: string): Resposta {
  const c = j.choices?.[0], u = j.usage ?? {}, lida = u.prompt_tokens_details?.cached_tokens ?? 0;
  const uso: Resposta = { texto: c?.message?.content ?? "", modelo, entrada: (u.prompt_tokens ?? 0) - lida, saida: u.completion_tokens ?? 0, cacheLida: lida, cacheEscrita: 0 };
  if (c?.finish_reason !== "stop" || c?.message?.refusal) throw new ErroIA(`Modelo parou: ${c?.message?.refusal ?? c?.finish_reason ?? "sem resposta"}`, false, uso);
  return uso;
}
export const chamarProvedor = (prov: Exclude<Provedor, "assistida">, p: Pedido) => adaptadores[prov](p);
