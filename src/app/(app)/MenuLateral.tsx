"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { acaoSair } from "./acoes";

export interface ItemMenu { href: string; rotulo: string; emBreve?: boolean; /** motivo; o item aparece, mas não abre */ desabilitado?: string }
export interface GrupoMenu { rotulo: string; itens: ItemMenu[]; sair?: boolean }

const ativo = (caminho: string, href: string) => (href === "/" ? caminho === "/" : caminho === href || caminho.startsWith(`${href}/`));

/**
 * Menu lateral fixo (telas largas) ou gaveta aberta pelo botão "Menu" (telas
 * estreitas), com os grupos sempre abertos.
 */
export function MenuLateral({ grupos }: { grupos: GrupoMenu[] }) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  // em tela estreita, o menu fechado fica fora da tela e fora do teclado/leitores de tela
  const [largo, setLargo] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const ver = () => setLargo(mq.matches);
    ver();
    mq.addEventListener("change", ver);
    return () => mq.removeEventListener("change", ver);
  }, []);
  useEffect(() => { setAberto(false); }, [caminho]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-expanded={aberto} aria-controls="menu-lateral"
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-medium text-slate-700 lg:hidden print:hidden">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4"><path fill="currentColor" d="M3 5h14v2H3zm0 4h14v2H3zm0 4h14v2H3z" /></svg>
        Menu
      </button>
      {aberto && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setAberto(false)} aria-hidden="true" />}
      <aside id="menu-lateral" inert={!aberto && !largo}
        className={`menu-lateral fixed inset-y-0 left-0 z-50 w-64 overflow-y-auto px-4 py-5 transition-transform print:hidden ${aberto ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0`}>
        <div className="mb-6 flex items-center gap-2.5 px-1">
          <span className="inline-flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-[#1d5fa8] text-white" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" /></svg>
          </span>
          <div className="min-w-0">
            <p className="font-semibold leading-tight text-white lg:whitespace-nowrap">Orçamento de Obras</p>
            <p className="text-[11px] text-[#9fb6d3]">orca.yws.eng.br</p>
          </div>
          <button type="button" onClick={() => setAberto(false)} className="ml-auto rounded p-1 text-[#cbd5e1] hover:text-white lg:hidden" aria-label="Fechar o menu">✕</button>
        </div>
        <nav aria-label="Menu principal" className="space-y-5 text-sm">
          {grupos.map((g) => (
            <div key={g.rotulo} role="group" aria-labelledby={`grupo-${g.rotulo}`}>
              <p id={`grupo-${g.rotulo}`} className="mb-1.5 px-2.5 text-[11px] font-medium uppercase tracking-wider text-[#7aa0cc]">{g.rotulo}</p>
              <ul className="space-y-0.5">
                {g.itens.map((i) => {
                  const a = ativo(caminho, i.href);
                  return (
                    <li key={i.href}>
                      {i.desabilitado ? (
                        <span role="link" aria-disabled="true" title={i.desabilitado} className="menu-lateral-item block cursor-not-allowed opacity-45">{i.rotulo}</span>
                      ) : (
                        <Link href={i.href} aria-current={a ? "page" : undefined} className={`menu-lateral-item block ${a ? "menu-lateral-ativo" : ""}`}>
                          {i.rotulo}{i.emBreve && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-white/70">em breve</span>}
                        </Link>
                      )}
                    </li>
                  );
                })}
                {g.sair && (
                  <li>
                    <form action={acaoSair}>
                      <button type="submit" className="menu-lateral-item block w-full text-left">Sair</button>
                    </form>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
