import { exigirUsuario } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { listarOrganizacoes } from "@/lib/organizacoes/servico";
import { ListaOrganizacoes } from "./ListaOrganizacoes";

export const dynamic = "force-dynamic";

export default async function PaginaOrganizacoes() {
  await exigirUsuario("USUARIOS");
  const lista = await listarOrganizacoes(await executor());
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Organizações</h1>
      <p className="text-sm text-slate-600">
        Cada prefeitura, órgão ou empresa terá o seu espaço isolado; as bases oficiais (SINAPI, EMOP, SICRO etc.) são compartilhadas por todas.
        Nesta primeira etapa, todos os dados e usuários pertencem à organização abaixo. A separação dos espaços, o cadastro de novas organizações
        pelo CNPJ e a gestão pelos gestores chegam nas próximas etapas.
      </p>
      <ListaOrganizacoes lista={lista} />
    </div>
  );
}
