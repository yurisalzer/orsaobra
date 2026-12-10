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

const DIR = path.join(__dirname, "../fixtures/sudecap");
let ex: Executor;
let u: string;
let rev: string;
const idDe = async (codigo: string) => (await prisma.itemReferencia.findFirstOrThrow({ where: { codigo, tipo: "COMPOSICAO", fonte: { codigo: "SUDECAP" } } })).id;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  u = (await carregarAmostras(ex)).usuarioId;
  const arqs = fs.readdirSync(DIR).filter((n) => n.endsWith(".xls")).sort().map((n) => arquivo(path.join(DIR, n)));
  rev = (await importarPublicar(ex, arqs, u, { uf: "MG", fonte: "SUDECAP" })).baseRevisaoId;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("SUDECAP-BH no banco", () => {
  it("importa e publica MG 07/2026 com as composições de construção", async () => {
    const b = await prisma.baseRevisao.findUniqueOrThrow({ where: { id: rev }, include: { base: { include: { fonte: true } } } });
    expect(b).toMatchObject({ status: "PUBLICADA", base: { uf: "MG", fonte: { codigo: "SUDECAP" } } });
    expect(await prisma.preco.count({ where: { baseRevisaoId: rev } })).toBe(164); // 82 itens com preço × 2 regimes
  });

  it("consulta por código e por descrição; selo SUDECAP-BH", async () => {
    expect((await buscarItens(ex, { texto: "01.01.13", revisoes: [rev], incluirProprios: false })).itens[0]).toMatchObject({ fonte: "SUDECAP", codigo: "01.01.13", temAnalitica: true });
    const r = await buscarItens(ex, { texto: "escritorio contratada", revisoes: [rev], incluirProprios: false });
    expect(r.itens.map((i) => i.codigo)).toContain("01.01.20");
  });

  it("orçamento onerado e desonerado; relatório de composição com os consumos publicados", async () => {
    const obra = await criarObra(ex, { nome: "Canteiro BH", uf: "MG" }, u, ORG);
    const orcar = async (regime: "SEM_DESONERACAO" | "COM_DESONERACAO") => {
      const o = await criarOrcamento(ex, { obraId: obra, titulo: `Lavabo ${regime}`, bases: [{ baseRevisaoId: rev, regime }] }, u);
      let v = (await carregarRevisao(ex, o.revisaoId)).revisao.versao;
      const et = await criarEtapa(ex, o.revisaoId, v, { titulo: "Canteiro" }, u); v = et.versao;
      await adicionarItem(ex, o.revisaoId, v, { etapaId: et.id, itemReferenciaId: await idDe("01.01.13"), quantidade: "2" }, u);
      return o.revisaoId;
    };
    const r1 = await orcar("SEM_DESONERACAO");
    expect((await carregarRevisao(ex, r1)).itens[0]).toMatchObject({ fonte: "SUDECAP", custoUnitario: "3756.7400", precoTotal: "7513.48" });
    const r2 = await orcar("COM_DESONERACAO");
    expect((await carregarRevisao(ex, r2)).itens[0]).toMatchObject({ custoUnitario: "3660.5900" });
    const cpu = await montarRelatorio(ex, r1, "cpu", { emitidoPor: "Teste" });
    const linhas = cpu.secoes[0].tabela!.linhas.map((l) => l.celulas.map((c) => celula(c).valor));
    expect(linhas.find((x) => x[1] === "55.10.75")).toMatchObject({ 0: "SUDECAP-BH", 5: "3.4065000000", 7: "29.41" });
  });
});
