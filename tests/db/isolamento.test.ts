/**
 * Multiorganização — etapa 2 (isolamento): usuários de uma organização não
 * leem nem alteram dados de outra, nem usam registros dela como referência.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { acessoA, acessoRevisao, definirAcesso, idsComAcesso, listarCompartilhamento } from "@/lib/acesso";
import { criarContratoDaPlanilha, listarContratos, revisoesParaContrato } from "@/lib/contratos/servico";
import { alterarEmpresa, carregarEmpresa, criarEmpresa, definirEmpresaAtiva, empresasParaContrato, listarEmpresas, type DadosEmpresa } from "@/lib/empresas/servico";
import { painelInicio } from "@/lib/inicio";
import { MODELOS, type Permissao } from "@/lib/auth/permissoes";
import { arquivarPerfil, listarPerfis, salvarPerfil } from "@/lib/orcamento/bdi";
import { conferirCodigos } from "@/lib/orcamento/importar/servidor";
import { alterarObra, criarObra, criarOrcamento, duplicarOrcamento, fecharRevisao, lerObra, listarOrcamentos, carregarRevisao } from "@/lib/orcamento/servico";
import { ORGANIZACAO_PADRAO_ID as A } from "@/lib/organizacoes/padrao";
import { exigirDaOrganizacao, itensDeOutraOrganizacao, organizacaoDe } from "@/lib/organizacoes/escopo";
import { buscarItens } from "@/lib/referencia/busca";
import { usadoEm } from "@/lib/referencia/item";
import { listarProprios, registrarCotacao, salvarComposicaoPropria, salvarInsumoProprio } from "@/lib/referencia/proprios";
import { arquivarCabecalho, cabecalhoDaObra, listarCabecalhos, salvarCabecalho } from "@/lib/relatorios/cabecalhos";
import { prisma } from "./ajuda";
import { carregarAmostras } from "./carga";

let ex: Executor;
let B: string;
const ADMIN = MODELOS[2].permissoes as Permissao[];
const EDITOR: Permissao[] = ["ORCAMENTOS_VER", "ORCAMENTOS_EDITAR", "MEDICOES_VER", "MEDICOES_EDITAR"];
const u: Record<"adminA" | "anaA" | "adminB" | "beatrizB", { id: string; permissoes: Permissao[]; organizacaoId: string }> = {} as never;
const a = {} as { obra: string; orcamento: string; revisao: string; contrato: string; empresa: string; bdi: string; cabecalho: string; insumo: string; composicao: string };
let revEmop: string;

class Erro extends Error {}
const CNPJ = "11.222.333/0001-81";
const empresa = (razaoSocial: string): DadosEmpresa => ({
  razaoSocial, cnpj: CNPJ,
  responsaveis: [{ nome: "Maria Souza", titulo: null, conselho: "CREA", registro: "2012345678", ufRegistro: "RJ", cpf: null, email: null, telefone: null, principal: true }],
});
const planilha = {
  arquivo: "p.xlsx", grupos: [{ chave: "g", titulo: "G", paiChave: null }],
  itens: [{ grupoChave: "g", numero: "1", codigo: null, fonte: null, descricao: "Item", unidade: "UN", quantidade: "1", precoUnitario: "10", total: null }],
};

async function usuario(nome: string, org: string, permissoes: Permissao[]) {
  const x = await prisma.usuario.create({ data: { email: `${nome}@iso.t`, nome, senhaHash: "x", emailConfirmadoEm: new Date() } });
  await prisma.organizacaoMembro.create({ data: { organizacaoId: org, usuarioId: x.id } });
  // "Usuários e permissões" é global (administrador geral); as demais, por organização
  if (permissoes.includes("USUARIOS")) await prisma.usuarioPermissao.create({ data: { usuarioId: x.id, permissao: "USUARIOS" } });
  await prisma.organizacaoPermissao.createMany({ data: permissoes.filter((p) => p !== "USUARIOS" && p !== "IMPORTACAO").map((permissao) => ({ organizacaoId: org, usuarioId: x.id, permissao })) });
  return { id: x.id, permissoes, organizacaoId: org };
}

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  revEmop = (await carregarAmostras(ex)).revisoes.EMOP;
  B = (await prisma.organizacao.create({ data: { nome: "Prefeitura de Outra Cidade" } })).id;
  u.adminA = await usuario("adminA", A, ADMIN);
  u.anaA = await usuario("anaA", A, EDITOR);
  u.adminB = await usuario("adminB", B, ADMIN);
  u.beatrizB = await usuario("beatrizB", B, EDITOR);

  // dados da organização A (Macaé)
  a.cabecalho = await salvarCabecalho(ex, { nome: "Timbre Macaé", linhas: ["Prefeitura Municipal de Macaé"], padrao: true }, u.adminA.id, A);
  a.bdi = await salvarPerfil(ex, { nome: "BDI Obras", percentualInformado: "25", parcelas: [] }, u.adminA.id, A);
  a.obra = await criarObra(ex, { nome: "Escola de Macaé", cabecalhoId: a.cabecalho }, u.adminA.id, A);
  const o = await criarOrcamento(ex, { obraId: a.obra, titulo: "Reforma da escola", bases: [{ baseRevisaoId: revEmop, regime: "SEM_DESONERACAO" }], bdiPerfilId: a.bdi }, u.adminA.id);
  a.orcamento = o.orcamentoId;
  a.revisao = o.revisaoId;
  a.empresa = await criarEmpresa(ex, empresa("Construtora de Macaé"), u.adminA.id, A);
  a.contrato = await criarContratoDaPlanilha(ex, { obraId: a.obra, numero: "001/2026", objeto: "Reforma", empresaId: a.empresa }, planilha, u.adminA.id);
  a.insumo = await salvarInsumoProprio(ex, { codigo: "MAC-INS-1", descricao: "Insumo exclusivo de Macaé", unidade: "UN" }, u.adminA.id, A);
  a.composicao = await salvarComposicaoPropria(ex, { codigo: "MAC-COMP-1", descricao: "Composição exclusiva de Macaé", unidade: "UN", componentes: [{ itemId: a.insumo, coeficiente: "1" }] }, u.adminA.id, A);
  const [v] = await ex.consulta<{ versao: number }>(`SELECT versao FROM orcamento_revisao WHERE id = $1`, [a.revisao]);
  await fecharRevisao(ex, a.revisao, v.versao, u.adminA.id).catch(() => undefined); // sem itens pode recusar; não importa aqui
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("isolamento entre organizações — leitura", () => {
  it("orçamentos e contratos de outra organização não existem (nem para o administrador)", async () => {
    for (const quem of [u.adminB, u.beatrizB]) {
      expect(await acessoA(ex, "orcamento", a.orcamento, quem)).toBeNull();
      expect(await acessoA(ex, "contrato", a.contrato, quem)).toBeNull();
      expect(await acessoRevisao(ex, a.revisao, quem)).toBeNull();
    }
    expect((await idsComAcesso(ex, "orcamento", u.beatrizB))!.size).toBe(0);
    // na própria organização, o administrador continua vendo tudo
    expect(await acessoA(ex, "orcamento", a.orcamento, u.adminA)).toMatchObject({ ver: true, gerenciar: true });
    // usuário sem organização ativa não vê nada
    expect(await acessoA(ex, "orcamento", a.orcamento, { ...u.adminA, organizacaoId: null })).toBeNull();
  });

  it("listas mostram só os registros da organização ativa", async () => {
    expect((await listarOrcamentos(ex, B)).length).toBe(0);
    expect((await listarOrcamentos(ex, A)).map((l) => l.obraId)).toContain(a.obra);
    expect(await listarContratos(ex, B)).toEqual([]);
    expect((await listarContratos(ex, A)).map((c) => c.id)).toEqual([a.contrato]);
    expect(await revisoesParaContrato(ex, B)).toEqual([]);
    expect(await listarEmpresas(ex, B)).toEqual([]);
    expect(await empresasParaContrato(ex, B)).toEqual([]);
    expect((await empresasParaContrato(ex, A)).map((e) => e.id)).toEqual([a.empresa]);
    expect(await listarPerfis(ex, false, B)).toEqual([]);
    expect((await listarPerfis(ex, false, A)).map((p) => p.id)).toEqual([a.bdi]);
    expect(await listarCabecalhos(ex, B)).toEqual([]);
    expect(await listarProprios(ex, B)).toEqual([]);
    expect((await listarProprios(ex, A)).map((p) => p.codigo).sort()).toEqual(["MAC-COMP-1", "MAC-INS-1"]);
  });

  it("página inicial conta só a organização ativa", async () => {
    const pb = await painelInicio(ex, { id: u.adminB.id, permissoes: ADMIN, organizacaoId: B });
    expect(pb.indicadores).toMatchObject({ obras: 0, orcamentosEmElaboracao: 0, orcamentosFechados: 0, contratosVigentes: 0, medicoesAbertas: 0 });
    expect(pb.recentes).toEqual([]);
    const pa = await painelInicio(ex, { id: u.adminA.id, permissoes: ADMIN, organizacaoId: A });
    expect(pa.indicadores.obras).toBe(1);
  });

  it("leitura direta por id recusa registro de outra organização", async () => {
    await expect(lerObra(ex, a.obra, B)).rejects.toThrow(/Obra não encontrada/);
    expect((await lerObra(ex, a.obra, A)).nome).toBe("Escola de Macaé");
    await expect(carregarEmpresa(ex, a.empresa, B)).rejects.toThrow(/Empresa não encontrada/);
    for (const [entidade, id] of [["obra", a.obra], ["orcamento", a.orcamento], ["revisao", a.revisao], ["contrato", a.contrato], ["empresa", a.empresa],
      ["bdi", a.bdi], ["cabecalho", a.cabecalho], ["item_proprio", a.insumo]] as const) {
      expect(await organizacaoDe(ex, entidade, id), entidade).toBe(A);
      await expect(exigirDaOrganizacao(ex, entidade, id, B, Erro), entidade).rejects.toThrow(/não encontrad/);
      await exigirDaOrganizacao(ex, entidade, id, A, Erro);
    }
  });

  it("itens próprios de outra organização não aparecem na busca, na conferência de códigos nem em 'usado em'", async () => {
    const naB = await buscarItens(ex, { texto: "exclusiv", revisoes: [], incluirProprios: true, organizacaoId: B });
    expect(naB.total).toBe(0);
    const naA = await buscarItens(ex, { texto: "exclusiv", revisoes: [], incluirProprios: true, organizacaoId: A });
    expect(naA.itens.map((i) => i.codigo).sort()).toEqual(["MAC-COMP-1", "MAC-INS-1"]);
    expect((await buscarItens(ex, { texto: "", revisoes: [], incluirProprios: true, organizacaoId: B })).total).toBe(0);
    const bases = [{ baseRevisaoId: revEmop, regime: "SEM_DESONERACAO" }];
    expect(await conferirCodigos(ex, bases, ["MAC-INS-1"], B)).toEqual([]);
    expect((await conferirCodigos(ex, bases, ["MAC-INS-1"], A)).map((c) => c.codigo)).toEqual(["MAC-INS-1"]);
    expect(await usadoEm(ex, a.insumo, null, B)).toEqual([]);
    expect((await usadoEm(ex, a.insumo, null, A)).map((x) => x.codigo)).toEqual(["MAC-COMP-1"]);
    expect(await itensDeOutraOrganizacao(ex, [a.insumo, a.composicao], B)).toHaveLength(2);
    expect(await itensDeOutraOrganizacao(ex, [a.insumo, a.composicao], A)).toEqual([]);
  });

  it("compartilhamento lista e aceita só membros da organização do orçamento", async () => {
    const lista = await listarCompartilhamento(ex, "orcamento", a.orcamento);
    expect(lista.map((x) => x.nome).sort()).toEqual(["adminA", "anaA"]);
    await expect(definirAcesso(ex, "orcamento", a.orcamento, u.beatrizB.id, "VER", u.adminA)).rejects.toThrow(/outra organização/);
    await definirAcesso(ex, "orcamento", a.orcamento, u.anaA.id, "VER", u.adminA);
    // administrador de B não consegue gerenciar o orçamento de A
    await expect(definirAcesso(ex, "orcamento", a.orcamento, u.beatrizB.id, "VER", u.adminB)).rejects.toThrow(/não encontrado/);
  });
});

describe("isolamento entre organizações — escrita", () => {
  it("não altera obra, empresa, BDI, cabeçalho nem item próprio de outra organização", async () => {
    await expect(alterarObra(ex, a.obra, { nome: "Escola de Macaé" }, { nome: "Invadida" }, u.adminB.id, B)).rejects.toThrow(/Obra não encontrada/);
    await expect(alterarEmpresa(ex, a.empresa, 1, empresa("Invadida"), u.adminB.id, B)).rejects.toThrow(/Empresa não encontrada/);
    await expect(definirEmpresaAtiva(ex, a.empresa, false, u.adminB.id, B)).rejects.toThrow(/Empresa não encontrada/);
    await expect(salvarPerfil(ex, { id: a.bdi, nome: "Invadido", percentualInformado: "1", parcelas: [] }, u.adminB.id, B)).rejects.toThrow(/não encontrado/);
    await expect(arquivarPerfil(ex, a.bdi, false, u.adminB.id, B)).rejects.toThrow(/não encontrado/);
    await expect(salvarCabecalho(ex, { id: a.cabecalho, nome: "Invadido", linhas: ["x"], padrao: true }, u.adminB.id, B)).rejects.toThrow(/não encontrado/);
    await expect(arquivarCabecalho(ex, a.cabecalho, false, u.adminB.id, B)).rejects.toThrow(/não encontrado/);
    await expect(salvarInsumoProprio(ex, { itemId: a.insumo, codigo: "MAC-INS-1", descricao: "Invadido", unidade: "UN" }, u.adminB.id, B)).rejects.toThrow(/não encontrado/);
    await expect(registrarCotacao(ex, { itemId: a.insumo, data: "2026-12-01", valor: "1", fonteCotacao: "Fornecedor" }, u.adminB.id, B)).rejects.toThrow(/insumos próprios/);
    // nada mudou
    expect((await lerObra(ex, a.obra, A)).nome).toBe("Escola de Macaé");
    expect((await carregarEmpresa(ex, a.empresa, A)).razaoSocial).toBe("Construtora de Macaé");
    expect((await listarPerfis(ex, false, A))[0]).toMatchObject({ nome: "BDI Obras", ativo: true });
    expect((await listarCabecalhos(ex, A))[0]).toMatchObject({ nome: "Timbre Macaé", ativo: true, padrao: true });
    expect(await prisma.precoProprio.count({ where: { itemId: a.insumo } })).toBe(0);
  });

  it("não usa registros de outra organização como referência", async () => {
    // obra nova em B com o cabeçalho de A
    await expect(criarObra(ex, { nome: "Obra B", cabecalhoId: a.cabecalho }, u.adminB.id, B)).rejects.toThrow(/Cabeçalho não encontrado/);
    const obraB = await criarObra(ex, { nome: "Obra B" }, u.adminB.id, B);
    expect(await organizacaoDe(ex, "obra", obraB)).toBe(B);
    // contrato em B com a empresa de A
    await expect(criarContratoDaPlanilha(ex, { obraId: obraB, numero: "9/2026", objeto: "Obra B", empresaId: a.empresa }, planilha, u.adminB.id)).rejects.toThrow(/Empresa não encontrada/);
    // composição própria em B usando o insumo próprio de A
    await expect(salvarComposicaoPropria(ex, { codigo: "B-COMP", descricao: "Composição de B", unidade: "UN", componentes: [{ itemId: a.insumo, coeficiente: "1" }] }, u.adminB.id, B))
      .rejects.toThrow(/componente inexistente/);
    // cópia do orçamento de A para uma obra de B
    await expect(duplicarOrcamento(ex, a.revisao, { titulo: "Cópia indevida", obraId: obraB }, u.adminB.id)).rejects.toThrow(/Obra não encontrada/);
    // o código de item próprio é único no sistema, mas a mensagem não revela o item da outra organização
    await expect(salvarInsumoProprio(ex, { codigo: "MAC-INS-1", descricao: "Outro", unidade: "UN" }, u.adminB.id, B)).rejects.toThrow(/não está disponível/);
  });

  it("nomes, CNPJ, número de contrato e cabeçalho padrão são independentes em cada organização", async () => {
    const empB = await criarEmpresa(ex, empresa("Construtora de B"), u.adminB.id, B); // mesmo CNPJ de A
    expect((await listarEmpresas(ex, B)).map((e) => e.id)).toEqual([empB]);
    await expect(criarEmpresa(ex, empresa("Repetida em B"), u.adminB.id, B)).rejects.toThrow(/Já existe empresa/);
    const bdiB = await salvarPerfil(ex, { nome: "BDI Obras", percentualInformado: "20", parcelas: [] }, u.adminB.id, B);
    expect((await listarPerfis(ex, false, B)).map((p) => p.id)).toEqual([bdiB]);
    const cabB = await salvarCabecalho(ex, { nome: "Timbre Macaé", linhas: ["Outra Cidade"], padrao: true }, u.adminB.id, B);
    // o padrão de B não desmarca o de A
    expect((await listarCabecalhos(ex, A)).find((c) => c.id === a.cabecalho)!.padrao).toBe(true);
    expect((await listarCabecalhos(ex, B)).map((c) => [c.id, c.padrao])).toEqual([[cabB, true]]);
    // obra de B sem cabeçalho escolhido usa o padrão de B
    const obraB = await criarObra(ex, { nome: "Obra B2" }, u.adminB.id, B);
    expect((await cabecalhoDaObra(ex, obraB))!.linhas).toEqual(["Outra Cidade"]);
    expect((await cabecalhoDaObra(ex, a.obra))!.linhas).toEqual(["Prefeitura Municipal de Macaé"]);
    // mesmo número de contrato em outra organização: permitido; na mesma, não (serviço e banco)
    await criarContratoDaPlanilha(ex, { obraId: obraB, numero: "001/2026", objeto: "Contrato de B", empresaId: empB }, planilha, u.adminB.id);
    await expect(criarContratoDaPlanilha(ex, { obraId: obraB, numero: "001/2026", objeto: "Repetido" }, planilha, u.adminB.id)).rejects.toThrow(/Já existe o contrato/);
    await expect(ex.consulta(`UPDATE contrato SET numero = '001/2026' WHERE id <> $1 AND obra_id = $2 RETURNING id`, [a.contrato, a.obra])).resolves.toEqual([]);
    const outroA = await criarContratoDaPlanilha(ex, { obraId: a.obra, numero: "002/2026", objeto: "Outro de A" }, planilha, u.adminA.id);
    await expect(ex.consulta(`UPDATE contrato SET numero = '001/2026' WHERE id = $1`, [outroA])).rejects.toThrow(/Já existe o contrato/);
  });

  it("a revisão de A continua íntegra depois das tentativas", async () => {
    const e = await carregarRevisao(ex, a.revisao);
    expect(e.orcamento.obraId).toBe(a.obra);
  });
});
