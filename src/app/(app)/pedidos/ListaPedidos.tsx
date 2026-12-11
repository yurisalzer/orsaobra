"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MODELOS_ORGANIZACAO } from "@/lib/auth/permissoes";
import type { PedidoAcesso } from "@/lib/organizacoes/solicitacoes";
import { acaoDecidirPedido } from "./acoes";

export function ListaPedidos({ pedidos }: { pedidos: PedidoAcesso[] }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modelo, setModelo] = useState<Record<string, string>>({});

  const decidir = (p: PedidoAcesso, aprovar: boolean) => {
    const pergunta = aprovar
      ? `Aprovar o acesso de ${p.nome} à organização “${p.organizacao}”? Ele(a) será avisado(a) por e-mail.`
      : `Recusar o pedido de ${p.nome}? Ele(a) será avisado(a) por e-mail.`;
    if (!window.confirm(pergunta)) return;
    iniciar(async () => {
      setErro(null); setAviso(null);
      const r = await acaoDecidirPedido(p.id, aprovar, MODELOS_ORGANIZACAO.find((m) => m.nome === modelo[p.id])?.permissoes ?? []);
      if (!r.ok) return setErro(r.erro);
      setAviso(aprovar ? `Acesso de ${p.nome} aprovado.` : `Pedido de ${p.nome} recusado.`);
      router.refresh();
    });
  };

  return (
    <div className="space-y-3">
      {erro && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
      {aviso && <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}
      {pedidos.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Nenhum pedido de acesso aguardando decisão.</p>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">Usuário</th>
                <th className="px-3 py-2 font-medium">Organização</th>
                <th className="px-3 py-2 font-medium">Pedido em</th>
                <th className="px-3 py-2 font-medium">Decisão</th>
              </tr>
            </thead>
            <tbody>
              {pedidos.map((p) => (
                <tr key={p.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium">{p.nome}</div>
                    <div className="text-xs text-slate-500">{p.email}</div>
                    {(p.cpf || p.telefone) && (
                      <div className="text-xs text-slate-500">{p.cpf && <>CPF {p.cpf}</>}{p.cpf && p.telefone && " · "}{p.telefone && <>Tel. {p.telefone}</>}</div>
                    )}
                  </td>
                  <td className="px-3 py-2">{p.organizacao}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{p.criadoEm}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <select aria-label={`Permissões iniciais — ${p.nome}`} value={modelo[p.id] ?? ""} onChange={(e) => setModelo({ ...modelo, [p.id]: e.target.value })}
                      title="Permissões iniciais na organização" className="mr-1 rounded border border-slate-300 bg-white px-1 py-1 text-xs">
                      <option value="">Sem permissões</option>
                      {MODELOS_ORGANIZACAO.map((m) => <option key={m.nome}>{m.nome}</option>)}
                    </select>
                    <button onClick={() => decidir(p, true)} disabled={pendente} aria-label={`Aprovar ${p.nome}`}
                      className="rounded-md bg-marca-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50">Aprovar</button>{" "}
                    <button onClick={() => decidir(p, false)} disabled={pendente} aria-label={`Recusar ${p.nome}`}
                      className="rounded-md border border-slate-300 px-3 py-1 text-xs disabled:opacity-50">Recusar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
