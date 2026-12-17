import { describe, expect, it } from "vitest";
import { CENARIO_PADRAO, aliquotasDoAno, calcularInsumo, debitoServico, totalizar, validarCenario, type Cenario, type InsumoExplodido } from "@/lib/tributos/calculo";
import { TRANSICAO } from "@/lib/tributos/parametros";
import { classificar } from "@/lib/tributos/perfis";

const ins = (x: Partial<InsumoExplodido> = {}): InsumoExplodido => ({
  chave: "SINAPI:00001", fonte: "SINAPI", codigo: "00001", descricao: "AREIA", unidade: "M3", quantidade: 1, valor: 100, perfil: "MATERIAL", motivoPerfil: "teste", ...x,
});
const cen = (x: Partial<Cenario> = {}): Cenario => ({ ...CENARIO_PADRAO, ...x });
const perto = (v: number | null | undefined, esperado: number) => expect(v).toBeCloseTo(esperado, 6);

describe("parâmetros oficiais da transição", () => {
  it("só traz valores publicados; o resto fica a definir", () => {
    const a = (ano: (typeof TRANSICAO)[number]["ano"]) => TRANSICAO.find((p) => p.ano === ano)!;
    expect([a(2026).cbs.valor, a(2026).ibs.valor]).toEqual([0.9, 0.1]); // arts. 346 e 343
    expect([a(2027).cbs.valor, a(2027).ibs.valor, a(2027).redutorComprasPublicas.valor]).toEqual([10.4, 0.1, 39.7]); // Res. SF 61/2026, arts. 344 e 347
    expect(a(2028).cbs.valor).toBeNull();
    expect(TRANSICAO.filter((p) => p.ano >= 2029).every((p) => p.ibs.valor === null && p.cbs.valor === null)).toBe(true);
    expect(TRANSICAO.map((p) => p.remanescenteIcmsIss.valor)).toEqual([100, 100, 100, 90, 80, 70, 60, 0]); // ADCT, arts. 128 e 129
    expect(TRANSICAO.every((p) => p.cbs.fundamento && p.ibs.fundamento)).toBe(true);
  });

  it("estimativa do usuário só preenche o que não é oficial e fica marcada", () => {
    const c = cen({ estimativas: { 2027: { cbs: 99 }, 2029: { cbs: 10.5, ibs: 1.9 } } });
    expect(aliquotasDoAno(2027, c)).toMatchObject({ cbs: 10.4, cbsEstimada: false });
    expect(aliquotasDoAno(2029, c)).toMatchObject({ cbs: 10.5, ibs: 1.9, cbsEstimada: true, ibsEstimada: true, remanescente: 90 });
  });
});

describe("crédito por insumo", () => {
  it("2027, preço que já inclui o IVA (padrão): crédito por dentro", () => {
    const r = calcularInsumo(ins(), 2027, cen());
    perto(r.base, 100 / 1.105);
    perto(r.cbs, (100 / 1.105) * 0.104);
    perto(r.ibs, (100 / 1.105) * 0.001);
    perto(r.iva, 100 * 0.105 / 1.105);
    perto(r.credito, 100 * 0.105 / 1.105);
  });

  it("IVA por fora e desconto do ICMS que ainda existe no ano", () => {
    const c = cen({ modoPreco: "SEM_IVA", icmsIss: { MATERIAL: 18 }, estimativas: { 2029: { cbs: 10.5, ibs: 1.9 } } });
    perto(calcularInsumo(ins(), 2027, c).credito, (100 - 18) * 0.105);
    const r = calcularInsumo(ins(), 2029, c);
    perto(r.icmsIssRestante, 16.2); // 18% × 90%
    perto(r.credito, (100 - 16.2) * 0.124);
    perto(calcularInsumo(ins(), 2033, cen({ modoPreco: "SEM_IVA", icmsIss: { MATERIAL: 18 }, estimativas: { 2033: { cbs: 10, ibs: 17 } } })).credito, 27); // ICMS extinto
  });

  it("mão de obra própria não gera crédito; perfil pendente fica zero com aviso; ano sem alíquota fica nulo", () => {
    expect(calcularInsumo(ins({ perfil: "MAO_DE_OBRA" }), 2027, cen()).credito).toBe(0);
    const p = calcularInsumo(ins({ perfil: "NAO_CLASSIFICADO" }), 2027, cen());
    expect(p.credito).toBe(0);
    expect(p.avisos.join()).toMatch(/não informado/);
    expect(calcularInsumo(ins(), 2030, cen()).credito).toBeNull();
    // o usuário reclassifica ou informa o aproveitamento
    perto(calcularInsumo(ins({ perfil: "NAO_CLASSIFICADO" }), 2027, cen({ modoPreco: "SEM_IVA", perfilInsumo: { "SINAPI:00001": "MATERIAL" } })).credito, 10.5);
    perto(calcularInsumo(ins({ perfil: "ENCARGO_COMPLEMENTAR" }), 2027, cen({ modoPreco: "SEM_IVA", aproveitamento: { ENCARGO_COMPLEMENTAR: 40 } })).credito, 4.2);
  });
});

