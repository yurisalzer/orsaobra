import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { identificar } from "@/lib/importacao/processar";
import { gravarLoteTexto, iniciarImportacao } from "@/lib/importacao/servico";
import { arquivo, SCO_XLSX } from "../importacao/ajuda";
import { prisma } from "./ajuda";
import { carregarAmostras } from "./carga";

let ex: Executor;
let imp: string;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  const u = (await carregarAmostras(ex)).usuarioId;
  const id = await identificar(SCO_XLSX().map((p) => arquivo(p)), { uf: "RJ" });
  imp = (await iniciarImportacao(ex, { ident: id.identificacao, usuarioId: u, arquivos: id.originais })).importacaoId;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("lote enviado como texto JSON", () => {
  const item = { linha: 1, arquivo: "a.xlsx", planilha: null, tipo: "INSUMO", codigo: "X1", descricao: "Insumo", unidade: "un", grupo: null, atributos: { a: 1 }, prioridade: 10 };
  const preco = { linha: 1, arquivo: "a.xlsx", planilha: null, tipo: "INSUMO", codigo: "X1", regime: "SEM_DESONERACAO", valorTexto: "1,5", valor: "1.5", origemPreco: null, atributos: null };

  it("grava itens e preços e confere a contagem", async () => {
    expect(await gravarLoteTexto(ex, imp, JSON.stringify({ itens: [item], precos: [preco], componentes: [], ocorrencias: [] }))).toEqual({ esperados: 2, gravados: 2 });
    expect(await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM staging.stg_preco WHERE importacao_id = '${imp}'`)).toEqual([{ n: 1 }]);
    expect(await gravarLoteTexto(ex, imp, "{}")).toEqual({ esperados: 0, gravados: 0 });
  });

  it("recusa texto que não é um objeto (ex.: JSON codificado duas vezes) em vez de gravar nada em silêncio", async () => {
    await expect(gravarLoteTexto(ex, imp, JSON.stringify(JSON.stringify({ itens: [item] })))).rejects.toThrow(/esperado um objeto JSON/);
    await expect(gravarLoteTexto(ex, imp, "[]")).rejects.toThrow(/esperado um objeto JSON/);
  });
});
