import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { MODELOS } from "@/lib/auth/permissoes";
import { criarCadastro } from "@/lib/auth/cadastro";
import { criarUsuario, definirAtivo } from "@/lib/auth/usuarios";
import { ORGANIZACAO_PADRAO_ID, ORGANIZACAO_PADRAO_NOME } from "@/lib/organizacoes/padrao";
import { atualizarOrganizacao, listarOrganizacoes } from "@/lib/organizacoes/servico";
import { limparBanco, prisma } from "./ajuda";

let ex: Executor;
let admin: string;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  await limparBanco();
  admin = (await prisma.usuario.create({ data: { email: "admin@t.com", nome: "Admin", senhaHash: "x", papel: "ADMIN" } })).id;
  await prisma.usuarioPermissao.createMany({ data: MODELOS[2].permissoes.map((permissao) => ({ usuarioId: admin, permissao })) });
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("multiorganização — fundação", () => {
  it("todo registro tem organização dona: o banco não supõe mais a organização padrão (etapa 2)", async () => {
    await expect(ex.consulta(`INSERT INTO obra (nome) VALUES ('Sem dono')`)).rejects.toThrow(/organizacao_id/);
    for (const t of ["obra", "empresa", "bdi_perfil", "cabecalho_relatorio", "item_proprio"]) {
      const [c] = await ex.consulta<{ d: string | null; nulo: string }>(
        `SELECT column_default AS d, is_nullable AS nulo FROM information_schema.columns WHERE table_name = $1 AND column_name = 'organizacao_id'`, [t],
      );
      expect(c, t).toEqual({ d: null, nulo: "NO" });
    }
    await ex.consulta(`INSERT INTO obra (nome, organizacao_id) VALUES ('Escola Municipal', $1)`, [ORGANIZACAO_PADRAO_ID]);
  });

  it("usuário criado pelo administrador entra na organização ativa de quem cria", async () => {
    const id = await criarUsuario(ex, { nome: "Maria", email: "maria@t.com", senha: "SenhaForte2026", permissoes: ["CONSULTA"] }, admin, ORGANIZACAO_PADRAO_ID);
    const m = await prisma.organizacaoMembro.findMany({ where: { usuarioId: id } });
    expect(m).toEqual([expect.objectContaining({ organizacaoId: ORGANIZACAO_PADRAO_ID, gestor: false })]);
  });

  it("autocadastro com o CNPJ da organização só entra nela quando o acesso é liberado", async () => {
    await prisma.organizacao.update({ where: { id: ORGANIZACAO_PADRAO_ID }, data: { cnpj: "11222333000181" } });
    await criarCadastro(ex, {
      nome: "José da Silva", email: "jose@t.com", cpf: "529.982.247-25", telefone: "(22) 99999-0000",
      senha: "SenhaForte2026", confirmacaoSenha: "SenhaForte2026", cnpjOrganizacao: "11.222.333/0001-81", nomeOrganizacao: "Prefeitura",
    }, { ip: null, urlBase: "http://localhost" });
    const jose = await prisma.usuario.findUniqueOrThrow({ where: { email: "jose@t.com" } });
    expect(await prisma.organizacaoMembro.count({ where: { usuarioId: jose.id } })).toBe(0);
    await definirAtivo(ex, jose.id, true, admin);
    expect(await prisma.organizacaoMembro.count({ where: { usuarioId: jose.id, organizacaoId: ORGANIZACAO_PADRAO_ID } })).toBe(1);
    // desativar e reativar não duplica nem remove
    await definirAtivo(ex, jose.id, false, admin);
    await definirAtivo(ex, jose.id, true, admin);
    expect(await prisma.organizacaoMembro.count({ where: { usuarioId: jose.id } })).toBe(1);
    await prisma.organizacao.update({ where: { id: ORGANIZACAO_PADRAO_ID }, data: { cnpj: null } });
  });

  it("lista a organização com contagens e membros", async () => {
    await prisma.organizacaoMembro.create({ data: { organizacaoId: ORGANIZACAO_PADRAO_ID, usuarioId: admin, gestor: true } });
    const [o] = await listarOrganizacoes(ex);
    expect(o).toMatchObject({ id: ORGANIZACAO_PADRAO_ID, nome: ORGANIZACAO_PADRAO_NOME, cnpj: null, obras: 1, empresas: 0 });
    expect(o.membros[0]).toMatchObject({ usuarioId: admin, gestor: true }); // gestores primeiro
    expect(o.membros.map((m) => m.email).sort()).toEqual(["admin@t.com", "jose@t.com", "maria@t.com"]);
  });

  it("edita nome e CNPJ com validação e auditoria", async () => {
    await expect(atualizarOrganizacao(ex, ORGANIZACAO_PADRAO_ID, { nome: "X", cnpj: "" }, admin)).rejects.toThrow(/nome/);
    await expect(atualizarOrganizacao(ex, ORGANIZACAO_PADRAO_ID, { nome: "Prefeitura", cnpj: "11.111.111/1111-11" }, admin)).rejects.toThrow(/CNPJ inválido/);
    await atualizarOrganizacao(ex, ORGANIZACAO_PADRAO_ID, { nome: "  Prefeitura   Municipal de Macaé ", cnpj: "11.222.333/0001-81" }, admin);
    const o = await prisma.organizacao.findUniqueOrThrow({ where: { id: ORGANIZACAO_PADRAO_ID } });
    expect(o).toMatchObject({ nome: "Prefeitura Municipal de Macaé", cnpj: "11222333000181" });
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { acao: "ORGANIZACAO_ALTERADA", entidadeId: ORGANIZACAO_PADRAO_ID } });
    expect(aud.antes).toEqual({ nome: ORGANIZACAO_PADRAO_NOME, cnpj: null });
    expect(aud.depois).toEqual({ nome: "Prefeitura Municipal de Macaé", cnpj: "11222333000181" });
    // o mesmo CNPJ não pode estar em duas organizações
    const outra = await prisma.organizacao.create({ data: { nome: "Outra Prefeitura" } });
    await expect(atualizarOrganizacao(ex, outra.id, { nome: "Outra Prefeitura", cnpj: "11222333000181" }, admin)).rejects.toThrow(/já pertence/);
    // CNPJ em branco volta a "não informado"
    await atualizarOrganizacao(ex, ORGANIZACAO_PADRAO_ID, { nome: "Prefeitura Municipal de Macaé", cnpj: "" }, admin);
    expect((await prisma.organizacao.findUniqueOrThrow({ where: { id: ORGANIZACAO_PADRAO_ID } })).cnpj).toBeNull();
  });

  it("CNPJ de empresa contratada e nome de BDI são únicos dentro de cada organização", async () => {
    const outra = await prisma.organizacao.create({ data: { nome: "Terceira Prefeitura" } });
    const cnpj = "11222333000181";
    const org = ORGANIZACAO_PADRAO_ID;
    await prisma.empresa.create({ data: { razaoSocial: "Construtora A", cnpj, organizacaoId: org } });
    await prisma.empresa.create({ data: { razaoSocial: "Construtora A", cnpj, organizacaoId: outra.id } }); // outra organização: permitido
    await expect(prisma.empresa.create({ data: { razaoSocial: "Construtora A2", cnpj, organizacaoId: org } })).rejects.toThrow(/empresa_cnpj_key|Unique/);
    await prisma.bdiPerfil.create({ data: { nome: "BDI Obras", organizacaoId: org } });
    await prisma.bdiPerfil.create({ data: { nome: "BDI Obras", organizacaoId: outra.id } });
    await expect(prisma.bdiPerfil.create({ data: { nome: "BDI Obras", organizacaoId: org } })).rejects.toThrow(/bdi_perfil_nome_key|Unique/);
  });

  it("CNPJ da organização só aceita 14 dígitos no banco", async () => {
    await expect(prisma.organizacao.create({ data: { nome: "Inválida", cnpj: "12.345" } })).rejects.toThrow(/organizacao_cnpj_check/);
  });
});
