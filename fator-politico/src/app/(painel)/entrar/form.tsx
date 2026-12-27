"use client";
import { useActionState } from "react";
import { enviarCodigo, fazerLogin } from "./acoes";
export function Login() { const [e, a, p] = useActionState(fazerLogin, null); return <form className="f" action={a}><label>E-mail<input name="email" type="email" autoComplete="username" required /></label><label>Senha<input name="senha" type="password" autoComplete="current-password" required /></label>{e && <p className="av er" role="alert">{e}</p>}<button className="bt" disabled={p}>Entrar</button></form>; }
export function Codigo() { const [e, a, p] = useActionState(enviarCodigo, null); return <form className="f" action={a}><label>Código do aplicativo autenticador<input name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus /></label>{e && <p className="av er" role="alert">{e}</p>}<button className="bt" disabled={p}>Confirmar</button></form>; }