describe("débito do serviço de construção civil", () => {
  it("redução de 50% (art. 261) e redutor de compras públicas (art. 472)", () => {
    const d = debitoServico(1000, 2027, cen({ modoPreco: "SEM_IVA" }))!;
    perto(d.aliquotaEfetiva, 5.25);
    perto(d.total, 52.5);
    perto(debitoServico(1000, 2027, cen({ modoPreco: "SEM_IVA", obraPublica: true }))!.total, 1000 * 0.105 * 0.5 * (1 - 0.397));
    expect(debitoServico(1000, 2028, cen({ obraPublica: true, estimativas: { 2028: { cbs: 10.4 } } }))).toBeNull(); // redutor de 2028 não fixado
  });

  it("totaliza a composição: crédito, débito e saldo por ano", () => {
    const t = totalizar([ins(), ins({ chave: "SINAPI:2", codigo: "2", perfil: "MAO_DE_OBRA", valor: 50 })], 200, cen({ modoPreco: "SEM_IVA" }));
    const y = t.find((x) => x.ano === 2027)!;
    perto(y.credito, 10.5);
    perto(y.debito!.total, 200 * 0.0525);
    perto(y.saldo, 200 * 0.0525 - 10.5);
    expect(t.find((x) => x.ano === 2031)!.credito).toBeNull();
  });
});

describe("cenário salvo e classificação", () => {
  it("descarta valores inválidos do armazenamento", () => {
    const c = validarCenario({ modoPreco: "x", obraPublica: "sim", aproveitamento: { MATERIAL: 150, SERVICO: 50, OUTRO: 1 }, perfilInsumo: { a: "MATERIAL", b: "XX" }, estimativas: { 2029: { cbs: -1, ibs: 2 } } });
    expect(c).toEqual({ ...CENARIO_PADRAO, aproveitamento: { SERVICO: 50 }, perfilInsumo: { a: "MATERIAL" }, estimativas: { 2029: { cbs: null, ibs: 2, redutor: null } } });
  });

  it("classifica pela classe publicada ou pelo código da fonte", () => {
    const c = (fonte: string, codigo: string, grupo: string | null, descricao = "X") => classificar({ fonte, codigo, grupo, descricao, tipo: "INSUMO" }).perfil;
    expect(c("SINAPI", "1", "MATERIAL")).toBe("MATERIAL");
    expect(c("SINAPI", "1", "MÃO DE OBRA")).toBe("MAO_DE_OBRA");
    expect(c("SINAPI", "1", "EQUIPAMENTO (LOCAÇÃO)")).toBe("EQUIPAMENTO_LOCACAO");
    expect(c("SINAPI", "1", "EQUIPAMENTO (AQUISIÇÃO)")).toBe("EQUIPAMENTO_AQUISICAO");
    expect(c("SINAPI", "1", "ENCARGOS COMPLEMENTARES")).toBe("ENCARGO_COMPLEMENTAR");
    expect(c("SINAPI", "1", "SERVIÇOS")).toBe("SERVICO");
    expect(c("SICRO", "1", "Equipamento")).toBe("EQUIPAMENTO_HORARIO");
    expect(c("SCO", "MOD002450", "Mão de Obra Direta")).toBe("MAO_DE_OBRA");
    expect(c("SCO", "MAT006100", "Materiais")).toBe("MATERIAL");
    expect(c("SCO", "EVE000050", "Eventuais")).toBe("EVENTUAL");
    expect(c("EMOP", "01961", null, "MAO-DE-OBRA DE SONDADOR")).toBe("MAO_DE_OBRA");
    expect(c("EMOP", "00001", null, "AREIA LAVADA")).toBe("NAO_CLASSIFICADO");
    expect(c("EMOP", "15293", "COMPOSIÇÃO REUTILIZADA")).toBe("COMPOSICAO_SEM_ANALITICA");
  });
});
