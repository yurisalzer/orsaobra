import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { adaptadorSudecapXls, adaptadorUrbelXls } from "@/lib/importacao/adaptadores/pbh-xls";
import { identificar } from "@/lib/importacao/processar";
import * as XLSX from "xlsx";
import { arquivoDeBytes } from "@/lib/importacao/leitores/arquivo";
import { arquivo, coletor } from "./ajuda";

// recorte das planilhas oficiais 07/2026 (scripts/gerar-fixtures-sudecap.mjs)
const DIR = path.join(__dirname, "../fixtures/sudecap");
const sudecap = (filtro: (n: string) => boolean = () => true) => fs.readdirSync(DIR).filter((n) => n.endsWith(".xls") && filtro(n)).sort().map((n) => arquivo(path.join(DIR, n)));
const urbel = () => { const d = path.join(__dirname, "../fixtures/urbel"); return fs.readdirSync(d).sort().map((n) => arquivo(path.join(d, n))); };

describe("adaptador SUDECAP-BH (tabelas 07/2026)", () => {
  it("reconhece as planilhas pelo conteúdo; competência, regimes e UF MG", async () => {
    const r = await adaptadorSudecapXls.identificar(sudecap(), { uf: "MG" });
    expect(r).toMatchObject({ ok: true, identificacao: { fonte: "SUDECAP", uf: "MG", competencia: "2026-07", adaptador: "sudecap-xls" } });
    if (!r?.ok) return;
    expect(r.identificacao.regimes.map((x) => x.codigo)).toEqual(["SEM_DESONERACAO", "COM_DESONERACAO"]);
    expect(r.identificacao.arquivos.map((a) => a.papel).sort()).toEqual([
      "Composições de construção", "Composições de custo horário (equipamentos)", "Tabela de construção — com desoneração (desonerada)", "Tabela de construção — sem desoneração (onerada)",
      "Tabela de insumos — com desoneração (desonerada)", "Tabela de insumos — sem desoneração (onerada)",
    ]);
    expect(r.identificacao.observacoes.join(" ")).toMatch(/cabeçalho "July\/2026 Desonerada"/);
    // relatório de composições de consultoria: não usado (a tabela de consultoria não é importada)
    expect(r.identificacao.observacoes).toContain("Planilhas não usadas: 2026.07-composicoes-consultoria.xls (tabela e composições de consultoria não são importadas).");
    expect(await adaptadorSudecapXls.identificar(sudecap(), { uf: "RJ" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/UF MG/) });
    expect(await adaptadorSudecapXls.identificar(sudecap((n) => n.includes("composicoes")), { uf: "MG" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/sozinhas/) });
    expect((await identificar(sudecap(), { uf: "MG", fonte: "SUDECAP" })).identificacao.fonte).toBe("SUDECAP");
  });

  it("sem o relatório de composições: aviso na identificação e na leitura (serviços sem composição analítica)", async () => {
    const arqs = sudecap((n) => !n.includes("composicoes"));
    const r = await adaptadorSudecapXls.identificar(arqs, { uf: "MG" });
    if (!r?.ok) throw new Error("não identificou");
    expect(r.identificacao.observacoes.join(" ")).toMatch(/ATENÇÃO: sem a planilha de composições de construção \(ex\.: 2026\.07-composicoes-construcao\.xls/);
    const c = coletor();
    await adaptadorSudecapXls.ler(arqs, r.identificacao, c.emissor);
    expect(c.componentes).toEqual([]);
    expect(c.ocorrencias.find((o) => o.regra === "SEM_COMPOSICOES")).toMatchObject({ severidade: "AVISO", mensagem: expect.stringMatching(/^Sem a planilha de composições de construção .*: \d+ serviço\(s\) entram só com o preço publicado, sem composição analítica\.$/) });
  });

  it("URBEL-BH e SUDECAP-BH são catálogos independentes: cada uma recusa as tabelas da outra", async () => {
    expect(await adaptadorUrbelXls.identificar(sudecap(), { uf: "MG" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/é tabela da SUDECAP \(SUDECAP-BH\), não da URBEL-BH/) });
    expect(await adaptadorSudecapXls.identificar(urbel(), { uf: "MG" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/é tabela da URBEL \(URBEL-BH\), não da SUDECAP-BH/) });
    expect((await identificar(urbel(), { uf: "MG", fonte: "URBEL" })).identificacao.fonte).toBe("URBEL");
    await expect(identificar(urbel(), { uf: "MG", fonte: "SUDECAP" })).rejects.toThrow(/não da SUDECAP-BH/);
  });

  it("serviços e insumos com o preço de cada regime; composições com os consumos publicados", async () => {
    const r = await adaptadorSudecapXls.identificar(sudecap(), { uf: "MG" });
    if (!r?.ok) throw new Error("não identificou");
    const c = coletor();
    await adaptadorSudecapXls.ler(sudecap(), r.identificacao, c.emissor);
    const preco = (codigo: string) => c.precos.filter((p) => p.codigo === codigo).map((p) => `${p.regime}=${p.valor}`).sort();
    expect(preco("01.01.13")).toEqual(["COM_DESONERACAO=3660.59", "SEM_DESONERACAO=3756.74"]);
    expect(preco("55.10.75")).toEqual(["COM_DESONERACAO=27.5", "SEM_DESONERACAO=29.41"]);
    expect(c.itens.find((i) => i.codigo === "01.01.13")).toMatchObject({ tipo: "COMPOSICAO", unidade: "UN", descricao: "LAVABO", grupo: "01.01 ESCRITÓRIO DE OBRA", atributos: { "capítulo": "01 INSTALAÇÃO DA OBRA", origem: "SUDECAP" } });
    const comp = c.componentes.filter((x) => x.composicao === "01.01.13").map((x) => `${x.componenteTipo} ${x.componenteCodigo} ${x.coeficiente}`);
    expect(comp.slice(0, 7)).toEqual([
      "COMPOSICAO 01.14.32 1", "COMPOSICAO 01.14.33 1", "COMPOSICAO 12.07.03 0.6666", "COMPOSICAO 40.08.07 0.4515", "COMPOSICAO 40.24.15 0.1815",
      "INSUMO 55.10.50 11.0724", "INSUMO 55.10.75 3.4065",
    ]);
    // componente que não está nas tabelas enviadas: entra sem preço, com aviso
    expect(c.itens.find((i) => i.codigo === "83.25.55")).toMatchObject({ tipo: "INSUMO", prioridade: 30, grupo: "Insumo não incluído nas tabelas SUDECAP-BH enviadas" });
    expect(c.ocorrencias.find((o) => o.regra === "COMPONENTES_SEM_PRECO")?.mensagem).toMatch(/^1 componente\(s\) das composições sem preço nas tabelas SUDECAP-BH enviadas, ex\.: 83\.25\.55/);
    expect(c.ocorrencias.filter((o) => o.severidade === "ERRO")).toEqual([]);
    // custo horário de equipamento: composição do relatório de custo horário, preço da tabela de construção
    expect(preco("50.05.10").length).toBe(2);
    expect(c.componentes.filter((x) => x.composicao === "50.05.10").length).toBeGreaterThan(0);
    // nada do relatório de consultoria
    expect(c.itens.some((i) => i.codigo === "61.11.01")).toBe(false);
  });

  it("composição repetida em dois relatórios: idêntica entra uma vez; diferente é erro", async () => {
    const original = fs.readFileSync(path.join(DIR, "2026.07-composicoes-construcao.xls"));
    const copia = (mudar: boolean) => {
      const wb = XLSX.read(original);
      const l = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Sheet, { header: 1, raw: true, defval: null });
      l[0][3] = "RELATÓRIO DE COMPOSIÇÕES DE CUSTO HORÁRIO";
      if (mudar) l[l.findIndex((x) => x[1] === "55.10.75")][9] = 9.9999;
      const out = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(out, XLSX.utils.aoa_to_sheet(l), "Sheet");
      return arquivoDeBytes("copia-composicoes.xls", new Uint8Array(XLSX.write(out, { type: "array", bookType: "biff8" })));
    };
    for (const mudar of [false, true]) {
      const arqs = [...sudecap(), copia(mudar)];
      const r = await adaptadorSudecapXls.identificar(arqs, { uf: "MG" });
      if (!r?.ok) throw new Error("não identificou");
      const c = coletor();
      await adaptadorSudecapXls.ler(arqs, r.identificacao, c.emissor);
      expect(c.componentes.filter((x) => x.composicao === "01.01.13").length).toBe(17);
      const erros = c.ocorrencias.filter((o) => o.severidade === "ERRO").map((o) => o.mensagem);
      expect(erros).toEqual(mudar ? ["Composição 01.01.13 publicada com componentes diferentes em 2026.07-composicoes-construcao.xls e copia-composicoes.xls."] : []);
    }
  });
});
