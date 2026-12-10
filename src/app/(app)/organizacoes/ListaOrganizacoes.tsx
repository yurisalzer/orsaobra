"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Organizacao } from "@/lib/organizacoes/servico";
import { acaoAtualizarOrganizacao } from "./acoes";

const campo = "w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm";
const formatarCnpj = (d: string) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

function Editor({ org, aoFechar }: { org: Organizacao; aoFechar: () => void }) {
  const [nome, setNome] = useState(org.nome);
  const [cnpj, setCnpj] = useState(org.cnpj ? formatarCnpj(org.cnpj) : "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const salvar = () => iniciar(async () => {
    setErro(null);
    const r = await acaoAtualizarOrganizacao({ id: org.id, nome, cnpj });
    if (!r.ok) return setErro(r.erro);
    aoFechar();
    router.refresh();
  });
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-marca-200 bg-marca-50/40 p-4">
      <label className="block text-sm">Nome
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={160} className={campo} />
      </label>
      <label className="block text-sm">CNPJ (deixe em branco se ainda não souber)
        <input value={cnpj} onChange={(e) => setCnpj(e.target.value)} maxLength={18} inputMode="numeric" placeholder="00.000.000/0000-00" className={campo} />
      </label>
      {erro && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
      <div className="flex gap-2">
        <button onClick={salvar} disabled={pendente} className="rounded-md bg-marca-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pendente ? "Salvando…" : "Salvar organização"}</button>
        <button onClick={aoFechar} disabled={pendente} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
      </div>
    </div>
  );
}

export function ListaOrganizacoes({ lista }: { lista: Organizacao[] }) {
  const [editando, setEditando] = useState<string | null>(null);
  if (!lista.length) return <p className="text-sm text-slate-500">Nenhuma organização cadastrada.</p>;
  return (
    <div className="space-y-4">
      {lista.map((o) => (
        <section key={o.id} aria-label={o.nome} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{o.nome}</h2>
              <p className="text-sm text-slate-600">
                CNPJ: {o.cnpj ? <span className="font-mono">{formatarCnpj(o.cnpj)}</span> : <span className="text-amber-800">não informado</span>}
                {" · "}{o.obras} {o.obras === 1 ? "obra" : "obras"} · {o.empresas} {o.empresas === 1 ? "empresa contratada" : "empresas contratadas"}
                {!o.ativa && " · inativa"}
              </p>
            </div>
            {editando !== o.id && (
              <button onClick={() => setEditando(o.id)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Editar nome e CNPJ</button>
            )}
          </div>
          {editando === o.id && <Editor org={o} aoFechar={() => setEditando(null)} />}
          <h3 className="mt-4 text-sm font-medium">Membros ({o.membros.length})</h3>
          {o.membros.length ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-slate-600"><th className="py-1.5 pr-3 font-medium">Nome</th><th className="py-1.5 pr-3 font-medium">E-mail</th><th className="py-1.5 pr-3 font-medium">Papel</th><th className="py-1.5 font-medium">Situação</th></tr></thead>
                <tbody>
                  {o.membros.map((m) => (
                    <tr key={m.usuarioId} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3">{m.nome}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{m.email}</td>
                      <td className="py-1.5 pr-3">{m.gestor ? <span className="rounded-full bg-marca-50 px-2 py-0.5 text-xs text-marca-700">Gestor</span> : "Membro"}</td>
                      <td className="py-1.5">{m.ativo ? "Ativo" : <span className="text-slate-500">Inativo</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="mt-1 text-sm text-slate-500">Nenhum membro.</p>}
        </section>
      ))}
    </div>
  );
}
