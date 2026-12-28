import "./painel.css";
import type { Metadata } from "next";
export const metadata: Metadata = { title: { default: "Painel", template: "%s | Painel Fator Político" }, robots: { index: false, follow: false }, icons: { icon: "/icone.svg" } };
export default function L({ children }: { children: React.ReactNode }) { return <html lang="pt-BR"><body>{children}</body></html>; }
