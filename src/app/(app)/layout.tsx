import { exigirUsuario, gereOrganizacaoAtiva, temPermissao, type Permissao, type UsuarioSessao } from "@/lib/auth/sessao";
import { rotuloPerfil } from "@/lib/auth/permissoes";
import { executor } from "@/lib/banco/servidor";
import { TemaSeletor } from "../TemaSeletor";
import { BuscaTopo } from "./BuscaTopo";
import { MenuLateral, type GrupoMenu, type ItemMenu } from "./MenuLateral";
import { SeletorOrganizacao } from "./SeletorOrganizacao";

type Item = ItemMenu & { permissao?: Permissao; semPermissao?: "ocultar" | "desabilitar"; /** condição extra para aparecer */ se?: boolean };

/** Estrutura do menu; cada item aparece só para quem tem a permissão (ou desabilitado, se assim marcado), e o grupo some se ficar vazio. */
function montarMenu(u: UsuarioSessao): GrupoMenu[] {
  const pode = (i: Item) => i.se !== false && (!i.permissao || temPermissao(u, i.permissao));
  const gestor = u.organizacoes.some((o) => o.gestor && !o.individual);
  const grupo = (rotulo: string, itens: Item[], extra: Partial<GrupoMenu> = {}): GrupoMenu[] => {
    const visiveis: ItemMenu[] = itens
      .filter((i) => pode(i) || i.semPermissao === "desabilitar")
      .map((i) => ({ href: i.href, rotulo: i.rotulo, emBreve: i.emBreve, ...(pode(i) ? {} : { desabilitado: "Disponível apenas para administradores." }) }));
    return visiveis.length || extra.sair ? [{ rotulo, itens: visiveis, ...extra }] : [];
  };
  return [
    ...grupo("Principal", [
      { href: "/", rotulo: "Início" },
      { href: "/orcamentos", rotulo: "Orçamentos", permissao: "ORCAMENTOS_VER" },
      { href: "/composicoes", rotulo: "Composições", permissao: "CONSULTA" },
      { href: "/bdi", rotulo: "BDIs", permissao: "BDI" },
      { href: "/consulta", rotulo: "Consulta de preços", permissao: "CONSULTA" },
      { href: "/contratos", rotulo: "Contratos", permissao: "MEDICOES_VER" },
    ]),
    ...grupo("Cadastros", [
      { href: "/empresas", rotulo: "Empresas", permissao: "MEDICOES_VER" },
      { href: "/cabecalhos", rotulo: "Cabeçalhos", permissao: "CABECALHOS" },
      { href: "/usuarios", rotulo: "Usuários e Permissões", se: gereOrganizacaoAtiva(u) },
      { href: "/pedidos", rotulo: "Pedidos de acesso", se: gestor || temPermissao(u, "USUARIOS") },
      { href: "/organizacoes", rotulo: "Organizações", permissao: "USUARIOS" },
      { href: "/setores", rotulo: "Setores", permissao: "USUARIOS", emBreve: true },
    ]),
    ...grupo("Administrador", [
      { href: "/importacao", rotulo: "Importações", permissao: "IMPORTACAO", semPermissao: "desabilitar" },
      { href: "/teste/reforma-tributaria", rotulo: "Teste: reforma tributária", se: u.administrador },
      { href: "/conta", rotulo: "Minha conta" },
      { href: "/contato", rotulo: "Contato" },
    ], { sair: true }),
  ];
}

export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const u = await exigirUsuario();
  const consulta = temPermissao(u, "CONSULTA");
  const fontes = consulta
    ? await (await executor()).consulta<{ codigo: string; nome: string }>(
      `SELECT DISTINCT f.codigo, f.nome FROM fonte f JOIN base_mensal b ON b.fonte_id = f.id JOIN base_revisao r ON r.base_id = b.id
        WHERE r.status = 'PUBLICADA' AND f.oficial ORDER BY f.nome`,
    )
    : [];
  return (
    <div className="com-menu-lateral flex-1">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white print:hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 lg:px-7">
          <MenuLateral grupos={montarMenu(u)} />
          {consulta ? <BuscaTopo fontes={fontes} /> : <div className="flex-1" />}
          <div className="ml-auto flex items-center gap-3 text-sm">
            <SeletorOrganizacao organizacoes={u.organizacoes} ativa={u.organizacaoId} />
            <TemaSeletor />
            <span className="hidden font-semibold text-slate-800 sm:inline">{u.nome}</span>
            <span className="rounded-full bg-marca-50 px-2 py-0.5 text-xs text-marca-700">{rotuloPerfil(u.permissoes)}</span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-7">{children}</main>
    </div>
  );
}
