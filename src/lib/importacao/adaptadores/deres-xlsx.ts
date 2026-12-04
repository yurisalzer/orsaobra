/**
 * Adaptador DER-ES (Departamento de Edificações e de Rodovias do Espírito
 * Santo) — tabela referencial de obras em XLSX. Layout verificado no pacote
 * 2026-09 (Edificações, serviços não desonerados) — ver docs/LAYOUTS.md.
 *
 * Planilhas (reconhecidas pelo título da linha 4):
 *  - "Planilha Orçamentária"                                  → serviços e custo
 *  - "Relatório de Composição de Preços Unitários do Orçamento" → composição publicada
 *  - "Tabela de Custos Unitários Referenciais…"                → insumos por categoria
 * O regime vem do nome da tabela ("SERVIÇOS NÃO DESONERADOS" / "DESONERADOS")
 * e a data-base de "Data Base: Setembro/2026".
 *
 * Regras (nada é presumido nem recalculado):
 *  - Custo do serviço = tabela de serviços; composição guardada como
 *    publicada (formato SICRO: equipamentos produtivo/improdutivo, mão de obra
 *    com leis sociais, itens de incidência, produção da equipe, material,
 *    serviços e itens de transporte), junto ao custo.
 *  - Na seção "Serviços" do relatório as colunas "Custo" e "Consumo" vêm
 *    trocadas em relação ao cabeçalho: a 8ª é o consumo e a 9ª o custo
 *    (conferido: consumo × custo = custo unitário da linha).
 *  - Mão de obra: o preço usado é o salário/hora COM leis sociais, como nas
 *    composições (a tabela de insumos traz o salário sem leis sociais, que
 *    fica registrado). Equipamento: preço produtivo (o improdutivo fica
 *    registrado). Material: preço da tabela de insumos.
 *  - Serviço usado dentro de composições sem composição própria nem preço na
 *    tabela (ex.: custo horário "chp"/"chi" de equipamento) entra com o custo
 *    publicado nessas composições.
 */
import { dec, lerNumero } from "@/lib/calculo/decimal";
import type { ArquivoEntrada } from "../leitores/arquivo";
import type { Adaptador, Emissor, Identificacao } from "../tipos";
import type { AnaliticaSicro } from "./sicro-xlsx";

type Celula = string | number | boolean | null;
type Papel = "servicos" | "composicoes" | "insumos";
type Reg = "SEM" | "COM";

const REGIME = { SEM: "SEM_DESONERACAO", COM: "COM_DESONERACAO" } as const;
const NOME_REGIME = { SEM: "Sem desoneração", COM: "Com desoneração" } as const;
const NOME_PAPEL: Record<Papel, string> = { servicos: "Tabela de serviços", composicoes: "Composições de preços unitários", insumos: "Tabela de insumos" };
const MESES = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];

