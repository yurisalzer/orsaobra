/**
 * Adaptador SIURB-SP (Secretaria de Infraestrutura Urbana e Obras — Prefeitura
 * de São Paulo) — tabelas XLS/XLSX mensais. Layout verificado no pacote
 * 07/2026, onerado (ver docs/LAYOUTS.md).
 *
 * Planilhas (reconhecidas pelo título da linha 2, não pelo nome do arquivo):
 *  - "CUSTOS UNITÁRIOS DE EDIFICAÇÕES" / "… DE INFRAESTRUTURA URBANA" → serviços e custo
 *  - "COMPOSIÇÕES DE EDIFICAÇÕES" / "… DE INFRAESTRUTURA URBANA"     → composição publicada
 *  - "COMPOSIÇÕES AUXILIARES"                                        → composição de insumos
 *  - "INSUMOS"; "EQUIPAMENTOS CUSTOS UNITÁRIOS"; "MÃO DE OBRA HORISTA" e
 *    "… MENSALISTA"                                                   → preços dos insumos
 *  - "… SEM DESONERAÇÃO" / "… COM DESONERAÇÃO" no título             → regime
 * (BDI, encargos, parâmetros de equipamentos e critérios de medição não são usados.)
 *
 * Regras (nada é presumido nem recalculado):
 *  - Custo do serviço = tabela de custos unitários; composição guardada como
 *    publicada (coeficientes). Serviço só presente nas composições entra com o
 *    valor da composição.
 *  - Mão de obra = custo horário COM encargos; equipamento = custo horário EM
 *    OPERAÇÃO (o "à disposição" fica registrado).
 *  - Edificações e Infraestrutura têm alguns códigos iguais para serviços
 *    diferentes: esses recebem o caderno no código ("13001015-EDIF" e
 *    "13001015-INFRA"); os demais ficam com o código publicado.
 *  - Composição auxiliar tem o mesmo código do insumo que compõe (ex.: 10501
 *    Areia lavada): o insumo vale pelo preço da tabela de insumos.
 */
import { lerNumero } from "@/lib/calculo/decimal";
import type { ArquivoEntrada } from "../leitores/arquivo";
import type { Adaptador, Emissor, Identificacao } from "../tipos";

type Celula = string | number | boolean | null;
type Papel = "servicos" | "composicoes" | "auxiliares" | "insumos" | "equipamentos" | "maoHorista" | "maoMensalista";
type Caderno = "EDIF" | "INFRA";
type Reg = "SEM" | "COM";

const REGIME = { SEM: "SEM_DESONERACAO", COM: "COM_DESONERACAO" } as const;
const NOME_REGIME = { SEM: "Sem desoneração", COM: "Com desoneração" } as const;
const NOME_CADERNO: Record<Caderno, string> = { EDIF: "Edificações", INFRA: "Infraestrutura urbana" };
const NOME_PAPEL: Record<Papel, string> = {
  servicos: "Custos unitários", composicoes: "Composições", auxiliares: "Composições auxiliares", insumos: "Insumos",
  equipamentos: "Equipamentos (custo horário)", maoHorista: "Mão de obra horista", maoMensalista: "Mão de obra mensalista",
};
const MESES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

const txt = (v: Celula | undefined) => (v === null || v === undefined ? null : String(v).replace(/\s+/g, " ").trim() || null);
const norm = (v: Celula | undefined) => (txt(v) ?? "").normalize("NFC").toUpperCase();
const nomeArq = (a: ArquivoEntrada) => a.nome.split(/[\\/]/).pop()!.normalize("NFC");
/** Código numérico como publicado (a planilha guarda 1001001 como número). */
const codigo = (v: Celula | undefined): string | null => {
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : null;
  const t = txt(v);
  return t && /^\d+$/.test(t) ? t : null;
};
const numero = (v: Celula | undefined) => (typeof v === "number" ? String(v) : txt(v));

interface Planilha { nome: string; papel: Papel; caderno: Caderno | null; regime: Reg; competencia: string; linhas: Celula[][] }

