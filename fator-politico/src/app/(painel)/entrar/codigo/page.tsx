import { redirect } from "next/navigation";
import { sessao } from "@/lib/auth";
import { Logo } from "@/componentes/logo";
import { Codigo } from "../form";
import { fazerLogout } from "../acoes";
export const metadata = { title: "Segundo fator" };
export default async function E() { const s = await sessao(); if (!s) redirect("/entrar/"); if (s.mfa) redirect("/admin/"); return <main className="login"><h1 className="mk"><Logo fundo="claro" /></h1><div className="cx"><Codigo /></div><form action={fazerLogout}><button className="bt s">Voltar</button></form></main>; }
