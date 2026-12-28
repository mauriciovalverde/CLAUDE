import { redirect } from "next/navigation";
import { sessao } from "@/lib/auth";
import { Logo } from "@/componentes/logo";
import { Login } from "./form";
export const metadata = { title: "Entrar" };
export default async function E() { if ((await sessao())?.mfa) redirect("/admin/"); return <main className="login"><h1 className="mk"><Logo fundo="claro" /></h1><div className="cx"><Login /></div></main>; }
