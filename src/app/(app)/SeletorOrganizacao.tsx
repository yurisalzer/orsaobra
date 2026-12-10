"use client";

import { useState, useTransition } from "react";
import { acaoTrocarOrganizacao } from "./acoes";

/**
 * Organização ativa. Com uma só, mostra o nome; com mais de uma, permite
 * trocar (a troca volta ao início, porque a página aberta é da organização anterior).
 */
export function SeletorOrganizacao({ organizacoes, ativa }: { organizacoes: { id: string; nome: string }[]; ativa: string }) {
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const nome = organizacoes.find((o) => o.id === ativa)?.nome ?? "";
  if (organizacoes.length <= 1) {
    return <span className="hidden max-w-[16rem] truncate text-xs text-slate-500 md:inline" title={nome}>{nome}</span>;
  }
  return (
    <label className="flex items-center gap-1 text-slate-600">
      <span className="sr-only">Organização</span>
      <select
        value={ativa}
        disabled={pendente}
        aria-label="Organização"
        title={erro ?? "Organização ativa"}
        onChange={(e) => {
          const id = e.target.value;
          setErro(null);
          iniciar(async () => {
            const r = await acaoTrocarOrganizacao(id);
            if (r && !r.ok) setErro(r.erro);
          });
        }}
        className="max-w-[14rem] rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-sm text-slate-700"
      >
        {organizacoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </label>
  );
}
