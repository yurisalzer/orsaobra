import { exigirUsuario, temPermissao } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { listarPedidosAcesso } from "@/lib/organizacoes/solicitacoes";
import { ListaPedidos } from "./ListaPedidos";

export const dynamic = "force-dynamic";

/** Pedidos de acesso às organizações de que o usuário é gestor (o administrador geral vê todos). */
export default async function PaginaPedidos() {
  const u = await exigirUsuario();
  const administrador = temPermissao(u, "USUARIOS");
  const gestor = u.organizacoes.some((o) => o.gestor && !o.individual);
  if (!administrador && !gestor) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Pedidos de acesso</h1>
        <p className="text-sm text-slate-600">Esta página é dos gestores das organizações.</p>
      </div>
    );
  }
  const pedidos = await listarPedidosAcesso(await executor(), u.id, administrador);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Pedidos de acesso</h1>
      <p className="text-sm text-slate-600">
        Pessoas que se cadastraram com o CNPJ {administrador ? "de uma organização" : "da sua organização"} e confirmaram o e-mail.
        Ao aprovar, o usuário passa a entrar no sistema como membro da organização. As funcionalidades que ele poderá usar continuam sendo
        definidas pelo administrador do sistema, que é avisado por e-mail.
      </p>
      <ListaPedidos pedidos={pedidos} />
    </div>
  );
}
