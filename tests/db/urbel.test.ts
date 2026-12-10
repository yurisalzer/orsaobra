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

const DIR = path.join(__dirname, "../fixtures/urbel");
let ex: Executor;
let u: string;
let rev: string;
const idDe = async (codigo: string, tipo: "INSUMO" | "COMPOSICAO" = "COMPOSICAO") => (await prisma.itemReferencia.findFirstOrThrow({ where: { codigo, tipo, fonte: { codigo: "URBEL" } } })).id;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  u = (await carregarAmostras(ex)).usuarioId;
  const arqs = fs.readdirSync(DIR).filter((n) => n.endsWith(".xls")).sort().map((n) => arquivo(path.join(DIR, n)));
  rev = (await importarPublicar(ex, arqs, u, { uf: "MG" })).baseRevisaoId;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("URBEL-BH no banco", () => {
  it("importa e publica MG 07/2026 com as CPUs do PTTS", async () => {
    const b = await prisma.baseRevisao.findUniqueOrThrow({ where: { id: rev }, include: { base: { include: { fonte: true } } } });
    expect(b).toMatchObject({ status: "PUBLICADA", base: { uf: "MG", fonte: { codigo: "URBEL" } } });
    expect(await prisma.baseComposicao.count({ where: { baseRevisaoId: rev } })).toBe(420);
    expect(await prisma.preco.count({ where: { baseRevisaoId: rev } })).toBe(1994);
  });

  it("consulta por código e por descrição", async () => {
    expect((await buscarItens(ex, { texto: "01.31.05", revisoes: [rev], incluirProprios: false })).itens[0]).toMatchObject({ fonte: "URBEL", codigo: "01.31.05" });
    const r = await buscarItens(ex, { texto: "oficinas diagnostico", revisoes: [rev], incluirProprios: false });
    expect(r.itens.map((i) => i.codigo)).toContain("71.01.02");
    expect(r.itens.find((i) => i.codigo === "71.01.02")!.temAnalitica).toBe(true);
  });

  it("orçamento onerado e desonerado; CPU do PTTS com os consumos publicados", async () => {
    const obra = await criarObra(ex, { nome: "Vila BH", uf: "MG" }, u, ORG);
    const orcar = async (regime: "SEM_DESONERACAO" | "COM_DESONERACAO", codigo: string) => {
      const o = await criarOrcamento(ex, { obraId: obra, titulo: `${codigo} ${regime}`, bases: [{ baseRevisaoId: rev, regime }] }, u);
      let v = (await carregarRevisao(ex, o.revisaoId)).revisao.versao;
      const et = await criarEtapa(ex, o.revisaoId, v, { titulo: "Serviços" }, u); v = et.versao;
      await adicionarItem(ex, o.revisaoId, v, { etapaId: et.id, itemReferenciaId: await idDe(codigo), quantidade: "2" }, u);
      return o.revisaoId;
    };
    const r1 = await orcar("SEM_DESONERACAO", "01.31.05");
    expect((await carregarRevisao(ex, r1)).itens[0]).toMatchObject({ fonte: "URBEL", custoUnitario: "116.0500", precoTotal: "232.10" });
    const r2 = await orcar("COM_DESONERACAO", "01.31.05");
    expect((await carregarRevisao(ex, r2)).itens[0]).toMatchObject({ custoUnitario: "113.6600" });
    const r3 = await orcar("SEM_DESONERACAO", "71.01.02");
    const cpu = await montarRelatorio(ex, r3, "cpu", { emitidoPor: "Teste" });
    const linhas = cpu.secoes[0].tabela!.linhas.map((l) => l.celulas.map((c) => celula(c).valor));
    expect(linhas.find((x) => x[1] === "31.40.32")).toMatchObject({ 0: "URBEL-BH", 5: "8.0000000000", 7: "74.91", 8: "599.28" });
    expect(linhas.find((x) => x[1] === "68.01.25")).toMatchObject({ 7: "sem preço" });
  });
});
