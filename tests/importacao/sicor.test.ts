import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { adaptadorSicorXlsx } from "@/lib/importacao/adaptadores/sicor-xlsx";
import type { AnaliticaSicro } from "@/lib/importacao/adaptadores/sicro-xlsx";
import { identificar } from "@/lib/importacao/processar";
import { arquivo, coletor } from "./ajuda";

const DIR = path.join(__dirname, "../fixtures/sicor");
const sicor = (filtro: (n: string) => boolean = () => true) => fs.readdirSync(DIR).filter((n) => n.endsWith(".xlsx") && filtro(n)).sort().map((n) => arquivo(path.join(DIR, n)));

async function lerTudo() {
  const r = await adaptadorSicorXlsx.identificar(sicor(), { uf: "MG" });
  if (!r?.ok) throw new Error(r ? r.motivo : "não identificou");
  const c = coletor();
  await adaptadorSicorXlsx.ler(sicor(), r.identificacao, c.emissor);
  return { ident: r.identificacao, ...c };
}

describe("adaptador SICOR-MG (amostra real 07/2026, Região Leste)", () => {
  it("identifica região, mês e regimes; exige UF MG e o par serviços + composições", async () => {
    const r = await adaptadorSicorXlsx.identificar(sicor(), { uf: "MG" });
    expect(r).toMatchObject({ ok: true, identificacao: { fonte: "SICOR", uf: "MG", competencia: "2026-07", layout: expect.stringMatching(/Região Leste e Zona da Mata/) } });
    if (!r?.ok) return;
    expect(r.identificacao.regimes.map((x) => x.codigo)).toEqual(["SEM_DESONERACAO", "COM_DESONERACAO"]);
    expect(r.identificacao.arquivos).toHaveLength(4);
    expect(await adaptadorSicorXlsx.identificar(sicor(), { uf: "RJ" })).toMatchObject({ ok: false, motivo: expect.stringMatching(/UF MG/) });
    expect(await adaptadorSicorXlsx.identificar(sicor((n) => !n.includes("SEM_DESONERACAO_XLS_COMPOSICAO")), { uf: "MG" }))
      .toMatchObject({ ok: false, motivo: expect.stringMatching(/incompleto.*composições sem desoneração/) });
    // só um regime
    const sem = await adaptadorSicorXlsx.identificar(sicor((n) => n.includes("_SEM_")), { uf: "MG" });
    expect(sem).toMatchObject({ ok: true, identificacao: { regimes: [{ codigo: "SEM_DESONERACAO" }] } });
    // pelo assistente (detecção automática entre os adaptadores)
    const id = await identificar(sicor(), { uf: "MG" });
    expect(id.identificacao.fonte).toBe("SICOR");
  });

  it("serviços com o custo da tabela, por regime, e a composição publicada (metodologia SICRO)", async () => {
    const c = await lerTudo();
    const preco = (codigo: string) => c.precos.filter((p) => p.codigo === codigo).map((p) => `${p.regime}=${p.valor}`);
    expect(preco("RO-00206")).toEqual(["SEM_DESONERACAO=419.47", expect.stringMatching(/^COM_DESONERACAO=\d/)]);
    expect(preco("ED-13279")[0]).toBe("SEM_DESONERACAO=39");
    expect(c.itens.find((i) => i.codigo === "RO-00206")).toMatchObject({ tipo: "COMPOSICAO", unidade: "m3", atributos: { caderno: "Rodoviárias", "região": "Leste e Zona da Mata" } });
    const an = c.precos.find((p) => p.codigo === "RO-00206" && p.regime === "SEM_DESONERACAO")!.atributos!.analitica_sicro as AnaliticaSicro;
    expect(an.producao).toEqual({ quantidade: "2.27656", unidade: "m3" });
    expect(an.fic).toBe("0.09964");
    expect(an.equipamentos[0]).toMatchObject({ codigo: "EQRO-1511", quantidade: "1", operativa: "1", improdutiva: "0", custoProdutivo: "303.0278", custoImprodutivo: "74.3617", custoHorario: "303.0278" });
    expect(an.maoDeObra[0]).toMatchObject({ codigo: "MORO-1678", descricao: "Servente", quantidade: "1", custoHorario: "23.864" });
    expect(an.materiais.map((m) => m.codigo)).toEqual(["MATRO-1781", "MATRO-1847"]);
    expect(an.auxiliares[0]).toMatchObject({ codigo: "RO-00857", quantidade: "0.013125" });
    expect(an.transporte[0]).toMatchObject({ item: "ITRO-26572", quantidade: "0.013125", p: expect.stringMatching(/RO-00893/) });
    expect(an.totais).toMatchObject({ execucaoHorario: "461.5054", execucaoUnitario: "202.7205", fic: "9.8252", material: "206.383", total: "419.47" });
    // itens de transporte entram como atividade auxiliar, com custo
    const an2 = c.precos.find((p) => p.codigo === "ED-19754" && p.regime === "SEM_DESONERACAO")!.atributos!.analitica_sicro as AnaliticaSicro;
    expect(an2.auxiliares[0]).toMatchObject({ codigo: "ITED-19717", custo: "25.86" });
    expect(an2.totais.auxiliares).toBe("25.86");
  });

  it("insumos com o preço publicado na composição; auxiliares fora da tabela entram com o custo do relatório", async () => {
    const c = await lerTudo();
    const preco = (codigo: string) => c.precos.filter((p) => p.codigo === codigo).map((p) => `${p.regime}=${p.valor}`);
    expect(preco("MORO-1678")).toEqual(["SEM_DESONERACAO=23.864", expect.stringMatching(/^COM_DESONERACAO=/)]);
    expect(preco("EQRO-1511")[0]).toBe("SEM_DESONERACAO=303.0278");
    expect(c.precos.find((p) => p.codigo === "EQRO-1511")!.atributos).toMatchObject({ custo_improdutivo: "74.3617" });
    expect(preco("MATRO-1781")[0]).toBe("SEM_DESONERACAO=12.7388");
    expect(c.itens.find((i) => i.codigo === "ED-50367")).toMatchObject({ tipo: "COMPOSICAO", grupo: "Composição auxiliar", prioridade: 20 });
    expect(preco("ED-50367")[0]).toBe("SEM_DESONERACAO=24.89");
    expect(c.ocorrencias.filter((o) => o.regra === "COMPOSICOES_AUXILIARES")).toHaveLength(2);
    // RO-00616: custo zero publicado → sem preço
    expect(c.precos.filter((p) => p.codigo === "RO-00616").every((p) => p.valor === null)).toBe(true);
  });
});
