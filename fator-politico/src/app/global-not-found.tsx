import "./site.css";
import type { Metadata } from "next";
import { Logo } from "@/componentes/logo";
export const metadata: Metadata = { title: "Página não encontrada | Fator Político", robots: { index: false } };
export default function N() { return <html lang="pt-BR"><body><header className="cab"><div className="cx"><a href="/" className="logo"><Logo fundo="escuro" /></a></div></header><main className="cx"><header className="tit-pag"><h1>Página não encontrada</h1><p>O endereço pode ter mudado ou o conteúdo saiu do ar.</p></header><p><a className="bt" href="/ultimas/">Ver as últimas notícias</a></p></main></body></html>; }