const txt = (v: Celula | undefined) => (v === null || v === undefined ? null : String(v).replace(/[\s ]+/g, " ").trim() || null);
const norm = (v: Celula | undefined) => (txt(v) ?? "").normalize("NFC").toUpperCase();
const nomeArq = (a: ArquivoEntrada) => a.nome.split(/[\\/]/).pop()!.normalize("NFC");
const num = (v: Celula | undefined) => (typeof v === "number" ? String(v) : txt(v));
/** "'010201" ou ="010201" → "010201" (o apóstrofo preserva os zeros à esquerda). */
const codigo = (v: Celula | undefined) => { const t = txt(v)?.replace(/^=?['"]+|['"]+$/g, ""); return t && /^\d+$/.test(t) ? t : null; };
const depois = (v: Celula | undefined, rotulo: string) => { const t = txt(v); return t && norm(t).startsWith(rotulo) ? t.slice(t.indexOf(":") + 1).trim() : null; };

interface Planilha { nome: string; papel: Papel; regime: Reg; competencia: string; caderno: string | null; linhas: Celula[][] }

async function lerPlanilha(a: ArquivoEntrada): Promise<Celula[][] | null> {
  const XLSX = await import("xlsx");
  try {
    const wb = XLSX.read(await a.bytes(), { type: "array", cellDates: false, cellFormula: false, cellHTML: false });
    return XLSX.utils.sheet_to_json<Celula[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: true });
  } catch {
    return null;
  }
}

async function classificar(a: ArquivoEntrada): Promise<Planilha | null> {
  if (!/\.xlsx?$/i.test(nomeArq(a))) return null;
  const l = await lerPlanilha(a);
  if (!l || l.length < 12 || !norm(l[2]?.[0]).includes("DER-ES")) return null;
  const titulo = norm(l[3]?.[0]);
  const papel: Papel | null = titulo === "PLANILHA ORÇAMENTÁRIA" ? "servicos"
    : titulo.startsWith("RELATÓRIO DE COMPOSIÇÃO DE PREÇOS UNITÁRIOS") ? "composicoes"
      : titulo.startsWith("TABELA DE CUSTOS UNITÁRIOS REFERENCIAIS") ? "insumos" : null;
  if (!papel) return null;
  // nome da tabela (linha 6) e data-base (linhas 7–9)
  const tabela = norm(l[5]?.[0]);
  const regime: Reg | null = /NÃO DESONERAD/.test(tabela) ? "SEM" : /DESONERAD/.test(tabela) ? "COM" : null;
  let competencia: string | null = null;
  for (const linha of l.slice(5, 10)) {
    for (const c of linha) {
      const m = /DATA BASE:\s*([A-ZÇ]+)\s*\/\s*(\d{4})/.exec(norm(c));
      if (m && MESES.includes(m[1])) competencia = `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, "0")}`;
    }
  }
  // a tabela de insumos não traz "Data Base": usa o mês/ano do nome da tabela
  if (!competencia) {
    const m = new RegExp(`(${MESES.join("|")})/(\\d{4})`).exec(tabela);
    if (m) competencia = `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, "0")}`;
  }
  if (!regime || !competencia) return null;
  const caderno = /EDIFICA/i.test(nomeArq(a)) ? "Edificações" : /RODOVI/i.test(nomeArq(a)) ? "Rodoviário" : null;
  return { nome: nomeArq(a), papel, regime, competencia, caderno, linhas: l };
}

async function classificarTodos(arquivos: ArquivoEntrada[]) {
  const out: Planilha[] = [];
  for (const a of arquivos) { const p = await classificar(a); if (p) out.push(p); }
  return out;
}

// ---------------------------------------------------------------------------
// Composições (formato SICRO, guardado como publicado)
// ---------------------------------------------------------------------------

interface InsumoDaComposicao { codigo: string; descricao: string | null; unidade: string | null; tipo: "mao" | "equip" | "material"; preco: string | null; atributos?: Record<string, string | null> }
interface ServicoReferido { codigo: string; descricao: string | null; unidade: string | null; preco: string | null }
interface Bloco { codigo: string; descricao: string | null; unidade: string | null; linha: number; analitica: AnaliticaSicro; insumos: InsumoDaComposicao[]; servicos: ServicoReferido[] }

type Secao = "equipamentos" | "maoDeObra" | "incidencia" | "materiais" | "servicos" | "transporte";
const SECOES: Record<string, Secao> = {
  EQUIPAMENTO: "equipamentos", "MÃO-DE-OBRA": "maoDeObra", "ITENS DE INCIDÊNCIA": "incidencia", MATERIAL: "materiais", "SERVIÇOS": "servicos", "ITENS DE TRANSPORTE": "transporte",
};
const TOTAIS: Record<string, string> = { "(A)": "equipamentos", "(B)": "maoDeObra", "(C)": "incidencia", "(F)": "material", "(G)": "auxiliares", "(H)": "itensTransporte" };

function lerComposicoes(p: Planilha): Map<string, Bloco> {
  const blocos = new Map<string, Bloco>();
  let atual: Bloco | null = null;
  let secao: Secao | null = null;
  const fechar = () => {
    if (!atual) return;
    const t = atual.analitica.totais;
    const v = (k: string) => lerNumero(t[k] ?? null) ?? dec(0);
    // itens de transporte (H) listados com as atividades auxiliares (G); subtotal = E + F + G + H
    if (t.itensTransporte && !v("itensTransporte").isZero()) t.auxiliares = v("auxiliares").plus(v("itensTransporte")).toString();
    t.subtotal = v("execucaoUnitario").plus(v("material")).plus(v("auxiliares")).toString();
    blocos.set(atual.codigo, atual);
  };
  for (let i = 0; i < p.linhas.length; i++) {
    const r = p.linhas[i];
    const a = norm(r[0]);
    if (a.startsWith("SERVIÇO:")) {
      fechar();
      const m = /^(\d+)\s*-\s*([\s\S]*)$/.exec(txt(r[1]) ?? "");
      if (!m) throw new Error(`${p.nome}, linha ${i + 1}: código do serviço não reconhecido.`);
      const un = txt(r[11]);
      atual = {
        codigo: m[1], descricao: txt(m[2]), unidade: un, linha: i + 1, insumos: [], servicos: [],
        analitica: { fic: null, producao: { quantidade: null, unidade: un }, equipamentos: [], maoDeObra: [], materiais: [], auxiliares: [], tempoFixo: [], transporte: [], totais: {}, observacoes: [] },
      };
      secao = null;
      continue;
    }
    if (!atual || !a) continue;
    if (a.startsWith("BASE:")) { const b = txt(r[1]); if (b) atual.analitica.observacoes.push(`Base: ${b}${txt(r[5]) ? `, código ${codigo(r[5]) ?? txt(r[5])}` : ""}${num(r[11]) ? `, versão ${num(r[11])}` : ""}.`); continue; }
    if (SECOES[a]) { secao = SECOES[a]; continue; }
    const an = atual.analitica;
    const tot = /^\(([A-H])\)/.exec(a);
    if (tot && a.includes("TOTAL")) { const k = TOTAIS[`(${tot[1]})`]; if (k) an.totais[k] = num(r[10]); secao = null; continue; }
    if (a.startsWith("CUSTO HORÁRIO DA EXECUÇÃO")) { an.totais.execucaoHorario = num(r[10]); continue; }
    if (a.startsWith("(D) PRODUÇÃO DA EQUIPE")) { an.producao.quantidade = num(r[10]); continue; }
    if (a.startsWith("(E) CUSTO UNITÁRIO DA EXECUÇÃO")) { an.totais.execucaoUnitario = num(r[10]); continue; }
    if (a.startsWith("CUSTO DIRETO TOTAL")) { an.totais.total = num(r[10]); continue; }
    if (a.startsWith("BDI:") || a.startsWith("PREÇO UNITÁRIO TOTAL") || a.startsWith("PLANILHA:")) { secao = null; continue; }
    if (!secao) continue;
    const descricao = txt(r[0]);
    switch (secao) {
      case "equipamentos": {
        const c = codigo(r[3]);
        if (!c) break;
        an.equipamentos.push({ codigo: c, descricao, quantidade: num(r[5]), operativa: num(r[6]), improdutiva: num(r[7]), custoProdutivo: num(r[8]), custoImprodutivo: num(r[9]), custoHorario: num(r[10]) });
        atual.insumos.push({ codigo: c, descricao, unidade: txt(r[4]), tipo: "equip", preco: num(r[8]), atributos: { custo_improdutivo: num(r[9]) } });
        break;
      }
      case "maoDeObra": {
        const c = codigo(r[3]);
        if (!c) break;
        an.maoDeObra.push({ codigo: c, descricao, quantidade: num(r[8]), unidade: txt(r[4]), custoHorario: num(r[7]), custo: num(r[10]) });
        atual.insumos.push({ codigo: c, descricao, unidade: txt(r[4]), tipo: "mao", preco: num(r[7]), atributos: { salario_sem_leis_sociais: num(r[5]), leis_sociais_pct: num(r[6]) } });
        break;
      }
      case "incidencia":
        an.observacoes.push(`Item de incidência ${txt(r[3]) ?? ""} — ${descricao ?? ""}: fator ${num(r[4]) ?? "—"} sobre ${["MO", "EQ", "MA"].filter((_, k) => txt(r[6 + k])).join("+") || "—"}; custo horário ${num(r[9]) ?? "—"} (incluído no custo horário da execução).`);
        break;
      case "materiais": {
        const c = codigo(r[5]);
        if (!c) break;
        an.materiais.push({ codigo: c, descricao, quantidade: num(r[8]), unidade: txt(r[6]), precoUnitario: num(r[7]), custo: num(r[10]) });
        atual.insumos.push({ codigo: c, descricao, unidade: txt(r[6]), tipo: "material", preco: num(r[7]) });
        break;
      }
      case "servicos": {
        const c = codigo(r[5]);
        if (!c) break;
        // colunas trocadas em relação ao cabeçalho: 8ª = consumo, 9ª = custo
        an.auxiliares.push({ codigo: c, descricao, quantidade: num(r[7]), unidade: txt(r[6]), custoUnitario: num(r[8]), custo: num(r[10]) });
        atual.servicos.push({ codigo: c, descricao, unidade: txt(r[6]), preco: num(r[8]) });
        break;
      }
      case "transporte": {
        const c = codigo(r[3]);
        if (!c) break;
        an.auxiliares.push({ codigo: c, descricao: `${descricao ?? ""}${txt(r[5]) ? ` (fórmula ${txt(r[5])}; X1 ${num(r[6]) ?? "—"}, X2 ${num(r[7]) ?? "—"}, X3 ${num(r[8]) ?? "—"})` : ""}`, quantidade: num(r[10]), unidade: txt(r[4]), custoUnitario: num(r[9]), custo: num(r[11]) });
        break;
      }
    }
  }
  fechar();
  if (!blocos.size) throw new Error(`${p.nome}: nenhuma composição encontrada no layout conhecido.`);
  return blocos;
}

function semItens(a: AnaliticaSicro): boolean {
  return !a.equipamentos.length && !a.maoDeObra.length && !a.materiais.length && !a.auxiliares.length && !a.tempoFixo.length && !a.transporte.length;
}

export const adaptadorDerEsXlsx: Adaptador = {
  id: "der-es-xlsx",
  versao: "1.0.0",
  fonte: "DER-ES",
  descricao: "DER-ES (Espírito Santo) — tabela referencial de obras em XLSX (serviços, composições e insumos)",

  async identificar(arquivos, { uf }) {
    const ps = await classificarTodos(arquivos);
    if (!ps.length) return null;
    if (uf !== "ES") return { ok: false, motivo: "A tabela do DER-ES é do Espírito Santo: importe com a UF ES." };
    const comps = new Set(ps.map((p) => p.competencia));
    if (comps.size > 1) return { ok: false, motivo: `Planilhas de meses diferentes (${[...comps].join(", ")}).` };
    const dup = ps.find((p, i) => ps.findIndex((q) => q.papel === p.papel && q.regime === p.regime) !== i);
    if (dup) return { ok: false, motivo: `Duas planilhas de ${NOME_PAPEL[dup.papel].toLowerCase()} (${NOME_REGIME[dup.regime].toLowerCase()}): envie só uma de cada.` };
    const regimes = (["SEM", "COM"] as Reg[]).filter((r) => ps.some((p) => p.regime === r));
    const faltas = regimes.flatMap((r) => (["servicos", "insumos"] as Papel[]).filter((pp) => !ps.some((p) => p.papel === pp && p.regime === r)).map((pp) => `${NOME_PAPEL[pp].toLowerCase()} (${NOME_REGIME[r].toLowerCase()})`));
    if (faltas.length) return { ok: false, motivo: `Pacote DER-ES incompleto: falta a ${faltas.join("; ")}.` };
    const caderno = ps.find((p) => p.caderno)?.caderno ?? null;
    return {
      ok: true,
      identificacao: {
        adaptador: this.id,
        versao: this.versao,
        fonte: "DER-ES",
        uf,
        competencia: [...comps][0],
        layout: `DER-ES — tabela referencial de obras${caderno ? ` (${caderno})` : ""}: serviços, composições e insumos (XLSX)`,
        regimes: regimes.map((r) => ({ codigo: REGIME[r], nome: NOME_REGIME[r] })),
        arquivos: ps.map((p) => ({ nome: p.nome, papel: `${NOME_PAPEL[p.papel]} — ${NOME_REGIME[p.regime].toLowerCase()}` })),
        dataEmissao: null,
        observacoes: [
          ...(regimes.length === 1 ? [`Somente o regime ${NOME_REGIME[regimes[0]].toLowerCase()} foi enviado.`] : []),
          ...regimes.filter((r) => !ps.some((p) => p.papel === "composicoes" && p.regime === r)).map((r) => `Sem o relatório de composições (${NOME_REGIME[r].toLowerCase()}): os serviços entram só com o custo.`),
          "Custo do serviço = tabela de serviços (sem BDI); composição guardada como publicada (formato SICRO: equipamentos, mão de obra com leis sociais, produção da equipe, material e serviços).",
          "Mão de obra: preço com leis sociais, como nas composições (o salário sem leis sociais fica registrado). Equipamento: preço produtivo.",
          "Os PDFs do pacote não são usados (mesmo conteúdo das planilhas).",
        ],
      },
    };
  },

  async ler(arquivos, ident: Identificacao, emitir: Emissor) {
    const ps = await classificarTodos(arquivos);
    const escolhidos = new Set(ident.regimes.map((r) => r.codigo));
    for (const r of (["SEM", "COM"] as Reg[])) {
      const regime = REGIME[r];
      if (!escolhidos.has(regime)) continue;
      const pServ = ps.find((p) => p.papel === "servicos" && p.regime === r)!;
      const pIns = ps.find((p) => p.papel === "insumos" && p.regime === r)!;
      const pComp = ps.find((p) => p.papel === "composicoes" && p.regime === r);
      const blocos = pComp ? lerComposicoes(pComp) : new Map<string, Bloco>();
      const caderno = pServ.caderno;

      // mão de obra com leis sociais (das composições)
      const maoComLs = new Map<string, InsumoDaComposicao>();
      for (const b of blocos.values()) for (const ins of b.insumos) if (ins.tipo === "mao" && !maoComLs.has(ins.codigo)) maoComLs.set(ins.codigo, ins);

      // insumos (tabela por categoria)
      const insumos = new Set<string>();
      let categoria: string | null = null;
      let grupo: string | null = null;
      for (let i = 0; i < pIns.linhas.length; i++) {
        const l = pIns.linhas[i];
        const cat = depois(l[0], "CATEGORIA");
        if (cat) { categoria = cat; grupo = null; continue; }
        const c = codigo(l[0]);
        if (!c || !categoria) continue;
        if (l[3] === null || l[3] === "") { grupo = `${c} ${txt(l[1]) ?? ""}`.trim(); continue; } // título de grupo
        const base = { arquivo: pIns.nome, planilha: null, linha: i + 1 };
        insumos.add(c);
        const ehMao = /^MÃO/i.test(categoria);
        const ehEquip = /^EQUIPAMENTO/i.test(categoria);
        let bruto = num(l[3]);
        let atributos: Record<string, string | null> | null = ehEquip ? { custo_improdutivo: num(l[4]) } : null;
        if (ehMao) {
          const m = maoComLs.get(c);
          atributos = { salario_sem_leis_sociais: bruto, ...(m?.atributos ? { leis_sociais_pct: m.atributos.leis_sociais_pct } : {}) };
          bruto = m?.preco ?? null;
          if (!m) await emitir.ocorrencia({ ...base, regra: "MAO_DE_OBRA_SEM_LS", severidade: "INFO", mensagem: `Mão de obra ${c} não usada nas composições: sem o custo com leis sociais (fica sem preço; salário sem leis sociais registrado).` });
        }
        await emitir.item({ ...base, tipo: "INSUMO", codigo: c, descricao: txt(l[1]), unidade: txt(l[2]), grupo: grupo ?? categoria, atributos: { categoria, ...(atributos ?? {}) }, prioridade: 10 });
        const valor = lerNumero(bruto);
        if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Preço não numérico para o insumo ${c}.`, valor: bruto });
        await emitir.preco({ ...base, tipo: "INSUMO", codigo: c, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null, atributos });
      }
      // insumos usados nas composições e ausentes da tabela
      for (const b of blocos.values()) {
        for (const ins of b.insumos) {
          if (insumos.has(ins.codigo)) continue;
          insumos.add(ins.codigo);
          const base = { arquivo: pComp!.nome, planilha: null, linha: b.linha };
          await emitir.item({ ...base, tipo: "INSUMO", codigo: ins.codigo, descricao: ins.descricao, unidade: ins.unidade, grupo: null, prioridade: 30 });
          const valor = lerNumero(ins.preco);
          await emitir.preco({ ...base, tipo: "INSUMO", codigo: ins.codigo, regime, valorTexto: ins.preco, valor: valor && !valor.isZero() ? valor.toString() : null, atributos: ins.atributos ?? null });
          await emitir.ocorrencia({ ...base, regra: "INSUMO_SO_NA_COMPOSICAO", severidade: "INFO", mensagem: `Insumo ${ins.codigo} não consta da tabela de insumos: preço = o publicado na composição ${b.codigo}.` });
        }
      }

      // serviços (custo da tabela + composição publicada)
      const servicos = new Set<string>();
      let capitulo: string | null = null;
      let grupoServ: string | null = null;
      for (let i = 0; i < pServ.linhas.length; i++) {
        const l = pServ.linhas[i];
        const c = codigo(l[0]);
        if (!c) continue;
        if (l[5] === null || l[5] === "") {
          const t = `${c} ${txt(l[2]) ?? ""}`.trim();
          if (c.length <= 2) { capitulo = t; grupoServ = null; } else grupoServ = t;
          continue;
        }
        const base = { arquivo: pServ.nome, planilha: null, linha: i + 1 };
        servicos.add(c);
        await emitir.item({
          ...base, tipo: "COMPOSICAO", codigo: c, descricao: txt(l[2]), unidade: txt(l[3]), grupo: grupoServ ?? capitulo,
          atributos: { ...(capitulo ? { "capítulo": capitulo } : {}), ...(caderno ? { caderno } : {}), ...(txt(l[1]) ? { "fonte/código": txt(l[1]) } : {}) },
          prioridade: 10,
        });
        const bruto = num(l[5]);
        const valor = lerNumero(bruto);
        if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Custo não numérico para o serviço ${c}.`, valor: bruto });
        const blocoLido = blocos.get(c);
        const vazio = !!blocoLido && semItens(blocoLido.analitica);
        if (vazio) await emitir.ocorrencia({ ...base, regra: "COMPOSICAO_VAZIA", severidade: "INFO", mensagem: `Serviço ${c}: composição publicada sem insumos no relatório; vale o custo da tabela de serviços (${bruto}).` });
        const bloco = vazio ? undefined : blocoLido;
        if (pComp && !blocoLido) await emitir.ocorrencia({ ...base, regra: "SEM_ANALITICA", severidade: "AVISO", mensagem: `Serviço ${c} sem composição no relatório.` });
        if (bloco) {
          const total = lerNumero(bloco.analitica.totais.total ?? null);
          if (!total || !valor || !total.eq(valor)) await emitir.ocorrencia({ ...base, regra: "ANALITICO_DIVERGENTE", severidade: "AVISO", mensagem: `Serviço ${c}: custo da tabela (${bruto}) diferente do custo direto da composição (${bloco.analitica.totais.total ?? "—"}).` });
        }
        await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo: c, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null, atributos: bloco ? { analitica_sicro: bloco.analitica } : null });
      }
      // composições do relatório que não estão na tabela, e serviços só referidos dentro de composições
      for (const b of blocos.values()) {
        if (servicos.has(b.codigo)) continue;
        servicos.add(b.codigo);
        const base = { arquivo: pComp!.nome, planilha: null, linha: b.linha };
        await emitir.item({ ...base, tipo: "COMPOSICAO", codigo: b.codigo, descricao: b.descricao, unidade: b.unidade, grupo: "Composição auxiliar", prioridade: 20 });
        const valor = lerNumero(b.analitica.totais.total ?? null);
        await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo: b.codigo, regime, valorTexto: b.analitica.totais.total ?? null, valor: valor && !valor.isZero() ? valor.toString() : null, atributos: { analitica_sicro: b.analitica } });
      }
      let referidos = 0;
      for (const b of blocos.values()) {
        for (const s of b.servicos) {
          if (servicos.has(s.codigo)) continue;
          servicos.add(s.codigo);
          referidos++;
          const base = { arquivo: pComp!.nome, planilha: null, linha: b.linha };
          await emitir.item({ ...base, tipo: "COMPOSICAO", codigo: s.codigo, descricao: s.descricao, unidade: s.unidade, grupo: "Serviço auxiliar (sem composição publicada)", prioridade: 30 });
          const valor = lerNumero(s.preco);
          await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo: s.codigo, regime, valorTexto: s.preco, valor: valor && !valor.isZero() ? valor.toString() : null });
        }
      }
      if (referidos) {
        await emitir.ocorrencia({ arquivo: pComp?.nome, regra: "SERVICOS_SO_REFERIDOS", severidade: "INFO", mensagem: `${referidos} serviço(s) usado(s) dentro de composições sem composição própria nem preço na tabela (ex.: custo horário "chp"/"chi" de equipamento): entram com o custo publicado nas composições.` });
      }
    }
  },
};
