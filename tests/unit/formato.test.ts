import { describe, expect, it } from "vitest";
import { formatarCoeficiente, formatarPreco } from "@/lib/formato/precos";
import { normalizarAnaliticaSicro } from "@/lib/referencia/analitica-sicro";

describe("formatação de preços e coeficientes", () => {
  it("preço com 2 ou 4 casas conforme publicado", () => {
    expect(formatarPreco("211.9700")).toBe("R$ 211,97");
    expect(formatarPreco("15.2608")).toBe("R$ 15,2608");
    expect(formatarPreco("751642.5000")).toBe("R$ 751.642,50");
    expect(formatarPreco(null)).toBe("—");
  });
  it("coeficiente", () => {
    expect(formatarCoeficiente("1.2790000000")).toBe("1,279");
    expect(formatarCoeficiente("2.0000000000")).toBe("2,00");
    expect(formatarCoeficiente("0.0000001000")).toBe("0,0000001");
  });
});

describe("valores publicados fora do padrão (composições SICRO)", () => {
  it("notação científica vira decimal; texto que não é número aparece como veio, sem quebrar a tela", () => {
    expect(formatarCoeficiente("2E-05")).toBe("0,00002");
    expect(formatarCoeficiente("1.5E+2")).toBe("150,00");
    expect(formatarCoeficiente("-")).toBe("-");
    expect(formatarPreco("-")).toBe("-");
    expect(formatarPreco("3E-1")).toBe("R$ 0,30");
  });

  it("normaliza a composição: FIC \"-\" = não publicado (nunca zero); quantidades em notação científica", () => {
    const a = normalizarAnaliticaSicro({
      fic: "-", producao: { quantidade: "1.00000", unidade: "t" },
      equipamentos: [], maoDeObra: [], auxiliares: [], transporte: [],
      materiais: [{ codigo: "M1", descricao: "x", quantidade: "6E-05", unidade: "kg", precoUnitario: "10.5", custo: "0.0006" }],
      tempoFixo: [{ item: "T1", descricao: "y", codigo: "5914655", quantidade: "2E-05", unidade: "t", custoUnitario: "-", custo: "0.0001" }],
      totais: { fic: "-", total: "12.3456" }, observacoes: [],
    });
    expect(a.fic).toBeNull();
    expect(a.totais).toEqual({ fic: null, total: "12.3456" });
    expect(a.materiais[0]).toMatchObject({ quantidade: "0.00006", precoUnitario: "10.5" });
    expect(a.tempoFixo[0]).toMatchObject({ quantidade: "0.00002", custoUnitario: null, codigo: "5914655" });
    expect(a.producao.quantidade).toBe("1");
  });
});
