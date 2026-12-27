import Link from "next/link";
export default function NaoEncontrada() { return <div className="cx"><header className="tit-pag"><h1>Página não encontrada</h1><p>O endereço pode ter mudado ou o conteúdo saiu do ar.</p></header><p><Link className="bt" href="/ultimas/">Ver as últimas notícias</Link></p></div>; }
