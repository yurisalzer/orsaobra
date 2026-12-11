import { gereOrganizacaoAtiva, exigirUsuario } from "@/lib/auth/sessao";
import { listarAguardando, listarMembros } from "@/lib/auth/usuarios";
import { executor } from "@/lib/banco/servidor";
import { emailConfigurado, listarCaixaSaida } from "@/lib/email/enviar";
import { GestaoUsuarios } from "./GestaoUsuarios";

export const dynamic = "force-dynamic";

/**
 * Membros da organização ativa e as permissões deles nela. Abre para o
 * gestor da organização ativa e para o administrador geral; este vê também
 * os cadastros aguardando liberação e a caixa de saída de e-mails.
 */
export default async function PaginaUsuarios() {
  const u = await exigirUsuario();
  const org = u.organizacoes.find((o) => o.id === u.organizacaoId)!;
  if (!gereOrganizacaoAtiva(u)) {
    const outras = u.organizacoes.filter((o) => o.gestor && !o.individual);
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Usuários e permissões</h1>
        <p className="text-sm text-slate-600">
          {outras.length
            ? `Você é gestor(a) de ${outras.map((o) => `“${o.nome}”`).join(", ")}. Escolha essa organização no topo da página para administrar os membros dela.`
            : "Esta página é do gestor da organização e do administrador do sistema."}
        </p>
      </div>
    );
  }
  const ex = await executor();
  const [membros, aguardando, emails] = await Promise.all([
    listarMembros(ex, u.organizacaoId),
    u.administrador ? listarAguardando(ex) : Promise.resolve([]),
    u.administrador ? listarCaixaSaida(ex, 30) : Promise.resolve([]),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Usuários e permissões</h1>
      <p className="text-sm text-slate-600">
        Membros de <strong>{org.nome}</strong> e o que cada um pode fazer nesta organização. As mudanças valem imediatamente (na próxima página que o
        usuário abrir) e ficam registradas na auditoria.
        {u.administrador && " Para administrar outra organização, escolha-a no topo da página."}
      </p>
      <GestaoUsuarios membros={membros} aguardando={aguardando} euId={u.id} administrador={u.administrador}
        emails={emails} emailConfigurado={emailConfigurado()} />
    </div>
  );
}
