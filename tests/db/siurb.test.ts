import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { adicionarItem, carregarRevisao, criarEtapa, criarObra, criarOrcamento } from "@/lib/orcamento/servico";
import { buscarItens } from "@/lib/referencia/busca";
import { celula } from "@/lib/relatorios/documento";
import { montarRelatorio } from "@/lib/relatorios/montar";
import { arquivo } from "../importacao/ajuda";
import { prisma } from "./ajuda";
import { carregarAmostras, importarPublicar } from "./carga";
import { ORGANIZACAO_PADRAO_ID as ORG } from "@/lib/organizacoes/padrao";

const DIR = path.join(__dirname, "../fixtures/siurb");
let ex: Executor;
let u: string;
let rev: string;
const idDe = async (codigo: string) => (await prisma.itemReferencia.findFirstOrThrow({ where: { codigo, tipo: "COMPOSICAO", fonte: { codigo: "SIURB" } } })).id;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  u = (await carregarAmostras(ex)).usuarioId;
  const arqs = fs.readdirSync(DIR).filter((n) => n.endsWith(".xlsx")).sort().map((n) => arquivo(path.join(DIR, n)));
  rev = (await importarPublicar(ex, arqs, u, { uf: "SP" })).baseRevisaoId;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("SIURB-SP no banco", () => {
  it("importa e publica SP 07/2026", async () => {
    const b = await prisma.baseRevisao.findUniqueOrThrow({ where: { id: rev }, include: { base: { include: { fonte: true } } } });
    expect(b).toMatchObject({ status: "PUBLICADA", base: { uf: "SP", fonte: { codigo: "SIURB" } } });
  });

  it("busca pelo número acha os dois cadernos do código repetido", async () => {
    const r = await buscarItens(ex, { texto: "2001001", revisoes: [rev], incluirProprios: false });
    expect(r.itens.map((i) => i.codigo).sort()).toEqual(["2001001-EDIF", "2001001-INFRA"]);
  });

  it("orçamento e CPU com a composição publicada", async () => {
    const obra = await criarObra(ex, { nome: "Obra SP", uf: "SP" }, u, ORG);
    const o = await criarOrcamento(ex, { obraId: obra, titulo: "Limpeza", bases: [{ baseRevisaoId: rev, regime: "SEM_DESONERACAO" }] }, u);
    let v = (await carregarRevisao(ex, o.revisaoId)).revisao.versao;
    const et = await criarEtapa(ex, o.revisaoId, v, { titulo: "Preliminares" }, u); v = et.versao;
    await adicionarItem(ex, o.revisaoId, v, { etapaId: et.id, itemReferenciaId: await idDe("1001001"), quantidade: "100" }, u);
    expect((await carregarRevisao(ex, o.revisaoId)).itens[0]).toMatchObject({ fonte: "SIURB", custoUnitario: "1.8100", precoTotal: "181.00" });
    const cpu = await montarRelatorio(ex, o.revisaoId, "cpu", { emitidoPor: "Teste" });
    const linhas = cpu.secoes[0].tabela!.linhas.map((l) => l.celulas.map((c) => celula(c).valor));
    expect(linhas.find((x) => x[1] === "2099")).toMatchObject({ 0: "SIURB", 7: "27.12" });
    expect(linhas.find((x) => x[1] === "94061")).toMatchObject({ 7: "315.3" });
  });
});
