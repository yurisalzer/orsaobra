/**
 * Adaptadores das tabelas da Prefeitura de Belo Horizonte, publicadas no mesmo
 * formato XLS mensal por dois órgãos independentes (layout verificado em
 * 07/2026, ver docs/LAYOUTS.md):
 *  - URBEL-BH (URBEL): serviços, insumos, PTTS (trabalho social) e CPUs do PTTS;
 *  - SUDECAP-BH (SUDECAP/SMOBI): tabela de construção (serviços), insumos e
 *    relatório de composições de construção.
 * Cada órgão só aceita as próprias tabelas (coluna ORIGEM / título do
 * relatório de composições).
 *
 * Arquivos (reconhecidos pelo conteúdo, não pelo nome):
 *  - "TABELA MENSAL DE PREÇO UNITÁRIO" — serviços, "Onerada SEM BDI" e
 *    "Desonerada SEM BDI"; na URBEL também a tabela do PTTS (só onerada)
 *  - "TABELA MENSAL DE PREÇO DE INSUMOS" — insumos, "ONERADA" e "DESONERADA"
 *  - composições ("Tabel de Preços do Mês") — componentes e consumos
 * Colunas das tabelas: CÓDIGO, ORIGEM, DESCRICAO, UND, VALOR. Linhas sem
 * unidade e sem valor são títulos de grupo ("01" capítulo, "01.02" grupo).
 *
 * Regras (nada é presumido nem recalculado):
 *  - Onerada = "sem desoneração"; desonerada = "com desoneração". Preços sem BDI.
 *  - Composição analítica guardada como publicada (consumo por unidade);
 *    o preço do serviço é o da tabela. Componentes que não constam das
 *    tabelas enviadas entram sem preço.
 */
import { lerNumero } from "@/lib/calculo/decimal";
import type { ArquivoEntrada } from "../leitores/arquivo";
import type { Adaptador, Emissor, Identificacao } from "../tipos";

type Celula = string | number | boolean | null;
type Papel = "servicos" | "ptts" | "insumos" | "cpu";
type Reg = "SEM" | "COM";

const REGIME = { SEM: "SEM_DESONERACAO", COM: "COM_DESONERACAO" } as const;
const NOME_REGIME = { SEM: "Sem desoneração (onerada)", COM: "Com desoneração (desonerada)" } as const;
const MESES = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
// o relatório de composições da SUDECAP traz o mês em inglês ("July/2026 Desonerada")
const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const RE_CODIGO = /^\d{2}(\.\d{2}){0,2}$/;

const txt = (v: Celula | undefined) => (v === null || v === undefined ? null : String(v).replace(/\s+/g, " ").trim() || null);
const norm = (v: Celula | undefined) => (txt(v) ?? "").normalize("NFC").toUpperCase();
const nomeArq = (a: ArquivoEntrada) => a.nome.split(/[\\/]/).pop()!.normalize("NFC");

interface Planilha { arquivo: ArquivoEntrada; nome: string; papel: Papel; regime: Reg | null; competencia: string; linhas: Celula[][]; orgao: "URBEL" | "SUDECAP" | null; rotuloMes?: string; rotulo?: string }

