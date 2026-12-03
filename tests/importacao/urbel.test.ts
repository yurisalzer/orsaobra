import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { adaptadorUrbelXls } from "@/lib/importacao/adaptadores/urbel-xls";
import { identificar } from "@/lib/importacao/processar";
import { arquivo, coletor } from "./ajuda";

const DIR = path.join(__dirname, "../fixtures/urbel");
const urbel = (filtro: (n: string) => boolean = () => true) => fs.readdirSync(DIR).filter((n) => n.endsWith(".xls") && filtro(n)).sort().map((n) => arquivo(path.join(DIR, n)));

describe("adaptador URBEL/SUDECAP (pacote real 07/2026)", () => {
  it("reconhece as planilhas pelo conteúdo; competência, regimes e UF MG", async () => {
    const r = await adaptadorUrbelXls.identificar(urbel(), { uf: "MG" });
    expect(r).toMatchObject({ ok: true, identificacao: { fonte: "URBEL", uf: "MG", competencia: "2026-07" } });
    if (!r?.ok) return;
    expect(r.identificacao.regimes.map((x) => x.codigo)).toEqual(["SEM_DESONERACAO", "COM_DESONERACAO"]);
    expect(r.identificacao.arquivos.map((a) => a.papel).sort()).toEqual([
      "CPUs do PTTS", "Tabela de insumos — com desoneração (desonerada)", "Tabela de insumos — sem desoneração (onerada)",
      "Tabela de serviços — com desoneração (desonerada)", "Tabela de serviços — sem desoneração (onerada)", "Tabela do PTTS (trabalho social) — sem desoneração (onerada)",
    ]);
    expect(await adaptadorUrbelXls.identificar(urbel(), { uf: "RJ" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/UF MG/) });
    expect(await adaptadorUrbelXls.identificar(urbel((n) => n.startsWith("cpus")), { uf: "MG" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/CPUs sozinhas/) });
    expect((await identificar(urbel(), { uf: "MG" })).identificacao.fonte).toBe("URBEL");
  });

  it("serviços, insumos e PTTS com o preço de cada regime; grupos e CPUs", async () => {
    const r = await adaptadorUrbelXls.identificar(urbel(), { uf: "MG" });
    if (!r?.ok) throw new Error("não identificou");
    const c = coletor();
    await adaptadorUrbelXls.ler(urbel(), r.identificacao, c.emissor);
    const preco = (codigo: string) => c.precos.filter((p) => p.codigo === codigo).map((p) => `${p.regime}=${p.valor}`).sort();
    expect(preco("01.31.05")).toEqual(["COM_DESONERACAO=113.66", "SEM_DESONERACAO=116.05"]);
    expect(preco("31.40.32")).toEqual(["COM_DESONERACAO=74.91", "SEM_DESONERACAO=74.91"]);
    expect(preco("71.01.02")).toEqual(["SEM_DESONERACAO=760.12"]);
    expect(c.itens.find((i) => i.codigo === "01.31.05")).toMatchObject({ tipo: "COMPOSICAO", unidade: "M", grupo: "01.31 PASSAGENS E GUARDA CORPO MADEIRA", atributos: { "capítulo": "01 INSTALAÇÃO DA OBRA", origem: "URBEL" } });
    // CPU do PTTS: consumo por unidade, componente da tabela geral da SUDECAP sem preço
    const comp = c.componentes.filter((x) => x.composicao === "71.01.02").map((x) => [x.componenteCodigo, x.coeficiente]);
    expect(comp).toEqual([["31.40.32", "8"], ["54.40.06", "0.0455"], ["68.01.25", "6"]]);
    expect(c.itens.find((i) => i.codigo === "68.01.25")).toMatchObject({ tipo: "INSUMO", prioridade: 30, descricao: "GASOLINA COMUM" });
    expect(c.ocorrencias.find((o) => o.regra === "COMPONENTES_SEM_PRECO")?.mensagem).toMatch(/^52 componente/);
  });
});
