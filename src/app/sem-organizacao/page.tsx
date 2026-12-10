import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/auth/sessao";
import { acaoSair } from "../(app)/acoes";

/** Usuário logado que não pertence a nenhuma organização ativa. */
export default async function SemOrganizacao() {
  const u = await usuarioAtual();
  if (!u) redirect("/login");
  if (u.organizacaoId) redirect("/");
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="max-w-lg space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-6">
        <h1 className="text-xl font-semibold">Sem organização</h1>
        <p className="text-sm text-slate-700">
          Seu usuário (<strong>{u.email}</strong>) não faz parte de nenhuma organização ativa, por isso não há orçamentos, contratos ou
          cadastros para mostrar. Peça ao gestor da sua organização ou ao administrador do sistema para incluí-lo.
        </p>
        <form action={acaoSair}>
          <button type="submit" className="text-sm text-marca-700 underline">Sair</button>
        </form>
      </div>
    </main>
  );
}
