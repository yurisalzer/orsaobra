import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { adicionarItem, carregarRevisao, criarEtapa, criarObra, criarOrcamento } from "@/lib/orcamento/servico";
import { buscarItens } from "@/lib/referencia/busca";
import { celula } from "@/lib/relatorios/documento";
import { montarRelatorio } from "@/lib/relatorios/montar";
import { opcaoComposicoesAnteriores } from "@/lib/importacao/servico";
import { arquivo } from "../importacao/ajuda";
import { prisma } from "./ajuda";
import { carregarAmostras, importarPublicar } from "./carga";
import { listarBases } from "@/lib/importacao/consultas";
import { ORGANIZACAO_PADRAO_ID as ORG } from "@/lib/organizacoes/padrao";

const DIR = path.join(__dirname, "../fixtures/sicor");
let ex: Executor;
let u: string;
let rev: string;
const idDe = async (codigo: string) => (await prisma.itemReferencia.findFirstOrThrow({ where: { codigo, fonte: { codigo: "SICOR" } } })).id;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  u = (await carregarAmostras(ex)).usuarioId;
  const arqs = fs.readdirSync(DIR).filter((n) => n.endsWith(".xlsx")).sort().map((n) => arquivo(path.join(DIR, n)));
  rev = (await importarPublicar(ex, arqs, u, { uf: "MG" })).baseRevisaoId;
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("SICOR-MG no banco", () => {
  it("importa e publica: MG 07/2026, dois regimes", async () => {
    // a lista de bases conta as composições publicadas no formato SICRO (equipe/hora)
    expect((await listarBases(ex)).find((b) => b.revisao_id === rev)!.composicoes).toBeGreaterThan(0);
    const b = await prisma.baseRevisao.findUniqueOrThrow({ where: { id: rev }, include: { base: { include: { fonte: true } } } });
    expect(b).toMatchObject({ status: "PUBLICADA", base: { uf: "MG", fonte: { codigo: "SICOR" } } });
    expect(b.base.competencia.toISOString().slice(0, 7)).toBe("2026-07");
  });

  it("consulta por código, com a composição publicada", async () => {
    const r = await buscarItens(ex, { texto: "RO-00206", revisoes: [rev], incluirProprios: false });
    expect(r.itens).toHaveLength(1);
    expect(r.itens[0]).toMatchObject({ fonte: "SICOR", codigo: "RO-00206", temAnalitica: true });
  });

  it("orçamento com e sem desoneração; CPU com a composição do regime escolhido", async () => {
    const obra = await criarObra(ex, { nome: "Rodovia MG" }, u, ORG);
    const custo = async (regime: "SEM_DESONERACAO" | "COM_DESONERACAO") => {
      const o = await criarOrcamento(ex, { obraId: obra, titulo: `Desmonte ${regime}`, bases: [{ baseRevisaoId: rev, regime }] }, u);
      let v = (await carregarRevisao(ex, o.revisaoId)).revisao.versao;
      const et = await criarEtapa(ex, o.revisaoId, v, { titulo: "Terraplenagem" }, u); v = et.versao;
      await adicionarItem(ex, o.revisaoId, v, { etapaId: et.id, itemReferenciaId: await idDe("RO-00206"), quantidade: "10" }, u);
      const e = await carregarRevisao(ex, o.revisaoId);
      const cpu = await montarRelatorio(ex, o.revisaoId, "cpu", { emitidoPor: "Teste" });
      return { item: e.itens[0], cpu };
    };
    const sem = await custo("SEM_DESONERACAO");
    expect(sem.item).toMatchObject({ fonte: "SICOR", codigo: "RO-00206", custoUnitario: "419.4700" });
    expect(sem.item.referenciaPreco).toMatch(/^SICOR MG 07\/2026 — Sem desoneração — Região Leste e Zona da Mata/);
    const campos = Object.fromEntries(sem.cpu.secoes[0].campos!.map((c) => [c.rotulo, c.valor]));
    expect(campos["Composição"]).toMatch(/DER-MG \(SICOR-MG\)/);
    const linhas = sem.cpu.secoes[0].tabela!.linhas.map((l) => l.celulas.map((c) => celula(c).valor));
    expect(linhas.find((x) => x[1] === "MORO-1678")).toMatchObject({ 0: "SICOR", 7: "23.864" });
    const com = await custo("COM_DESONERACAO");
    expect(com.item.custoUnitario).not.toBe("419.4700");
    const mo = com.cpu.secoes[0].tabela!.linhas.map((l) => l.celulas.map((c) => celula(c).valor)).find((x) => x[1] === "MORO-1678")!;
    expect(mo[7]).not.toBe("23.864"); // mão de obra com desoneração
  });

  it("a opção de manter composições anteriores não se aplica (a analítica vem no formato próprio)", async () => {
    const imp = await prisma.importacao.findFirstOrThrow({ where: { baseRevisaoId: rev } });
    expect(await opcaoComposicoesAnteriores(ex, imp.id)).toBeNull();
  });
});
