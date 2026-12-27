import { redirect } from "next/navigation";
import { sessao } from "@/lib/auth";
import { Login } from "./form";
export const metadata = { title: "Entrar" };
export default async function E() { if ((await sessao())?.mfa) redirect("/admin/"); return <main className="login"><h1 className="mk">FATOR<b>×</b>POLÍTICO</h1><div className="cx"><Login /></div></main>; }
