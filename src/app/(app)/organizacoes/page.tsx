import { exigirUsuario } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { contarEspacosIndividuais, listarOrganizacoes } from "@/lib/organizacoes/servico";
import { listarPedidosOrganizacaoNova } from "@/lib/organizacoes/solicitacoes";
import Link from "next/link";
import { ListaOrganizacoes } from "./ListaOrganizacoes";

export const dynamic = "force-dynamic";

export default async function PaginaOrganizacoes() {
  await exigirUsuario("USUARIOS");
  const ex = await executor();
  const [lista, pedidos, individuais] = await Promise.all([listarOrganizacoes(ex), listarPedidosOrganizacaoNova(ex), contarEspacosIndividuais(ex)]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Organizações</h1>
      <p className="text-sm text-slate-600">
        Cada prefeitura, órgão ou empresa tem o seu espaço isolado; as bases oficiais (SINAPI, EMOP, SICRO etc.) são compartilhadas por todas.
        Organizações novas nascem do cadastro com CNPJ: quando você libera o usuário em{" "}
        <Link href="/usuarios" className="text-marca-700 underline">Usuários e permissões</Link>, a organização é criada e ele se torna o gestor.
        Quem se cadastra com o CNPJ de uma organização existente pede acesso a ela, e o gestor aprova em “Pedidos de acesso”.
        As permissões valem por organização: o gestor marca as dos membros, passa a função de gestor a outro membro e remove membros em
        “Usuários e permissões”, com a organização escolhida no topo da página. Toda organização mantém ao menos um gestor.
      </p>
      {pedidos.length > 0 && (
        <section aria-label="Pedidos de organização nova" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm">
          <h2 className="font-medium text-amber-900">Pedidos de organização nova ({pedidos.length})</h2>
          <ul className="mt-2 space-y-1 text-amber-900">
            {pedidos.map((p) => (
              <li key={p.id}>
                <strong>{p.nome}</strong> (CNPJ <span className="font-mono">{p.cnpj}</span>) — pedido por {p.usuario} ({p.email}) em {p.criadoEm}
                {!p.emailConfirmado && " · e-mail ainda não confirmado"}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-amber-800">Para aprovar, libere o usuário em “Usuários e permissões”.</p>
        </section>
      )}
      <ListaOrganizacoes lista={lista} />
      <p className="text-xs text-slate-500">
        {espacosIndividuais(individuais)}
      </p>
    </div>
  );
}

const espacosIndividuais = (n: number) => n === 0
  ? "Nenhum usuário individual (cadastrado sem CNPJ)."
  : `${n} ${n === 1 ? "usuário individual usa" : "usuários individuais usam"} o sistema num espaço próprio (cadastro sem CNPJ); esses espaços não aparecem nesta lista.`;
