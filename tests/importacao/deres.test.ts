import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { adaptadorDerEsXlsx } from "@/lib/importacao/adaptadores/deres-xlsx";
import type { AnaliticaSicro } from "@/lib/importacao/adaptadores/sicro-xlsx";
import { identificar } from "@/lib/importacao/processar";
import { arquivo, coletor } from "./ajuda";

const DIR = path.join(__dirname, "../fixtures/deres");
const deres = (filtro: (n: string) => boolean = () => true) => fs.readdirSync(DIR).filter((n) => n.endsWith(".xlsx") && filtro(n)).sort().map((n) => arquivo(path.join(DIR, n)));

async function lerTudo() {
  const r = await adaptadorDerEsXlsx.identificar(deres(), { uf: "ES" });
  if (!r?.ok) throw new Error(r ? r.motivo : "não identificou");
  const c = coletor();
  await adaptadorDerEsXlsx.ler(deres(), r.identificacao, c.emissor);
  return { ident: r.identificacao, ...c };
}

describe("adaptador DER-ES (amostra real, Edificações 09/2026)", () => {
  it("identifica data-base, regime e caderno; exige UF ES", async () => {
    const r = await adaptadorDerEsXlsx.identificar(deres(), { uf: "ES" });
    expect(r).toMatchObject({ ok: true, identificacao: { fonte: "DER-ES", uf: "ES", competencia: "2026-09", layout: expect.stringMatching(/Edificações/) } });
    if (!r?.ok) return;
    expect(r.identificacao.regimes.map((x) => x.codigo)).toEqual(["SEM_DESONERACAO"]);
    expect(r.identificacao.arquivos).toHaveLength(3);
    expect(await adaptadorDerEsXlsx.identificar(deres(), { uf: "RJ" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/ES/) });
    const id = await identificar(deres(), { uf: "ES" });
    expect(id.identificacao.fonte).toBe("DER-ES");
  });

  it("serviços com o custo da tabela e a composição publicada (formato SICRO)", async () => {
    const c = await lerTudo();
    const preco = (codigo: string) => c.precos.filter((p) => p.codigo === codigo).map((p) => `${p.regime}=${p.valor}`);
    expect(preco("010512")).toEqual(["SEM_DESONERACAO=23697.34"]);
    expect(c.itens.find((i) => i.codigo === "010512")).toMatchObject({
      tipo: "COMPOSICAO", unidade: "mês", grupo: "0105 LOCAÇÃO",
      atributos: { "capítulo": "01 SERVIÇOS PRELIMINARES", caderno: "Edificações", "fonte/código": "LABOR - 2024 - 010512 - 1" },
    });
    const an = (k: string) => c.precos.find((p) => p.codigo === k)!.atributos!.analitica_sicro as AnaliticaSicro;
    const topo = an("010512");
    expect(topo.equipamentos[0]).toMatchObject({ codigo: "080201", quantidade: "178.5", operativa: "1", improdutiva: "0", custoProdutivo: "2.81", custoHorario: "501.58" });
    expect(topo.maoDeObra[0]).toMatchObject({ codigo: "010209", quantidade: "180", custoHorario: "48.98", custo: "8816.4" });
    expect(topo.materiais[0]).toMatchObject({ codigo: "800102", quantidade: "465", precoUnitario: "6.18", custo: "2873.7" });
    expect(topo.totais).toMatchObject({ equipamentos: "1768.84", maoDeObra: "19054.8", execucaoUnitario: "20823.64", material: "2873.7", total: "23697.34" });
    expect(topo.observacoes[0]).toBe("Base: LABOR - 2024, código 010512, versão 1.");
    // serviços dentro da composição: consumo e custo na ordem certa (colunas trocadas na planilha)
    const tela = an("071101");
    expect(tela.auxiliares[0]).toMatchObject({ codigo: "210320", quantidade: "0.2222", custoUnitario: "6.56", custo: "1.45" });
    expect(tela.totais).toMatchObject({ incidencia: "154.71", execucaoHorario: "164.49", total: "468.11" });
    expect(tela.observacoes.join(" ")).toMatch(/INDICE DE FABRICAÇÃO: fator 0.512 sobre MA/);
    // composição publicada vazia: vale a tabela, sem analítica
    expect(preco("050212")).toEqual(["SEM_DESONERACAO=155.53"]);
    expect(c.precos.find((p) => p.codigo === "050212")!.atributos).toBeNull();
    expect(c.ocorrencias.filter((o) => o.regra === "COMPOSICAO_VAZIA").map((o) => o.mensagem)).toEqual([expect.stringMatching(/050212/)]);
    expect(c.ocorrencias.filter((o) => o.severidade !== "INFO")).toEqual([]);
  });

  it("insumos: mão de obra com leis sociais, equipamento produtivo; serviços só referidos com o custo publicado", async () => {
    const c = await lerTudo();
    const p = (codigo: string) => c.precos.find((x) => x.codigo === codigo)!;
    expect(p("010139")).toMatchObject({ tipo: "INSUMO", valor: "27.86", atributos: { salario_sem_leis_sociais: "10.83", leis_sociais_pct: "157.27" } });
    expect(p("080201")).toMatchObject({ valor: "2.81", atributos: { custo_improdutivo: "0" } });
    expect(p("027679").valor).toBe("143.84");
    expect(c.itens.find((i) => i.codigo === "210101")).toMatchObject({ tipo: "INSUMO", atributos: { categoria: "Serv.Terceiro" } });
    expect(c.itens.find((i) => i.codigo === "210320")).toMatchObject({ tipo: "COMPOSICAO", grupo: "Serviço auxiliar (sem composição publicada)", prioridade: 30 });
    expect(p("210320").valor).toBe("6.56");
  });
});
