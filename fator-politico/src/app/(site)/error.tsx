"use client";
export default function Erro({ reset }: { reset: () => void }) { return <div className="cx"><header className="tit-pag"><h1>Não foi possível abrir a página</h1><p>Houve uma falha do nosso lado.</p></header><button className="bt" onClick={reset}>Tentar de novo</button></div>; }
