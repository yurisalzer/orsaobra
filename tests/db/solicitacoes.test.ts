/**
 * Multiorganização — etapa 3: cadastro com CNPJ. O CNPJ informado no
 * autocadastro decide entre pedido de acesso (organização existente),
 * pedido de organização nova e usuário individual.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { MODELOS_ORGANIZACAO } from "@/lib/auth/permissoes";
import { confirmarEmail, criarCadastro, type DadosCadastro } from "@/lib/auth/cadastro";
import { definirAtivo, listarAguardando } from "@/lib/auth/usuarios";
import { ORGANIZACAO_PADRAO_ID as MACAE } from "@/lib/organizacoes/padrao";
import { atualizarOrganizacao, contarEspacosIndividuais, listarOrganizacoes } from "@/lib/organizacoes/servico";
import { decidirPedidoAcesso, ehGestor, listarPedidosAcesso, listarPedidosOrganizacaoNova } from "@/lib/organizacoes/solicitacoes";
import { limparBanco, prisma } from "./ajuda";

let ex: Executor;
let admin: string;
let gestorMacae: string;
const CNPJ_MACAE = "75749118000116";
const CNPJ_NOVO = "62527601000104";
const ctx = { ip: null, urlBase: "http://localhost" };

const cadastro = (email: string, cpf: string, extra: Partial<DadosCadastro> = {}) => criarCadastro(ex, {
  nome: `Pessoa ${email.split("@")[0]} Teste`, email, cpf, senha: "SenhaForte2026", confirmacaoSenha: "SenhaForte2026", ...extra,
}, ctx);
const usuario = (email: string) => prisma.usuario.findUniqueOrThrow({ where: { email } });

/** Confirma o e-mail do usuário pelo link registrado no e-mail de confirmação. */
async function confirmar(email: string) {
  const e = await prisma.emailSaida.findFirstOrThrow({ where: { para: email, motivo: "CONFIRMACAO" }, orderBy: { criadoEm: "desc" } });
  const token = /token=([\w-]+)/.exec(e.texto)![1];
  expect(await confirmarEmail(ex, token, ctx.urlBase)).toMatchObject({ ok: true });
}

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  await limparBanco();
  admin = (await prisma.usuario.create({ data: { email: "admin@t.com", nome: "Admin", senhaHash: "x", papel: "ADMIN", emailConfirmadoEm: new Date() } })).id;
  await prisma.usuarioPermissao.create({ data: { usuarioId: admin, permissao: "USUARIOS" } });
  gestorMacae = (await prisma.usuario.create({ data: { email: "gestor@t.com", nome: "Gestora Macaé", senhaHash: "x", emailConfirmadoEm: new Date() } })).id;
  await prisma.organizacao.update({ where: { id: MACAE }, data: { cnpj: CNPJ_MACAE } });
  await prisma.organizacaoMembro.create({ data: { organizacaoId: MACAE, usuarioId: gestorMacae, gestor: true } });
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("cadastro com CNPJ", () => {
  it("valida o CNPJ e o nome da organização", async () => {
    await expect(cadastro("a@t.com", "52601815906", { cnpjOrganizacao: "11.111.111/1111-11", nomeOrganizacao: "X Y" })).rejects.toThrow(/CNPJ da organização inválido/);
    await expect(cadastro("a@t.com", "52601815906", { cnpjOrganizacao: CNPJ_NOVO, nomeOrganizacao: " " })).rejects.toThrow(/nome da organização/);
    await expect(cadastro("a@t.com", "52601815906", { nomeOrganizacao: "Prefeitura" })).rejects.toThrow(/Informe o CNPJ/);
    expect(await prisma.usuario.count({ where: { email: "a@t.com" } })).toBe(0);
  });

  it("sem CNPJ: ao ser liberado pelo administrador, ganha um espaço individual só dele", async () => {
    await cadastro("ind@t.com", "08301661305");
    const u = await usuario("ind@t.com");
    expect(await prisma.solicitacaoOrganizacao.count({ where: { usuarioId: u.id } })).toBe(0);
    expect((await listarAguardando(ex)).find((x) => x.id === u.id)!.solicitacao).toBeNull();
    await confirmar("ind@t.com");
    // aviso vai para o administrador, com o tipo de pedido
    const aviso = await prisma.emailSaida.findFirstOrThrow({ where: { motivo: "NOVO_CADASTRO", para: "admin@t.com" }, orderBy: { criadoEm: "desc" } });
    expect(aviso.texto).toMatch(/usuário individual/);

    await definirAtivo(ex, u.id, true, admin);
    const m = await prisma.organizacaoMembro.findMany({ where: { usuarioId: u.id }, include: { organizacao: true } });
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ gestor: true, organizacao: { tipo: "INDIVIDUAL", cnpj: null, nome: "Espaço individual — Pessoa ind Teste" } });
    // espaço individual não aparece na lista de organizações nem para o administrador, e não recebe CNPJ
    expect((await listarOrganizacoes(ex)).map((o) => o.id)).not.toContain(m[0].organizacaoId);
    expect(await contarEspacosIndividuais(ex)).toBe(1);
    await expect(atualizarOrganizacao(ex, m[0].organizacaoId, { nome: "Outro", cnpj: "" }, admin)).rejects.toThrow(/não encontrada/);
    await expect(prisma.organizacao.update({ where: { id: m[0].organizacaoId }, data: { cnpj: CNPJ_NOVO } })).rejects.toThrow(/organizacao_individual_sem_cnpj/);
    expect(await ehGestor(ex, u.id)).toBe(false); // gestor do próprio espaço não vê "Pedidos de acesso"
    // reativar não cria outro espaço
    await definirAtivo(ex, u.id, false, admin);
    await definirAtivo(ex, u.id, true, admin);
    expect(await prisma.organizacaoMembro.count({ where: { usuarioId: u.id } })).toBe(1);
    expect(await contarEspacosIndividuais(ex)).toBe(1);
  });

  it("CNPJ novo: a organização só existe depois que o administrador libera, e o solicitante vira gestor", async () => {
    await cadastro("nova1@t.com", "18609139034", { cnpjOrganizacao: "62.527.601/0001-04", nomeOrganizacao: "  Prefeitura   de Rio das Ostras " });
    await cadastro("nova2@t.com", "99603082430", { cnpjOrganizacao: CNPJ_NOVO, nomeOrganizacao: "PM Rio das Ostras" });
    const [u1, u2] = [await usuario("nova1@t.com"), await usuario("nova2@t.com")];
    expect(await prisma.organizacao.count({ where: { cnpj: CNPJ_NOVO } })).toBe(0);
    expect(await prisma.solicitacaoOrganizacao.findUniqueOrThrow({ where: { id: (await prisma.solicitacaoOrganizacao.findFirstOrThrow({ where: { usuarioId: u1.id } })).id } }))
      .toMatchObject({ tipo: "NOVA", cnpj: CNPJ_NOVO, nome: "Prefeitura de Rio das Ostras", situacao: "PENDENTE", organizacaoId: null });
    expect((await listarPedidosOrganizacaoNova(ex)).map((p) => p.nome)).toEqual(["Prefeitura de Rio das Ostras", "PM Rio das Ostras"]);
    expect((await listarAguardando(ex)).find((x) => x.id === u1.id)!.solicitacao).toEqual({ tipo: "NOVA", nome: "Prefeitura de Rio das Ostras", cnpj: "62.527.601/0001-04" });

    await confirmar("nova1@t.com");
    await definirAtivo(ex, u1.id, true, admin);
    const org = await prisma.organizacao.findFirstOrThrow({ where: { cnpj: CNPJ_NOVO } });
    expect(org).toMatchObject({ nome: "Prefeitura de Rio das Ostras", tipo: "ORGANIZACAO", ativa: true });
    expect(await prisma.organizacaoMembro.findMany({ where: { organizacaoId: org.id } })).toEqual([expect.objectContaining({ usuarioId: u1.id, gestor: true })]);
    expect(await prisma.solicitacaoOrganizacao.findFirstOrThrow({ where: { usuarioId: u1.id } })).toMatchObject({ situacao: "APROVADA", organizacaoId: org.id, decididoPor: admin });
    expect(await prisma.auditoria.count({ where: { acao: "ORGANIZACAO_CRIADA", entidadeId: org.id } })).toBe(1);
    const email = await prisma.emailSaida.findFirstOrThrow({ where: { para: "nova1@t.com", motivo: "ACESSO_LIBERADO" } });
    expect(email.texto).toMatch(/“Prefeitura de Rio das Ostras”[\s\S]*foi criada[\s\S]*gestor/);
    expect(await ehGestor(ex, u1.id)).toBe(true);

    // o outro pedido com o mesmo CNPJ virou pedido de acesso à organização criada, decidido pelo novo gestor
    expect(await prisma.solicitacaoOrganizacao.findFirstOrThrow({ where: { usuarioId: u2.id } })).toMatchObject({ tipo: "ACESSO", organizacaoId: org.id, situacao: "PENDENTE" });
    expect(await listarPedidosOrganizacaoNova(ex)).toEqual([]);
    await confirmar("nova2@t.com");
    expect(await prisma.emailSaida.count({ where: { para: "nova1@t.com", motivo: "PEDIDO_ACESSO" } })).toBe(1);
    expect((await listarPedidosAcesso(ex, u1.id, false)).map((p) => p.email)).toEqual(["nova2@t.com"]);
  });

  it("CNPJ de organização existente: pedido de acesso aprovado pelo gestor dela", async () => {
    await cadastro("acesso@t.com", "62819482112", { cnpjOrganizacao: CNPJ_MACAE, nomeOrganizacao: "Qualquer nome" });
    const u = await usuario("acesso@t.com");
    expect(await prisma.solicitacaoOrganizacao.findFirstOrThrow({ where: { usuarioId: u.id } })).toMatchObject({ tipo: "ACESSO", organizacaoId: MACAE });
    // antes de confirmar o e-mail, o pedido não aparece para o gestor
    expect(await listarPedidosAcesso(ex, gestorMacae, false)).toEqual([]);
    await confirmar("acesso@t.com");
    const aviso = await prisma.emailSaida.findFirstOrThrow({ where: { para: "gestor@t.com", motivo: "PEDIDO_ACESSO" } });
    expect(aviso.texto).toMatch(/\/pedidos/);
    expect(await prisma.emailSaida.count({ where: { para: "admin@t.com", assunto: { contains: "Pessoa acesso" } } })).toBe(0);

    const pedidos = await listarPedidosAcesso(ex, gestorMacae, false);
    expect(pedidos).toEqual([expect.objectContaining({ email: "acesso@t.com", organizacaoId: MACAE, cpf: "628.194.821-12" })]);
    // o gestor de outra organização não vê nem decide o pedido
    const outroGestor = (await usuario("nova1@t.com")).id;
    expect((await listarPedidosAcesso(ex, outroGestor, false)).map((p) => p.email)).not.toContain("acesso@t.com");
    await expect(decidirPedidoAcesso(ex, pedidos[0].id, true, { id: outroGestor, administrador: false })).rejects.toThrow(/não encontrado/);
    // nem um membro comum
    const membro = (await prisma.usuario.create({ data: { email: "membro@t.com", nome: "Membro", senhaHash: "x" } })).id;
    await prisma.organizacaoMembro.create({ data: { organizacaoId: MACAE, usuarioId: membro } });
    await expect(decidirPedidoAcesso(ex, pedidos[0].id, true, { id: membro, administrador: false })).rejects.toThrow(/não encontrado/);

    await decidirPedidoAcesso(ex, pedidos[0].id, true, { id: gestorMacae, administrador: false }, "http://localhost", MODELOS_ORGANIZACAO[0].permissoes);
    const depois = await usuario("acesso@t.com");
    expect(depois.ativo).toBe(true);
    expect(depois.aprovadoEm).not.toBeNull();
    expect(await prisma.organizacaoMembro.findMany({ where: { usuarioId: u.id } })).toEqual([expect.objectContaining({ organizacaoId: MACAE, gestor: false })]);
    expect(await prisma.usuarioPermissao.count({ where: { usuarioId: u.id } })).toBe(0);
    expect((await prisma.organizacaoPermissao.findMany({ where: { usuarioId: u.id } })).map((p) => p.permissao).sort()).toEqual(["CONSULTA", "MEDICOES_VER", "ORCAMENTOS_VER", "RELATORIOS"]);
    expect(await prisma.emailSaida.count({ where: { para: "acesso@t.com", motivo: "ACESSO_LIBERADO" } })).toBe(1);
    expect(await prisma.auditoria.count({ where: { acao: "ACESSO_ORGANIZACAO_APROVADO", usuarioId: gestorMacae } })).toBe(1);
    // já decidido: não decide de novo
    await expect(decidirPedidoAcesso(ex, pedidos[0].id, false, { id: gestorMacae, administrador: false })).rejects.toThrow(/já decidido/);
    // liberado pelo gestor: reativação posterior pelo administrador não cria espaço individual
    await definirAtivo(ex, u.id, false, admin);
    await definirAtivo(ex, u.id, true, admin);
    expect(await prisma.organizacaoMembro.count({ where: { usuarioId: u.id } })).toBe(1);
  });

  it("pedido de acesso recusado: o usuário continua sem acesso e é avisado", async () => {
    await cadastro("recusado@t.com", "99351819019", { cnpjOrganizacao: CNPJ_MACAE, nomeOrganizacao: "Macaé" });
    await confirmar("recusado@t.com");
    const [p] = await listarPedidosAcesso(ex, gestorMacae, false);
    await decidirPedidoAcesso(ex, p.id, false, { id: gestorMacae, administrador: false });
    const u = await usuario("recusado@t.com");
    expect(u.ativo).toBe(false);
    expect(await prisma.organizacaoMembro.count({ where: { usuarioId: u.id } })).toBe(0);
    expect(await prisma.solicitacaoOrganizacao.findFirstOrThrow({ where: { usuarioId: u.id } })).toMatchObject({ situacao: "RECUSADA", decididoPor: gestorMacae });
    expect(await prisma.emailSaida.count({ where: { para: "recusado@t.com", motivo: "ACESSO_RECUSADO" } })).toBe(1);
    expect(await listarPedidosAcesso(ex, gestorMacae, false)).toEqual([]);
  });

  it("o administrador geral vê e decide pedidos de qualquer organização, e libera pelo cadastro de usuários", async () => {
    await cadastro("viaadmin@t.com", "93786579741", { cnpjOrganizacao: CNPJ_MACAE, nomeOrganizacao: "Macaé" });
    await confirmar("viaadmin@t.com");
    expect((await listarPedidosAcesso(ex, admin, true)).map((p) => p.email)).toContain("viaadmin@t.com");
    const u = await usuario("viaadmin@t.com");
    await definirAtivo(ex, u.id, true, admin);
    expect(await prisma.organizacaoMembro.findMany({ where: { usuarioId: u.id } })).toEqual([expect.objectContaining({ organizacaoId: MACAE, gestor: false })]);
    expect(await prisma.solicitacaoOrganizacao.findFirstOrThrow({ where: { usuarioId: u.id } })).toMatchObject({ situacao: "APROVADA", decididoPor: admin });
    expect((await listarPedidosAcesso(ex, admin, true)).map((p) => p.email)).not.toContain("viaadmin@t.com");
  });

  it("organização sem gestor ativo: o pedido de acesso é avisado ao administrador", async () => {
    const org = await prisma.organizacao.create({ data: { nome: "Prefeitura Sem Gestor", cnpj: "89555979000178" } });
    await cadastro("semgestor@t.com", "54323194897", { cnpjOrganizacao: "89555979000178", nomeOrganizacao: "Prefeitura X" });
    await confirmar("semgestor@t.com");
    const aviso = await prisma.emailSaida.findFirstOrThrow({ where: { para: "admin@t.com", motivo: "NOVO_CADASTRO" }, orderBy: { criadoEm: "desc" } });
    expect(aviso.texto).toMatch(/acesso à organização “Prefeitura Sem Gestor”/);
    expect((await listarPedidosAcesso(ex, admin, true)).map((p) => p.organizacaoId)).toContain(org.id);
  });

  it("no máximo um pedido pendente por usuário", async () => {
    const u = await usuario("semgestor@t.com");
    await expect(prisma.solicitacaoOrganizacao.create({ data: { usuarioId: u.id, tipo: "NOVA", cnpj: CNPJ_NOVO, nome: "Outra" } }))
      .rejects.toThrow(/solicitacao_organizacao_pendente_key|Unique/);
  });
});