async function lerXls(a: ArquivoEntrada): Promise<Celula[][] | null> {
  const XLSX = await import("xlsx");
  try {
    const wb = XLSX.read(await a.bytes(), { type: "array", cellDates: false, cellFormula: false, cellHTML: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json<Celula[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
  } catch {
    return null;
  }
}

/** Reconhece a planilha pelo cabeçalho. null = não é tabela da PBH neste formato. */
async function classificar(a: ArquivoEntrada): Promise<Planilha | null> {
  if (!/\.xls$/i.test(nomeArq(a))) return null;
  const l = await lerXls(a);
  if (!l || l.length < 4) return null;
  const titulo = norm(l[0]?.[2]);
  if (titulo.startsWith("TABELA MENSAL DE PREÇO")) {
    const m = /MÊS DE REFERÊNCIA:\s*(\d{2})\/(\d{2,4})/.exec(norm(l[1]?.[2]));
    if (!m) return null;
    const ano = m[2].length === 2 ? `20${m[2]}` : m[2];
    const reg = norm(l[2]?.[2]).startsWith("DESONERADA") ? "COM" : norm(l[2]?.[2]).startsWith("ONERADA") ? "SEM" : null;
    const insumos = titulo.includes("INSUMOS");
    const codigos = l.slice(4).map((x) => txt(x[0])).filter((c): c is string => !!c && RE_CODIGO.test(c));
    const ptts = !insumos && codigos.length > 0 && codigos.every((c) => c.startsWith("71"));
    // órgão: o da maioria das linhas na coluna ORIGEM (a tabela da URBEL cita alguns serviços da SUDECAP)
    const origens = l.slice(4).map((x) => norm(x[1])).filter((o) => o === "URBEL" || o === "SUDECAP");
    const urbel = origens.filter((o) => o === "URBEL").length;
    const orgao = !origens.length ? null : urbel * 2 > origens.length ? "URBEL" : "SUDECAP";
    return { arquivo: a, nome: nomeArq(a), papel: insumos ? "insumos" : ptts ? "ptts" : "servicos", regime: reg, competencia: `${ano}-${m[1]}`, linhas: l, orgao };
  }
  if (norm(l[1]?.[0]).startsWith("TABEL") && norm(l[2]?.[0]) === "CÓDIGO" && norm(l[2]?.[8]) === "CONSUMO") {
    const m = /^([A-ZÇ]+)\s*\/\s*(\d{4})\b/.exec(norm(l[1]?.[4]));
    const mes = m ? (MESES.includes(m[1]) ? MESES.indexOf(m[1]) : MONTHS.indexOf(m[1])) : -1;
    if (!m || mes < 0) return null;
    // "RELATÓRIO DE COMPOSIÇÕES DE CONSTRUÇÃO" = SUDECAP; as CPUs do PTTS (código 71) são da URBEL
    const titulo0 = norm(l[0]?.[3]);
    const orgao = titulo0.startsWith("RELATÓRIO DE COMPOSIÇÕES") ? "SUDECAP" : l.slice(3, 40).some((x) => txt(x[0]) === "71") ? "URBEL" : null;
    // SUDECAP: "...DE CONSTRUÇÃO" e "...DE CUSTO HORÁRIO" (equipamentos) são usados; "...DE CONSULTORIA" não
    // (a tabela de preços de consultoria não é importada)
    if (/DE CONSULTORIA$/.test(titulo0)) return null;
    const rotulo = /CUSTO HOR[AÁ]RIO/.test(titulo0) ? "Composições de custo horário (equipamentos)" : undefined;
    return { arquivo: a, nome: nomeArq(a), papel: "cpu", regime: null, competencia: `${m[2]}-${String(mes + 1).padStart(2, "0")}`, linhas: l, orgao, rotuloMes: txt(l[1]?.[4]) ?? undefined, rotulo };
  }
  return null;
}

async function classificarTodos(arquivos: ArquivoEntrada[]): Promise<Planilha[]> {
  const out: Planilha[] = [];
  for (const a of arquivos) { const p = await classificar(a); if (p) out.push(p); }
  return out;
}

/** Linhas de uma tabela: itens (com unidade e valor) e títulos de grupo. */
function* tabela(p: Planilha): Generator<{ linha: number; codigo: string; origem: string | null; descricao: string | null; unidade: string | null; valor: Celula; capitulo: string | null; grupo: string | null }> {
  let capitulo: string | null = null;
  let grupo: string | null = null;
  for (let i = 4; i < p.linhas.length; i++) {
    const r = p.linhas[i];
    const codigo = txt(r[0]);
    if (!codigo || !RE_CODIGO.test(codigo)) continue;
    const unidade = txt(r[3]);
    const valor = r[4];
    if (!unidade && (valor === null || valor === "")) {
      // título: "01" = capítulo; "01.02" = grupo
      if (/^\d{2}$/.test(codigo)) { capitulo = `${codigo} ${txt(r[2]) ?? ""}`.trim(); grupo = null; } else grupo = `${codigo} ${txt(r[2]) ?? ""}`.trim();
      continue;
    }
    yield { linha: i + 1, codigo, origem: txt(r[1]), descricao: txt(r[2]), unidade, valor, capitulo, grupo };
  }
}

function criarAdaptador(o: Orgao): Adaptador {
  const NOME_PAPEL = o.papeis;
  const adaptador: Adaptador = {
    id: o.id,
    versao: o.versao,
    fonte: o.fonte,
    descricao: o.descricao,

    async identificar(arquivos, { uf }) {
      const todas = await classificarTodos(arquivos);
      if (!todas.length) return null;
      if (uf !== "MG") return { ok: false, motivo: `A tabela ${o.nome} é de Belo Horizonte: importe com a UF MG.` };
      const alheia = todas.find((p) => p.orgao && p.orgao !== o.orgao);
      if (alheia) return { ok: false, motivo: `${alheia.nome}: é tabela da ${alheia.orgao === "URBEL" ? "URBEL (URBEL-BH)" : "SUDECAP (SUDECAP-BH)"}, não da ${o.nome}. Escolha a fonte correta.` };
      const ps = todas;
      const comps = new Set(ps.map((p) => p.competencia));
      if (comps.size > 1) return { ok: false, motivo: `Planilhas de meses diferentes (${[...comps].join(", ")}).` };
      const semRegime = ps.find((p) => p.papel !== "cpu" && !p.regime);
      if (semRegime) return { ok: false, motivo: `${semRegime.nome}: não foi possível ler se é onerada ou desonerada (linha 3).` };
      const regimes = (["SEM", "COM"] as Reg[]).filter((r) => ps.some((p) => p.regime === r));
      if (!ps.some((p) => p.papel === "servicos" || p.papel === "ptts" || p.papel === "insumos")) {
        return { ok: false, motivo: "Envie as tabelas de serviços e/ou de insumos (as CPUs sozinhas não têm preço)." };
      }
      const dup = ps.find((p, i) => p.papel !== "cpu" && ps.findIndex((q) => q.papel === p.papel && q.regime === p.regime) !== i);
      if (dup) return { ok: false, motivo: `Duas planilhas de ${NOME_PAPEL[dup.papel].toLowerCase()} ${NOME_REGIME[dup.regime!].toLowerCase()}: envie só uma de cada.` };
      const tem = (papel: Papel, r: Reg) => ps.some((p) => p.papel === papel && p.regime === r);
      const competencia = [...comps][0];
      const usados = new Set(ps.map((p) => p.nome));
      const ignorados = arquivos.map(nomeArq).filter((n) => /\.xlsx?$/i.test(n) && !usados.has(n));
      return {
        ok: true,
        identificacao: {
          adaptador: this.id,
          versao: this.versao,
          fonte: o.fonte,
          uf,
          competencia,
          layout: o.layout,
          regimes: regimes.map((r) => ({ codigo: REGIME[r], nome: NOME_REGIME[r] })),
          arquivos: ps.map((p) => ({ nome: p.nome, papel: `${p.rotulo ?? NOME_PAPEL[p.papel]}${p.regime ? ` — ${NOME_REGIME[p.regime].toLowerCase()}` : ""}` })),
          dataEmissao: null,
          observacoes: [
            "Preços sem BDI. Onerada = sem desoneração; desonerada = com desoneração.",
            ...regimes.flatMap((r) => [
              ...(!tem("servicos", r) ? [`Sem a tabela de serviços ${NOME_REGIME[r].toLowerCase()}.`] : []),
              ...(!tem("insumos", r) ? [`Sem a tabela de insumos ${NOME_REGIME[r].toLowerCase()}.`] : []),
            ]),
            ...(ps.some((p) => p.papel === "ptts") ? ["PTTS (trabalho social): publicado só na versão onerada (sem desoneração)."] : []),
            ...(ps.some((p) => p.papel === "cpu")
              ? [`${NOME_PAPEL.cpu}: composição guardada como publicada (consumo por unidade, o mesmo nos dois regimes); componentes que não vêm nas tabelas enviadas ficam sem preço.`,
                 ...ps.filter((p) => p.papel === "cpu" && p.rotuloMes).map((p) => `${p.nome}: cabeçalho "${p.rotuloMes}".`)]
              : [`ATENÇÃO: sem a planilha de ${NOME_PAPEL.cpu.toLowerCase()}${o.arquivoCpu ? ` (${o.arquivoCpu})` : ""}: os serviços entram só com o preço publicado, sem composição analítica.`]),
            ...(ignorados.length ? [`Planilhas não usadas: ${ignorados.join(", ")}${ignorados.some((n) => /consultoria/i.test(n)) ? " (tabela e composições de consultoria não são importadas)" : ""}.`] : []),
          ],
        },
      };
    },

    async ler(arquivos, ident: Identificacao, emitir: Emissor) {
      const ps = await classificarTodos(arquivos);
      const escolhidos = new Set(ident.regimes.map((r) => r.codigo));
      const composicoes = new Set<string>();
      const insumos = new Set<string>();
      const comPreco = new Set<string>();

      // tabelas com preço (serviços, PTTS e insumos)
      for (const p of ps.filter((x) => x.papel !== "cpu")) {
        const regime = REGIME[p.regime!];
        if (!escolhidos.has(regime)) continue;
        const tipo = p.papel === "insumos" ? "INSUMO" : "COMPOSICAO";
        for (const l of tabela(p)) {
          const base = { arquivo: p.nome, planilha: null, linha: l.linha };
          (tipo === "INSUMO" ? insumos : composicoes).add(l.codigo);
          await emitir.item({
            ...base, tipo, codigo: l.codigo, descricao: l.descricao, unidade: l.unidade, grupo: l.grupo ?? l.capitulo,
            atributos: { ...(l.capitulo ? { "capítulo": l.capitulo } : {}), ...(l.origem ? { origem: l.origem } : {}), ...(p.papel === "ptts" ? { tabela: "PTTS — trabalho social" } : {}) },
            prioridade: 10,
          });
          const bruto = typeof l.valor === "number" ? String(l.valor) : txt(l.valor);
          const valor = lerNumero(bruto);
          if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Preço não numérico para ${l.codigo}.`, valor: bruto });
          if (valor && !valor.isZero()) comPreco.add(l.codigo);
          await emitir.preco({ ...base, tipo, codigo: l.codigo, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null });
        }
      }

      // CPUs (composição publicada: consumo por unidade do serviço)
      const semPreco = new Set<string>();
      // serviços que têm composição no relatório (um componente pode ser composição definida mais adiante)
      const comCpu = new Set<string>();
      // a mesma composição pode vir em mais de um relatório (ex.: construção e consultoria):
      // idêntica entra uma vez; diferente é erro
      const assinaturas = new Map<string, Map<string, string>>(); // arquivo → composição → componentes
      for (const p of ps.filter((x) => x.papel === "cpu")) {
        const m = new Map<string, string>();
        assinaturas.set(p.nome, m);
        let atual: string | null = null;
        for (let i = 3; i < p.linhas.length; i++) {
          const r = p.linhas[i];
          const c0 = txt(r[0]);
          if (c0) { atual = RE_CODIGO.test(c0) && txt(r[7]) ? c0 : null; if (atual) { comCpu.add(atual); m.set(atual, ""); } continue; }
          if (atual && txt(r[1])) m.set(atual, `${m.get(atual)}${txt(r[1])}=${txt(r[9])};`);
        }
      }
      const definidaEm = new Map<string, string>();
      for (const p of ps.filter((x) => x.papel === "cpu")) {
        let atual: string | null = null;
        let ordem = 0;
        for (let i = 3; i < p.linhas.length; i++) {
          const r = p.linhas[i];
          const c0 = txt(r[0]);
          const base = { arquivo: p.nome, planilha: null, linha: i + 1 };
          if (c0) {
            // linha do serviço (com unidade) ou título de grupo (sem unidade)
            atual = RE_CODIGO.test(c0) && txt(r[7]) ? c0 : null;
            ordem = 0;
            const anterior = atual ? definidaEm.get(atual) : undefined;
            if (atual && anterior) {
              if (assinaturas.get(anterior)!.get(atual) !== assinaturas.get(p.nome)!.get(atual)) {
                await emitir.ocorrencia({ ...base, regra: "COMPOSICAO_DIVERGENTE", severidade: "ERRO", mensagem: `Composição ${atual} publicada com componentes diferentes em ${anterior} e ${p.nome}.` });
              }
              atual = null; // já gravada (idêntica): não repete os componentes
              continue;
            }
            if (atual) definidaEm.set(atual, p.nome);
            if (atual && !composicoes.has(atual)) {
              composicoes.add(atual);
              await emitir.item({ ...base, tipo: "COMPOSICAO", codigo: atual, descricao: txt(r[1]), unidade: txt(r[7]), grupo: null, prioridade: 30 });
              await emitir.ocorrencia({ ...base, regra: "CPU_SEM_PRECO", severidade: "AVISO", mensagem: `Composição ${atual} sem preço nas tabelas enviadas.` });
            }
            continue;
          }
          const codigo = txt(r[1]);
          if (!atual || !codigo) continue;
          if (!RE_CODIGO.test(codigo)) {
            await emitir.ocorrencia({ ...base, regra: "COMPONENTE_DESCONHECIDO", severidade: "ERRO", mensagem: `Componente "${codigo}" da CPU ${atual} fora do padrão.` });
            continue;
          }
          const ehComposicao = composicoes.has(codigo) || comCpu.has(codigo);
          if (!ehComposicao && !insumos.has(codigo)) {
            // componente que não vem no pacote: entra sem preço
            insumos.add(codigo);
            await emitir.item({ ...base, tipo: "INSUMO", codigo, descricao: txt(r[2]), unidade: txt(r[7]), grupo: `Insumo não incluído nas tabelas ${o.nome} enviadas`, prioridade: 30 });
          }
          if (!comPreco.has(codigo)) semPreco.add(codigo);
          const bruto = typeof r[9] === "number" ? String(r[9]) : txt(r[9]);
          const coef = lerNumero(bruto);
          ordem++;
          await emitir.componente({
            ...base, composicao: atual, regime: null, ordem, componenteTipo: ehComposicao ? "COMPOSICAO" : "INSUMO", componenteCodigo: codigo,
            coeficienteTexto: bruto, coeficiente: coef ? coef.toString() : null,
          });
        }
      }
      if (!ps.some((x) => x.papel === "cpu")) {
        await emitir.ocorrencia({
          regra: "SEM_COMPOSICOES", severidade: "AVISO",
          mensagem: `Sem a planilha de ${NOME_PAPEL.cpu.toLowerCase()}${o.arquivoCpu ? ` (${o.arquivoCpu})` : ""}: ${composicoes.size} serviço(s) entram só com o preço publicado, sem composição analítica.`,
        });
      }
      if (semPreco.size) {
        await emitir.ocorrencia({
          arquivo: ps.find((x) => x.papel === "cpu")?.nome, regra: "COMPONENTES_SEM_PRECO", severidade: "AVISO",
          mensagem: `${semPreco.size} componente(s) das composições sem preço nas tabelas ${o.nome} enviadas, ex.: ${[...semPreco].slice(0, 8).join(", ")}.`,
        });
      }
    },
  };
  return adaptador;
}

interface Orgao {
  id: string; versao: string; fonte: "URBEL" | "SUDECAP"; orgao: "URBEL" | "SUDECAP"; nome: string; descricao: string; layout: string;
  /** Como o órgão publica o arquivo de composições (para a mensagem quando ele falta). */
  arquivoCpu?: string;
  papeis: Record<Papel, string>;
}

export const adaptadorUrbelXls = criarAdaptador({
  id: "urbel-sudecap-xls", // id histórico, gravado nas importações já feitas
  versao: "1.0.0",
  fonte: "URBEL",
  orgao: "URBEL",
  nome: "URBEL-BH",
  descricao: "URBEL-BH (Belo Horizonte) — tabelas XLS de serviços, insumos, PTTS e CPUs",
  layout: "URBEL-BH — Belo Horizonte: tabelas XLS de serviços, insumos e PTTS, e CPUs do PTTS",
  papeis: { servicos: "Tabela de serviços", ptts: "Tabela do PTTS (trabalho social)", insumos: "Tabela de insumos", cpu: "CPUs do PTTS" },
});

export const adaptadorSudecapXls = criarAdaptador({
  id: "sudecap-xls",
  versao: "1.0.0",
  fonte: "SUDECAP",
  orgao: "SUDECAP",
  nome: "SUDECAP-BH",
  descricao: "SUDECAP-BH (Belo Horizonte) — tabelas XLS de construção, insumos e composições",
  layout: "SUDECAP-BH — Belo Horizonte: tabelas XLS de construção (serviços) e de insumos, e relatório de composições de construção",
  arquivoCpu: "ex.: 2026.07-composicoes-construcao.xls, publicado na página \"Composição de Serviços\" da SUDECAP",
  papeis: { servicos: "Tabela de construção", ptts: "Tabela do PTTS (trabalho social)", insumos: "Tabela de insumos", cpu: "Composições de construção" },
});
