/**
 * Usuários e permissões (multiorganização — etapa 4): permissões por
 * organização, gestor que administra a própria organização, troca de gestor
 * e bloqueio da retirada do último gestor.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { MODELOS_ORGANIZACAO, possuiPermissao } from "@/lib/auth/permissoes";
import { conferirSenha } from "@/lib/auth/senha";
import {
  criarUsuario, definirAdministrador, definirAtivo, definirGestor, definirPermissao, listarMembros, redefinirSenha, removerMembro, substituirPermissoes,
  type Autor,
} from "@/lib/auth/usuarios";
import { ORGANIZACAO_PADRAO_ID as ORG } from "@/lib/organizacoes/padrao";
import { limparBanco, prisma } from "./ajuda";

let ex: Executor;
let admin: Autor;
let maria: string;
let outra: string;
const LEITOR = MODELOS_ORGANIZACAO[0].permissoes;
const ORCAMENTISTA = MODELOS_ORGANIZACAO[1].permissoes;

const permissoesDe = async (org: string, usuarioId: string) =>
  (await prisma.organizacaoPermissao.findMany({ where: { organizacaoId: org, usuarioId }, orderBy: { permissao: "asc" } })).map((p) => p.permissao);

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  await limparBanco();
  const a = await prisma.usuario.create({ data: { email: "admin@t.com", nome: "Admin", senhaHash: "x", papel: "ADMIN" } });
  admin = { id: a.id, administrador: true };
  await prisma.usuarioPermissao.create({ data: { usuarioId: a.id, permissao: "USUARIOS" } });
  await prisma.organizacaoMembro.create({ data: { organizacaoId: ORG, usuarioId: a.id, gestor: true } });
  outra = (await prisma.organizacao.create({ data: { nome: "Prefeitura Vizinha" } })).id;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("usuários e permissões por organização", () => {
  it("cria usuário na organização com modelo e valida dados", async () => {
    maria = await criarUsuario(ex, { nome: "Maria", email: " Maria@Exemplo.com ", senha: "SenhaForte2026", permissoes: ["ORCAMENTOS_EDITAR"] }, admin.id, ORG);
    const l = (await listarMembros(ex, ORG)).find((u) => u.id === maria)!;
    expect(l).toMatchObject({ email: "maria@exemplo.com", ativo: true, gestor: false, administrador: false, ultimoAcesso: null });
    expect(l.permissoes).toEqual(["ORCAMENTOS_EDITAR", "ORCAMENTOS_VER"]); // dependência incluída
    expect(await prisma.usuarioPermissao.count({ where: { usuarioId: maria } })).toBe(0); // nada global
    // permissões globais não entram por organização
    const z = await criarUsuario(ex, { nome: "Zé", email: "ze@exemplo.com", senha: "SenhaForte2026", permissoes: ["CONSULTA", "USUARIOS", "IMPORTACAO"] }, admin.id, ORG);
    expect(await permissoesDe(ORG, z)).toEqual(["CONSULTA"]);
    await expect(criarUsuario(ex, { nome: "M2", email: "maria@exemplo.com", senha: "SenhaForte2026", permissoes: [] }, admin.id, ORG)).rejects.toThrow(/Já existe/);
    await expect(criarUsuario(ex, { nome: "M3", email: "m3@exemplo.com", senha: "curta", permissoes: [] }, admin.id, ORG)).rejects.toThrow(/10 caracteres/);
    await expect(criarUsuario(ex, { nome: "M4", email: "sem-arroba", senha: "SenhaForte2026", permissoes: [] }, admin.id, ORG)).rejects.toThrow(/E-mail inválido/);
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { acao: "USUARIO_CRIADO", entidadeId: maria } });
    expect(aud.usuarioId).toBe(admin.id);
  });

  it("marca e desmarca permissões na organização, respeitando dependências; auditoria antes/depois", async () => {
    expect(await definirPermissao(ex, ORG, maria, "RELATORIOS", true, admin)).toEqual(["ORCAMENTOS_VER", "ORCAMENTOS_EDITAR", "RELATORIOS"]);
    expect(await definirPermissao(ex, ORG, maria, "COMPOSICOES", true, admin)).toEqual(["CONSULTA", "ORCAMENTOS_VER", "ORCAMENTOS_EDITAR", "RELATORIOS", "COMPOSICOES"]);
    // retirar "Ver orçamentos" retira o que depende dela
    expect(await definirPermissao(ex, ORG, maria, "ORCAMENTOS_VER", false, admin)).toEqual(["CONSULTA", "COMPOSICOES"]);
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { acao: "PERMISSOES_ALTERADAS", entidadeId: maria }, orderBy: { criadoEm: "desc" } });
    expect(aud.depois).toEqual({ organizacaoId: ORG, permissoes: ["CONSULTA", "COMPOSICOES"] });
    expect(await substituirPermissoes(ex, ORG, maria, LEITOR, admin)).toEqual(["CONSULTA", "ORCAMENTOS_VER", "RELATORIOS", "MEDICOES_VER"]);
    // permissões globais não são marcadas por organização
    await expect(definirPermissao(ex, ORG, maria, "USUARIOS", true, admin)).rejects.toThrow(/não é marcada por organização/);
    await expect(definirPermissao(ex, ORG, maria, "IMPORTACAO", true, admin)).rejects.toThrow(/não é marcada por organização/);
  });

  it("as permissões são independentes em cada organização", async () => {
    await prisma.organizacaoMembro.create({ data: { organizacaoId: outra, usuarioId: maria } });
    expect(await substituirPermissoes(ex, outra, maria, ORCAMENTISTA, admin)).toContain("ORCAMENTOS_EDITAR");
    expect(await permissoesDe(ORG, maria)).not.toContain("ORCAMENTOS_EDITAR");
    // quem não é membro da organização: não encontrado
    const [ze] = await prisma.usuario.findMany({ where: { email: "ze@exemplo.com" } });
    await expect(definirPermissao(ex, outra, ze.id, "CONSULTA", true, admin)).rejects.toThrow(/não encontrado nesta organização/);
    // sair da organização leva as permissões dela junto
    await removerMembro(ex, outra, maria, admin);
    expect(await prisma.organizacaoPermissao.count({ where: { organizacaoId: outra, usuarioId: maria } })).toBe(0);
    expect(await permissoesDe(ORG, maria)).toEqual(["CONSULTA", "MEDICOES_VER", "ORCAMENTOS_VER", "RELATORIOS"]);
  });

  it("o gestor administra só a própria organização; membro comum não administra", async () => {
    await definirGestor(ex, ORG, maria, true, admin);
    const gestora: Autor = { id: maria, administrador: false };
    const [ze] = await prisma.usuario.findMany({ where: { email: "ze@exemplo.com" } });
    expect(await definirPermissao(ex, ORG, ze.id, "BDI", true, gestora)).toEqual(["CONSULTA", "BDI"]);
    // a gestora também ajusta as próprias permissões na organização
    expect(await definirPermissao(ex, ORG, maria, "CABECALHOS", true, gestora)).toContain("CABECALHOS");
    // outra organização: não é gestora lá
    await prisma.organizacaoMembro.create({ data: { organizacaoId: outra, usuarioId: ze.id } });
    await expect(definirPermissao(ex, outra, ze.id, "BDI", true, gestora)).rejects.toThrow(/Só o gestor/);
    await expect(removerMembro(ex, outra, ze.id, gestora)).rejects.toThrow(/Só o gestor/);
    // membro comum
    const comum: Autor = { id: ze.id, administrador: false };
    await expect(definirPermissao(ex, ORG, maria, "BDI", false, comum)).rejects.toThrow(/Só o gestor/);
    await expect(definirGestor(ex, ORG, ze.id, true, comum)).rejects.toThrow(/Só o gestor/);
    // espaço individual: o dono é gestor, mas não administra membros por aqui
    const ind = await prisma.organizacao.create({ data: { nome: "Espaço individual — Zé", tipo: "INDIVIDUAL" } });
    await prisma.organizacaoMembro.create({ data: { organizacaoId: ind.id, usuarioId: ze.id, gestor: true } });
    await expect(definirPermissao(ex, ind.id, ze.id, "BDI", true, comum)).rejects.toThrow(/Só o gestor/);
  });

  it("troca de gestor: passa a função e depois a retira de si; o último gestor só sai pelo administrador geral", async () => {
    const gestora: Autor = { id: maria, administrador: false };
    const [ze] = await prisma.usuario.findMany({ where: { email: "ze@exemplo.com" } });
    // o administrador geral deixa de ser gestor; Maria fica como única gestora
    await definirGestor(ex, ORG, admin.id, false, admin);
    await expect(definirGestor(ex, ORG, maria, false, gestora)).rejects.toThrow(/ao menos um gestor/);
    await expect(removerMembro(ex, ORG, maria, gestora)).rejects.toThrow(/ao menos um gestor/);
    expect((await prisma.organizacaoMembro.findUniqueOrThrow({ where: { organizacaoId_usuarioId: { organizacaoId: ORG, usuarioId: maria } } })).gestor).toBe(true);
    // gestor inativo não conta
    await definirGestor(ex, ORG, ze.id, true, gestora);
    await prisma.usuario.update({ where: { id: ze.id }, data: { ativo: false } });
    await expect(definirGestor(ex, ORG, maria, false, gestora)).rejects.toThrow(/ao menos um gestor/);
    await prisma.usuario.update({ where: { id: ze.id }, data: { ativo: true } });
    // passou a função: agora pode retirá-la de si
    await definirGestor(ex, ORG, maria, false, gestora);
    expect(await prisma.auditoria.count({ where: { acao: "GESTOR_RETIRADO", usuarioId: maria } })).toBe(1);
    // e, sem ser gestora, já não administra
    await expect(definirGestor(ex, ORG, maria, true, gestora)).rejects.toThrow(/Só o gestor/);
    // o administrador geral pode retirar o último gestor
    await definirGestor(ex, ORG, ze.id, false, admin);
    expect(await prisma.organizacaoMembro.count({ where: { organizacaoId: ORG, gestor: true } })).toBe(0);
    await definirGestor(ex, ORG, admin.id, true, admin);
  });

  it("administrador geral: só ele marca outro; ninguém retira de si; sempre resta um; tem todas as permissões globais", async () => {
    await expect(definirAdministrador(ex, maria, true, { id: maria, administrador: false })).rejects.toThrow(/administrador do sistema/);
    await expect(definirAdministrador(ex, admin.id, false, admin)).rejects.toThrow(/si mesmo/);
    await expect(definirAtivo(ex, admin.id, false, admin.id)).rejects.toThrow(/próprio usuário/);
    await definirAdministrador(ex, maria, true, admin);
    expect((await listarMembros(ex, ORG)).find((u) => u.id === maria)!.administrador).toBe(true);
    // Maria retira o único outro administrador (permitido: ela continua) e depois é a única
    await definirAdministrador(ex, admin.id, false, { id: maria, administrador: true });
    await expect(definirAtivo(ex, maria, false, admin.id)).rejects.toThrow(/ao menos um usuário ativo/);
    await definirAdministrador(ex, admin.id, true, { id: maria, administrador: true });
    await definirAdministrador(ex, maria, false, admin);
    // a importação de bases segue "Usuários e permissões"
    expect(possuiPermissao(["CONSULTA", "IMPORTACAO"], "IMPORTACAO")).toBe(false);
    expect(possuiPermissao(["USUARIOS"], "IMPORTACAO")).toBe(true);
    // o banco só aceita "Usuários e permissões" como permissão global
    await expect(prisma.usuarioPermissao.create({ data: { usuarioId: maria, permissao: "CONSULTA" } })).rejects.toThrow(/usuario_permissao_valida/);
  });

  it("desativar encerra as sessões; nova senha provisória funciona e desbloqueia", async () => {
    await prisma.sessao.create({ data: { usuarioId: maria, tokenHash: "abc", expiraEm: new Date(Date.now() + 3600_000) } });
    await prisma.usuario.update({ where: { id: maria }, data: { tentativas: 3, bloqueadoAte: new Date(Date.now() + 600_000) } });
    await definirAtivo(ex, maria, false, admin.id);
    expect(await prisma.sessao.count({ where: { usuarioId: maria } })).toBe(0);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: maria } })).ativo).toBe(false);
    await definirAtivo(ex, maria, true, admin.id);
    // reativar não mexe nas permissões
    expect(await permissoesDe(ORG, maria)).toContain("CABECALHOS");
    const senha = await redefinirSenha(ex, maria, admin.id);
    expect(senha).toMatch(/^[A-Za-z][A-Za-z2-9]{2}[2-9][A-Za-z2-9]{8}$/);
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id: maria } });
    expect(await conferirSenha(senha, u.senhaHash)).toBe(true);
    expect(u).toMatchObject({ tentativas: 0, bloqueadoAte: null });
  });
});
