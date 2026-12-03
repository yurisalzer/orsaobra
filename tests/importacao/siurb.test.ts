import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { adaptadorSiurbXls } from "@/lib/importacao/adaptadores/siurb-xls";
import { identificar } from "@/lib/importacao/processar";
import { arquivo, coletor } from "./ajuda";

const DIR = path.join(__dirname, "../fixtures/siurb");
const siurb = (filtro: (n: string) => boolean = () => true) => fs.readdirSync(DIR).filter((n) => n.endsWith(".xlsx") && filtro(n)).sort().map((n) => arquivo(path.join(DIR, n)));

async function lerTudo() {
  const r = await adaptadorSiurbXls.identificar(siurb(), { uf: "SP" });
  if (!r?.ok) throw new Error(r ? r.motivo : "não identificou");
  const c = coletor();
  await adaptadorSiurbXls.ler(siurb(), r.identificacao, c.emissor);
  return c;
}

describe("adaptador SIURB-SP (amostra real 07/2026, sem desoneração)", () => {
  it("reconhece as planilhas pelo título; competência, regime e UF SP", async () => {
    const r = await adaptadorSiurbXls.identificar(siurb(), { uf: "SP" });
    expect(r).toMatchObject({ ok: true, identificacao: { fonte: "SIURB", uf: "SP", competencia: "2026-07", regimes: [{ codigo: "SEM_DESONERACAO" }] } });
    if (!r?.ok) return;
    expect(r.identificacao.arquivos).toHaveLength(9);
    expect(await adaptadorSiurbXls.identificar(siurb(), { uf: "RJ" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/UF SP/) });
    expect(await adaptadorSiurbXls.identificar(siurb((n) => !n.includes("Insumos")), { uf: "SP" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/incompleto.*insumos/) });
    expect((await identificar(siurb(), { uf: "SP" })).identificacao.fonte).toBe("SIURB");
  });

  it("serviços com o custo publicado, códigos repetidos entre cadernos e serviço em percentual", async () => {
    const c = await lerTudo();
    const preco = (codigo: string) => c.precos.filter((p) => p.codigo === codigo).map((p) => p.valor);
    expect(preco("1001001")).toEqual(["1.81"]);
    expect(c.itens.find((i) => i.codigo === "1001001")).toMatchObject({ tipo: "COMPOSICAO", unidade: "M2", atributos: { caderno: "Edificações" } });
    // 2001001: serviço diferente em cada caderno
    expect(c.itens.find((i) => i.codigo === "2001001-EDIF")!.atributos).toMatchObject({ caderno: "Edificações", "código publicado": "2001001" });
    expect(c.itens.find((i) => i.codigo === "2001001-INFRA")!.atributos).toMatchObject({ caderno: "Infraestrutura urbana" });
    expect(c.itens.find((i) => i.codigo === "2001001")).toBeUndefined();
    expect(c.componentes.some((x) => x.composicao === "2001001-EDIF")).toBe(true);
    // percentual com fórmula: sem preço, sem erro
    expect(preco("3016001")).toEqual([null]);
    expect(c.itens.find((i) => i.codigo === "3016001")!.atributos).toMatchObject({ "percentual (fórmula publicada)": "25N" });
    expect(c.ocorrencias.filter((o) => o.severidade === "ERRO")).toEqual([]);
  });

  it("composição com coeficientes; mão de obra com encargos; equipamento em operação; auxiliar", async () => {
    const c = await lerTudo();
    expect(c.componentes.filter((x) => x.composicao === "1001001").map((x) => [x.componenteCodigo, x.coeficiente])).toEqual([["2099", "0.0098"], ["94061", "0.0049"]]);
    const preco = (codigo: string) => c.precos.find((p) => p.codigo === codigo && p.tipo === "INSUMO");
    expect(preco("2099")).toMatchObject({ valor: "27.12", atributos: { custo_sem_encargos: expect.any(String) } });
    expect(preco("94061")).toMatchObject({ valor: "315.3", atributos: { custo_a_disposicao: expect.any(String) } });
    // auxiliar: composição com o mesmo código do insumo
    expect(c.itens.filter((i) => i.codigo === "10501").map((i) => i.tipo).sort()).toEqual(["COMPOSICAO", "INSUMO"]);
    expect(c.componentes.filter((x) => x.composicao === "10501")).toHaveLength(3);
  });
});
