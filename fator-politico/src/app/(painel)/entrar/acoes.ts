"use server";
import { redirect } from "next/navigation";
import { entrar, sair, validarCodigo } from "@/lib/auth";
export async function fazerLogin(_: string | null, fd: FormData): Promise<string | null> {
  const r = await entrar(String(fd.get("email") ?? "").slice(0, 200), String(fd.get("senha") ?? "").slice(0, 200));
  if (r === "ok") redirect("/admin/"); if (r === "codigo") redirect("/entrar/codigo/");
  return r === "limite" ? "Muitas tentativas. Aguarde 15 minutos." : "E-mail ou senha incorretos.";
}
export async function enviarCodigo(_: string | null, fd: FormData): Promise<string | null> { if (await validarCodigo(String(fd.get("codigo") ?? "").replace(/\D/g, ""))) redirect("/admin/"); return "Código incorreto, já usado ou tentativas demais. Aguarde o próximo código."; }
export async function fazerLogout() { await sair(); redirect("/entrar/"); }
