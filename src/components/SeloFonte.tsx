export function SeloFonte({ fonte }: { fonte: string }) {
  const cor = fonte === "SINAPI" ? "bg-sky-100 text-sky-900" : fonte === "EMOP" ? "bg-emerald-100 text-emerald-900" : fonte === "SICRO" ? "bg-amber-100 text-amber-900" : fonte === "SCO" ? "bg-rose-100 text-rose-900" : fonte === "SICOR" ? "bg-teal-100 text-teal-900" : fonte === "URBEL" ? "bg-orange-100 text-orange-900" : fonte === "SUDECAP" ? "bg-yellow-100 text-yellow-900" : fonte === "SIURB" ? "bg-indigo-100 text-indigo-900" : fonte === "DER-ES" ? "bg-lime-100 text-lime-900" : fonte === "INFORMADO" ? "bg-slate-200 text-slate-800" : "bg-violet-100 text-violet-900";
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${cor}`}>{fonte === "PROPRIA" ? "PRÓPRIA" : nomeFonte(fonte)}</span>;
}

import { nomeFonte } from "@/lib/referencia/fontes";