async function lerPlanilha(a: ArquivoEntrada): Promise<Celula[][] | null> {
  const XLSX = await import("xlsx");
  try {
    const wb = XLSX.read(await a.bytes(), { type: "array", cellDates: false, cellFormula: false, cellHTML: false });
    return XLSX.utils.sheet_to_json<Celula[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: true });
  } catch {
    return null;
  }
}

/** "DATA-BASE: JUL/2026", "JUL/26", "JULHO/2026", "JUL/ 2026" → "2026-07". */
function dataBase(linha: Celula[]): string | null {
  for (const c of linha) {
    const m = /DATA-BASE:\s*([A-ZÇ]+)\s*\/\s*(\d{2,4})/.exec(norm(c));
    if (m) {
      const mes = MESES.indexOf(m[1].slice(0, 3));
      if (mes < 0) return null;
      return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${String(mes + 1).padStart(2, "0")}`;
    }
  }
  return null;
}

async function classificar(a: ArquivoEntrada): Promise<Planilha | null> {
  if (!/\.xlsx?$/i.test(nomeArq(a))) return null;
  const l = await lerPlanilha(a);
  if (!l || l.length < 5 || !norm(l[0]?.[0]).includes("SECRETARIA DE INFRAESTRUTURA URBANA E OBRAS")) return null;
  const titulo = norm(l[1]?.[0]);
  const regime: Reg | null = titulo.includes("SEM DESONERAÇÃO") ? "SEM" : titulo.includes("COM DESONERAÇÃO") ? "COM" : null;
  const competencia = dataBase(l[1] ?? []);
  if (!regime || !competencia) return null;
  const caderno: Caderno | null = titulo.includes("EDIFICAÇÕES") ? "EDIF" : titulo.includes("INFRAESTRUTURA URBANA") ? "INFRA" : null;
  let papel: Papel | null = null;
  if (titulo.startsWith("CUSTOS UNITÁRIOS DE") && caderno) papel = "servicos";
  else if (titulo.startsWith("COMPOSIÇÕES AUXILIARES")) papel = "auxiliares";
  else if (titulo.startsWith("COMPOSIÇÕES DE") && caderno) papel = "composicoes";
  else if (titulo.startsWith("INSUMOS")) papel = "insumos";
  else if (titulo.startsWith("EQUIPAMENTOS CUSTOS UNITÁRIOS")) papel = "equipamentos";
  else if (titulo.startsWith("MÃO DE OBRA HORISTA")) papel = "maoHorista";
  else if (titulo.startsWith("MÃO DE OBRA MENSALISTA")) papel = "maoMensalista";
  if (!papel) return null;
  return { nome: nomeArq(a), papel, caderno: papel === "auxiliares" ? null : caderno, regime, competencia, linhas: l };
}

async function classificarTodos(arquivos: ArquivoEntrada[]) {
  const out: Planilha[] = [];
  for (const a of arquivos) { const p = await classificar(a); if (p) out.push(p); }
  return out;
}

/** Tabelas de preço (código, descrição, unidade/coluna 2, preço/coluna 3). Linhas sem preço = títulos. */
function* tabela(p: Planilha, inicio: number) {
  let capitulo: string | null = null;
  let grupo: string | null = null;
  for (let i = inicio; i < p.linhas.length; i++) {
    const r = p.linhas[i];
    const c = codigo(r[0]);
    if (!c) continue;
    const preco = r[3];
    const semPreco = preco === null || preco === "" || txt(preco) === ".";
    if (semPreco && (r[2] === null || r[2] === "" || txt(r[2]) === ".")) {
      // título: "1000000 SERVICOS PRELIMINARES" (capítulo) ou "1001000 LIMPEZA DO TERRENO" (grupo)
      const t = `${c} ${txt(r[1]) ?? ""}`.trim();
      if (/0{6}$/.test(c) || (p.papel === "insumos" && /0{3}$/.test(c))) { capitulo = t; grupo = null; } else grupo = t;
      continue;
    }
    yield { linha: i + 1, codigo: c, descricao: txt(r[1]), col2: r[2], preco: r[3], capitulo, grupo };
  }
}

export const adaptadorSiurbXls: Adaptador = {
  id: "siurb-sp-xls",
  versao: "1.0.0",
  fonte: "SIURB",
  descricao: "SIURB-SP (Prefeitura de São Paulo) — tabelas XLS/XLSX de custos unitários, composições e insumos",

  async identificar(arquivos, { uf }) {
    const ps = await classificarTodos(arquivos);
    if (!ps.length) return null;
    if (uf !== "SP") return { ok: false, motivo: "A tabela SIURB é da Prefeitura de São Paulo: importe com a UF SP." };
    const comps = new Set(ps.map((p) => p.competencia));
    if (comps.size > 1) return { ok: false, motivo: `Planilhas de meses diferentes (${[...comps].join(", ")}).` };
    const regimes = (["SEM", "COM"] as Reg[]).filter((r) => ps.some((p) => p.regime === r));
    const dup = ps.find((p, i) => ps.findIndex((q) => q.papel === p.papel && q.caderno === p.caderno && q.regime === p.regime) !== i);
    if (dup) return { ok: false, motivo: `Duas planilhas de ${NOME_PAPEL[dup.papel].toLowerCase()}${dup.caderno ? ` de ${NOME_CADERNO[dup.caderno].toLowerCase()}` : ""} (${NOME_REGIME[dup.regime].toLowerCase()}): envie só uma de cada.` };
    const faltas: string[] = [];
    for (const r of regimes) {
      const tem = (papel: Papel, caderno: Caderno | null = null) => ps.some((p) => p.papel === papel && p.caderno === caderno && p.regime === r);
      if (!tem("servicos", "EDIF") && !tem("servicos", "INFRA")) faltas.push(`custos unitários (${NOME_REGIME[r].toLowerCase()})`);
      if (!tem("insumos")) faltas.push(`insumos (${NOME_REGIME[r].toLowerCase()})`);
    }
    if (faltas.length) return { ok: false, motivo: `Pacote SIURB incompleto: falta a planilha de ${faltas.join("; ")}.` };
    const tem = (papel: Papel, caderno: Caderno, r: Reg) => ps.some((p) => p.papel === papel && p.caderno === caderno && p.regime === r);
    return {
      ok: true,
      identificacao: {
        adaptador: this.id,
        versao: this.versao,
        fonte: "SIURB",
        uf,
        competencia: [...comps][0],
        layout: "SIURB-SP — custos unitários e composições de Edificações e de Infraestrutura urbana, composições auxiliares, insumos, equipamentos e mão de obra",
        regimes: regimes.map((r) => ({ codigo: REGIME[r], nome: NOME_REGIME[r] })),
        arquivos: ps.map((p) => ({ nome: p.nome, papel: `${NOME_PAPEL[p.papel]}${p.caderno ? ` — ${NOME_CADERNO[p.caderno]}` : ""} — ${NOME_REGIME[p.regime].toLowerCase()}` })),
        dataEmissao: null,
        observacoes: [
          ...(regimes.length === 1 ? [`Somente o regime ${NOME_REGIME[regimes[0]].toLowerCase()} foi enviado.`] : []),
          ...regimes.flatMap((r) => (["EDIF", "INFRA"] as Caderno[]).filter((c) => tem("servicos", c, r) && !tem("composicoes", c, r))
            .map((c) => `Sem as composições de ${NOME_CADERNO[c].toLowerCase()} (${NOME_REGIME[r].toLowerCase()}): esses serviços entram só com o custo publicado.`)),
          "Mão de obra = custo horário com encargos; equipamento = custo horário em operação.",
          "Códigos iguais em Edificações e Infraestrutura (serviços diferentes) recebem o caderno no código, ex.: 13001015-EDIF e 13001015-INFRA.",
          "BDI, encargos sociais, parâmetros de equipamentos e critérios de medição do pacote não são importados.",
        ],
      },
    };
  },

  async ler(arquivos, ident: Identificacao, emitir: Emissor) {
    const ps = await classificarTodos(arquivos);
    const escolhidos = new Set(ident.regimes.map((r) => r.codigo));
    // códigos de serviço que existem nos dois cadernos (em qualquer regime)
    const porCaderno: Record<Caderno, Set<string>> = { EDIF: new Set(), INFRA: new Set() };
    for (const p of ps.filter((x) => (x.papel === "servicos" || x.papel === "composicoes") && x.caderno)) {
      if (p.papel === "servicos") for (const l of tabela(p, 3)) porCaderno[p.caderno!].add(l.codigo);
      else for (const r of p.linhas.slice(4)) { const c = codigo(r[0]); if (c) porCaderno[p.caderno!].add(c); }
    }
    const repetidos = new Set([...porCaderno.EDIF].filter((c) => porCaderno.INFRA.has(c)));
    const codServico = (c: string, cad: Caderno) => (repetidos.has(c) ? `${c}-${cad}` : c);
    if (repetidos.size) {
      await emitir.ocorrencia({ regra: "CODIGOS_REPETIDOS_CADERNOS", severidade: "INFO", mensagem: `${repetidos.size} código(s) existem em Edificações e em Infraestrutura com serviços diferentes: importados com o caderno no código (ex.: ${[...repetidos][0]}-EDIF e ${[...repetidos][0]}-INFRA).` });
    }

    for (const r of (["SEM", "COM"] as Reg[])) {
      const regime = REGIME[r];
      if (!escolhidos.has(regime)) continue;
      const doRegime = ps.filter((p) => p.regime === r);
      const insumos = new Set<string>();

      // insumos, equipamentos e mão de obra
      for (const p of doRegime.filter((x) => ["insumos", "equipamentos", "maoHorista", "maoMensalista"].includes(x.papel))) {
        const inicio = p.papel === "insumos" ? 3 : 4;
        for (const l of tabela(p, inicio)) {
          if (insumos.has(l.codigo)) {
            await emitir.ocorrencia({ arquivo: p.nome, linha: l.linha, regra: "INSUMO_REPETIDO", severidade: "AVISO", mensagem: `Insumo ${l.codigo} repetido entre as tabelas de insumos, equipamentos e mão de obra; mantido o primeiro.` });
            continue;
          }
          insumos.add(l.codigo);
          const base = { arquivo: p.nome, planilha: null, linha: l.linha };
          const grupo = p.papel === "insumos" ? (l.grupo ?? l.capitulo) : p.papel === "equipamentos" ? "Equipamento" : p.papel === "maoHorista" ? "Mão de obra horista" : "Mão de obra mensalista";
          const unidade = p.papel === "insumos" ? txt(l.col2) : "H";
          // equipamento: preço = em operação (col. 2); mão de obra: com encargos (col. 3)
          const bruto = numero(p.papel === "equipamentos" ? l.col2 : l.preco);
          const atributos = p.papel === "equipamentos" ? { custo_a_disposicao: numero(l.preco) } : p.papel.startsWith("mao") ? { custo_sem_encargos: numero(l.col2) } : null;
          await emitir.item({ ...base, tipo: "INSUMO", codigo: l.codigo, descricao: l.descricao, unidade, grupo, atributos, prioridade: 10 });
          const valor = lerNumero(bruto);
          if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Preço não numérico para o insumo ${l.codigo}.`, valor: bruto });
          await emitir.preco({ ...base, tipo: "INSUMO", codigo: l.codigo, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null, atributos });
        }
      }

      // serviços (custo publicado)
      const servicos = new Set<string>();
      for (const p of doRegime.filter((x) => x.papel === "servicos")) {
        for (const l of tabela(p, 3)) {
          const cod = codServico(l.codigo, p.caderno!);
          if (servicos.has(cod)) continue;
          servicos.add(cod);
          const base = { arquivo: p.nome, planilha: null, linha: l.linha };
          const bruto = numero(l.preco);
          const valor = lerNumero(bruto);
          // serviço em "%" com fórmula no lugar do preço (ex.: "25+20N", percentual sobre outro item): sem preço em R$
          const formula = valor === null && bruto !== null && txt(l.col2) === "%" ? bruto : null;
          await emitir.item({
            ...base, tipo: "COMPOSICAO", codigo: cod, descricao: l.descricao, unidade: txt(l.col2), grupo: l.grupo ?? l.capitulo,
            atributos: {
              caderno: NOME_CADERNO[p.caderno!], ...(l.capitulo ? { "capítulo": l.capitulo } : {}), ...(cod !== l.codigo ? { "código publicado": l.codigo } : {}),
              ...(formula ? { "percentual (fórmula publicada)": formula } : {}),
            },
            prioridade: 10,
          });
          if (formula) await emitir.ocorrencia({ ...base, regra: "SERVICO_PERCENTUAL", severidade: "INFO", mensagem: `Serviço ${l.codigo} cobrado em percentual (fórmula "${formula}"): sem preço em R$.`, valor: formula });
          else if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Custo não numérico para o serviço ${l.codigo}.`, valor: bruto });
          await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo: cod, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null });
        }
      }

      // composições (serviços) e composições auxiliares (insumos compostos)
      for (const p of doRegime.filter((x) => x.papel === "composicoes" || x.papel === "auxiliares")) {
        let atual: string | null = null;
        let ordem = 0;
        for (let i = 4; i < p.linhas.length; i++) {
          const rr = p.linhas[i];
          const base = { arquivo: p.nome, planilha: null, linha: i + 1 };
          const c0 = codigo(rr[0]);
          if (c0) {
            atual = p.papel === "auxiliares" ? c0 : codServico(c0, p.caderno!);
            ordem = 0;
            const bruto = numero(rr[9]);
            if (p.papel === "auxiliares") {
              await emitir.item({ ...base, tipo: "COMPOSICAO", codigo: atual, descricao: txt(rr[1]), unidade: txt(rr[7]), grupo: "Composição auxiliar", prioridade: 20 });
              const valor = lerNumero(bruto);
              await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo: atual, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null });
            } else if (!servicos.has(atual)) {
              servicos.add(atual);
              await emitir.item({ ...base, tipo: "COMPOSICAO", codigo: atual, descricao: txt(rr[1]), unidade: txt(rr[7]), grupo: null, atributos: { caderno: NOME_CADERNO[p.caderno!] }, prioridade: 20 });
              const valor = lerNumero(bruto);
              await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo: atual, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null });
              await emitir.ocorrencia({ ...base, regra: "COMPOSICAO_SEM_CUSTO_UNITARIO", severidade: "INFO", mensagem: `Composição ${atual} não consta da tabela de custos unitários: custo = valor da composição (${bruto ?? "—"}).` });
            }
            continue;
          }
          const ci = codigo(rr[2]);
          if (!atual || !ci) continue;
          if (!insumos.has(ci)) {
            insumos.add(ci);
            await emitir.item({ ...base, tipo: "INSUMO", codigo: ci, descricao: txt(rr[3]), unidade: txt(rr[4]), grupo: null, prioridade: 30 });
            await emitir.ocorrencia({ ...base, regra: "COMPONENTE_SEM_TABELA", severidade: "AVISO", mensagem: `Componente ${ci} da composição ${atual} não consta das tabelas de insumos, equipamentos e mão de obra (fica sem preço).` });
          }
          const coefTxt = numero(rr[6]);
          const coef = lerNumero(coefTxt);
          ordem++;
          await emitir.componente({
            ...base, composicao: atual, regime, ordem, componenteTipo: "INSUMO", componenteCodigo: ci,
            coeficienteTexto: coefTxt, coeficiente: coef ? coef.toString() : null,
          });
        }
      }
    }
  },
};
