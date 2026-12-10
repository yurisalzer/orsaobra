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
import { listarBases } from "@/lib/importacao/consultas";
import { ORGANIZACAO_PADRAO_ID as ORG } from "@/lib/organizacoes/padrao";

const DIR = path.join(__dirname, "../fixtures/deres");
let ex: Executor;
let u: string;
let rev: string;
const idDe = async (codigo: string) => (await prisma.itemReferencia.findFirstOrThrow({ where: { codigo, fonte: { codigo: "DER-ES" } } })).id;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  u = (await carregarAmostras(ex)).usuarioId;
  const arqs = fs.readdirSync(DIR).filter((n) => n.endsWith(".xlsx")).sort().map((n) => arquivo(path.join(DIR, n)));
  rev = (await importarPublicar(ex, arqs, u, { uf: "ES" })).baseRevisaoId;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("DER-ES no banco", () => {
  it("importa e publica: ES 09/2026, sem desoneração", async () => {
    // a lista de bases conta as composições publicadas no formato SICRO (equipe/hora)
    expect((await listarBases(ex)).find((b) => b.revisao_id === rev)!.composicoes).toBeGreaterThan(0);
    const b = await prisma.baseRevisao.findUniqueOrThrow({ where: { id: rev }, include: { base: { include: { fonte: true } } } });
    expect(b).toMatchObject({ status: "PUBLICADA", base: { uf: "ES", fonte: { codigo: "DER-ES" } } });
    expect(b.base.competencia.toISOString().slice(0, 7)).toBe("2026-09");
  });

  it("consulta por código, com a composição publicada", async () => {
    const r = await buscarItens(ex, { texto: "071101", revisoes: [rev], incluirProprios: false });
    expect(r.itens[0]).toMatchObject({ fonte: "DER-ES", codigo: "071101", temAnalitica: true });
  });

  it("orçamento com o custo da tabela; CPU publicada pelo DER-ES", async () => {
    const obra = await criarObra(ex, { nome: "Escola ES" }, u, ORG);
    const o = await criarOrcamento(ex, { obraId: obra, titulo: "Grades", bases: [{ baseRevisaoId: rev, regime: "SEM_DESONERACAO" }] }, u);
    let v = (await carregarRevisao(ex, o.revisaoId)).revisao.versao;
    const et = await criarEtapa(ex, o.revisaoId, v, { titulo: "Esquadrias" }, u); v = et.versao;
    v = (await adicionarItem(ex, o.revisaoId, v, { etapaId: et.id, itemReferenciaId: await idDe("071101"), quantidade: "10" }, u)).versao;
    await adicionarItem(ex, o.revisaoId, v, { etapaId: et.id, itemReferenciaId: await idDe("010139"), quantidade: "8" }, u);
    const e = await carregarRevisao(ex, o.revisaoId);
    expect(e.itens.find((i) => i.codigo === "071101")).toMatchObject({ fonte: "DER-ES", custoUnitario: "468.1100" });
    expect(e.itens.find((i) => i.codigo === "010139")).toMatchObject({ custoUnitario: "27.8600" });
    expect(e.itens[0].referenciaPreco).toMatch(/^DER-ES ES 09\/2026 — Sem desoneração/);
    const cpu = await montarRelatorio(ex, o.revisaoId, "cpu", { emitidoPor: "Teste" });
    const campos = Object.fromEntries(cpu.secoes[0].campos!.map((c) => [c.rotulo, c.valor]));
    expect(campos["Composição"]).toMatch(/DER-ES/);
    const linhas = cpu.secoes[0].tabela!.linhas.map((l) => l.celulas.map((c) => celula(c).valor));
    expect(linhas.find((x) => x[1] === "010139")).toMatchObject({ 0: "DER-ES" });
    expect(linhas.find((x) => x[1] === "210320")).toBeTruthy();
  });
});
