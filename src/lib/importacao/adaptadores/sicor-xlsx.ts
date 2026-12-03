/**
 * Adaptador SICOR-MG (Sistema de Custos Referenciais de Obras — DER-MG /
 * SEINFRA-MG) — planilhas XLSX por região e regime.
 * Layout verificado no pacote 07/2026, Região Leste (ver docs/LAYOUTS.md).
 *
 * Arquivos usados (o pacote traz também relatórios de insumos e PDFs, que não
 * são necessários — os relatórios de insumos são de outra região):
 *  - AAAAMM_<REGIÃO>_SEM_DESONERACAO_XLS_SERVICOS.xlsx    → serviços e custo
 *  - AAAAMM_<REGIÃO>_SEM_DESONERACAO_XLS_COMPOSICAO.xlsx  → composição publicada
 *  - os mesmos dois arquivos COM_DESONERACAO (opcionais, um regime por par)
 * Na aba "Relatório" de cada arquivo há três cadernos: Edificações (ED-),
 * Rodoviárias (RO-) e Consultoria e Projetos (CO-).
 *
 * Regras (nada é presumido nem recalculado):
 *  - Custo do serviço = valor publicado na tabela de serviços, por regime.
 *  - A composição segue a metodologia SICRO (equipamentos com utilização
 *    produtiva/improdutiva, produção da equipe, FIC, momento de transporte) e
 *    é guardada como publicada, junto ao custo — não é convertida em
 *    coeficientes. Itens de transporte entram como atividades auxiliares.
 *  - Insumos (materiais, mão de obra, equipamentos) recebem o preço publicado
 *    na própria composição; equipamento = custo horário produtivo (o
 *    improdutivo fica registrado).
 *  - Momento de transporte: sem custo publicado (depende da DMT da obra).
 *  - Uma região por competência (a região fica registrada na importação).
 */
import { dec, lerNumero } from "@/lib/calculo/decimal";
import type { ArquivoEntrada } from "../leitores/arquivo";
import { PastaXlsx, texto, type LinhaXlsx } from "../leitores/xlsx";
import type { Adaptador, Emissor, Identificacao } from "../tipos";
import type { AnaliticaSicro } from "./sicro-xlsx";

const RE_ARQUIVO = /^(\d{4})(\d{2})_(.+?)_(SEM|COM)_DESONERACAO_XLS_(SERVICOS|COMPOSICAO)\.xlsx$/i;
const RE_SERVICO = /^(ED|RO|CO)-\d+$/;
const RE_INSUMO = /^([A-Z]{2,5})-(\d+)\s+([\s\S]*)$/;
const MESES = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
const REGIME = { SEM: "SEM_DESONERACAO", COM: "COM_DESONERACAO" } as const;
const NOME_REGIME = { SEM: "Sem desoneração", COM: "Com desoneração" } as const;
const CADERNO: Record<string, string> = { ED: "Edificações", RO: "Rodoviárias", CO: "Consultoria e projetos" };

const norm = (s: string | null) => (s ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();
const limpo = (s: string | null) => { const t = (s ?? "").replace(/\s+/g, " ").trim(); return t || null; };
const nomeArq = (a: ArquivoEntrada) => a.nome.split(/[\\/]/).pop()!.normalize("NFC");
/** "LESTE" → "Leste"; "JEQUITINHONHA_E_MUCURI" → "Jequitinhonha e Mucuri" */
/**
 * Nome adotado para a região (o arquivo e a planilha dizem só "Leste"; a
 * região Leste do DER-MG abrange a Zona da Mata).
 */
const NOME_ADOTADO: Record<string, string> = { LESTE: "Leste e Zona da Mata" };
const nomeRegiao = (r: string) => r.toLowerCase().split("_").map((p, i) => (i > 0 && ["e", "de", "do", "da"].includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");

type Reg = "SEM" | "COM";
type Tipo = "SERVICOS" | "COMPOSICAO";

function classificar(arquivos: ArquivoEntrada[]) {
  const achados = new Map<`${Reg}${Tipo}`, ArquivoEntrada>();
  const regioes = new Set<string>();
  const comps = new Set<string>();
  for (const a of arquivos) {
    const m = RE_ARQUIVO.exec(nomeArq(a));
    if (!m) continue;
    achados.set(`${m[4].toUpperCase() as Reg}${m[5].toUpperCase() as Tipo}`, a);
    regioes.add(m[3].toUpperCase());
    comps.add(`${m[1]}-${m[2]}`);
  }
  const regimes = (["SEM", "COM"] as Reg[]).filter((r) => achados.has(`${r}SERVICOS`) || achados.has(`${r}COMPOSICAO`));
  return { achados, regioes, comps, regimes };
}

/** Cabeçalho do relatório: "Região Leste - S/ Desoneração" e "JULHO/2026". */
async function cabecalho(pasta: PastaXlsx): Promise<{ regiao: string; regime: Reg; competencia: string } | null> {
  const aba = pasta.abas.find((a) => norm(a.nome) === "RELATÓRIO");
  if (!aba) return null;
  let regiao: string | null = null;
  let regime: Reg | null = null;
  for await (const l of pasta.linhas(aba.nome)) {
    const t = limpo(texto(l, 0));
    if (!t) { if (l.numero > 80) break; continue; }
    const r = /^Região (.+?) - ([SC])\/ Desoneração$/i.exec(t);
    if (r) { regiao = r[1]; regime = r[2].toUpperCase() === "S" ? "SEM" : "COM"; continue; }
    const m = /^([A-ZÇ]+)\/(\d{4})$/.exec(norm(t));
    if (regiao && m && MESES.includes(m[1])) return { regiao, regime: regime!, competencia: `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, "0")}` };
    if (l.numero > 80) break;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Composições (aba "Relatório" do arquivo COMPOSICAO)
// ---------------------------------------------------------------------------

type Secao = "equipamentos" | "maoDeObra" | "materiais" | "auxiliares" | "itensTransporte" | "momentoTransporte";
const SECOES: Record<string, Secao> = {
  EQUIPAMENTO: "equipamentos", "MÃO-DE-OBRA": "maoDeObra", MATERIAIS: "materiais", "SERVIÇOS": "auxiliares",
  "ITENS DE TRANSPORTE": "itensTransporte", "MOMENTO DE TRANSPORTE": "momentoTransporte",
};
const TOTAIS: Record<string, keyof AnaliticaSicro["totais"]> = {
  "TOTAL DE EQUIPAMENTOS:": "equipamentos", "TOTAL DE MÃO DE OBRA:": "maoDeObra", "TOTAL DE MATERIAIS:": "material",
  "TOTAL DE SERVIÇOS AUXILIARES:": "auxiliares", "TOTAL DE ITENS DE TRANSPORTE:": "itensTransporte", "TOTAL DE MOMENTO DE TRANSPORTE:": "transporte",
};

export interface InsumoSicor { codigo: string; descricao: string | null; unidade: string | null; grupo: string; preco: string | null; atributos?: Record<string, string | null> }
interface BlocoSicor { codigo: string; descricao: string | null; unidade: string | null; linha: number; analitica: AnaliticaSicro; insumos: InsumoSicor[] }

/** Separa "MATRO-1781 Argamassa expansiva…" em código e descrição. */
function codigoDescricao(t: string | null): { codigo: string; descricao: string | null } | null {
  const m = RE_INSUMO.exec((t ?? "").trim());
  return m ? { codigo: `${m[1]}-${m[2]}`, descricao: limpo(m[3]) } : null;
}

async function lerComposicoes(pasta: PastaXlsx, arquivo: string): Promise<Map<string, BlocoSicor>> {
  const aba = pasta.abas.find((a) => norm(a.nome) === "RELATÓRIO");
  if (!aba) throw new Error(`${arquivo}: aba "Relatório" não encontrada.`);
  const blocos = new Map<string, BlocoSicor>();
  let atual: BlocoSicor | null = null;
  let secao: Secao | null = null;
  const fechar = () => {
    if (!atual) return;
    const t = atual.analitica.totais;
    const v = (k: string) => lerNumero(t[k] ?? null) ?? dec(0);
    // itens de transporte foram listados com as atividades auxiliares: o total também
    if (t.itensTransporte) t.auxiliares = v("auxiliares").plus(v("itensTransporte")).toString();
    // subtotal como no SICRO: execução + FIC + material + auxiliares (antes do momento de transporte)
    t.subtotal = v("execucaoUnitario").plus(v("fic")).plus(v("material")).plus(v("auxiliares")).toString();
    blocos.set(atual.codigo, atual);
  };
  for await (const l of pasta.linhas(aba.nome)) {
    const t = (c: number) => texto(l, c);
    const a = norm(t(0));
    if (a.startsWith("SERVIÇO:")) {
      fechar();
      const m = /^Serviço:\s*((?:ED|RO|CO)-\d+)\s*-\s*([\s\S]*)$/i.exec(t(0)!.trim());
      if (!m) throw new Error(`${arquivo}, linha ${l.numero}: código do serviço não reconhecido ("${t(0)}").`);
      const un = limpo((t(28) ?? "").replace(/^Unidade:\s*/i, ""));
      atual = {
        codigo: m[1], descricao: limpo(m[2]), unidade: un, linha: l.numero, insumos: [],
        analitica: { fic: null, producao: { quantidade: null, unidade: un }, equipamentos: [], maoDeObra: [], materiais: [], auxiliares: [], tempoFixo: [], transporte: [], totais: {}, observacoes: [] },
      };
      secao = null;
      continue;
    }
    if (!atual) continue;
    if (a.startsWith("RELATÓRIO DE COMPOSIÇÃO") || a.startsWith("REGIÃO ") || /^[A-ZÇ]+\/\d{4}$/.test(a)) { secao = null; continue; }
    if (SECOES[a]) { secao = SECOES[a]; continue; }
    const an = atual.analitica;
    if (TOTAIS[a]) { an.totais[TOTAIS[a]] = t(33); secao = null; continue; }
    if (norm(t(14)) === "CUSTO HORÁRIO DA EXECUÇÃO") { an.totais.execucaoHorario = t(30); continue; }
    if (a === "PRODUÇÃO DA EQUIPE") { an.producao.quantidade = t(5); an.totais.execucaoUnitario = t(30); continue; }
    if (a.startsWith("FATOR DE INFLUÊNCIA DE CHUVA")) { an.fic = t(5); an.totais.fic = t(30); continue; }
    if (norm(t(14)) === "CUSTO UNITÁRIO DO SERVIÇO:") { an.totais.total = t(33); if (a && a !== "ESTE SERVIÇO SEGUE A METODOLOGIA SICOR.") an.observacoes.push(limpo(t(0))!); secao = null; continue; }
    if (!secao || !a) continue;
    const cd = codigoDescricao(t(0));
    if (!cd) continue;
    switch (secao) {
      case "equipamentos":
        an.equipamentos.push({ codigo: cd.codigo, descricao: cd.descricao, quantidade: t(31), operativa: t(7), improdutiva: t(12), custoProdutivo: t(17), custoImprodutivo: t(25), custoHorario: t(37) });
        atual.insumos.push({ codigo: cd.codigo, descricao: cd.descricao, unidade: "h", grupo: "Equipamento", preco: t(17), atributos: { custo_improdutivo: t(25) } });
        break;
      case "maoDeObra":
        an.maoDeObra.push({ codigo: cd.codigo, descricao: cd.descricao, quantidade: t(30), unidade: "h", custoHorario: t(19), custo: t(38) });
        atual.insumos.push({ codigo: cd.codigo, descricao: cd.descricao, unidade: "h", grupo: "Mão de obra", preco: t(19), atributos: { encargos_sociais_pct: t(11) } });
        break;
      case "materiais":
        an.materiais.push({ codigo: cd.codigo, descricao: cd.descricao, quantidade: t(13), unidade: limpo(t(24)), precoUnitario: t(29), custo: t(39) });
        atual.insumos.push({ codigo: cd.codigo, descricao: cd.descricao, unidade: limpo(t(24)), grupo: "Material", preco: t(29) });
        break;
      case "auxiliares":
        an.auxiliares.push({ codigo: cd.codigo, descricao: cd.descricao, quantidade: t(10), unidade: limpo(t(19)), custoUnitario: t(27), custo: t(37) });
        break;
      case "itensTransporte": // custo por unidade do serviço: entra como atividade auxiliar
        an.auxiliares.push({ codigo: cd.codigo, descricao: `${cd.descricao ?? ""}${t(9) ? ` (fórmula ${limpo(t(9))}; X1 ${t(21) ?? "—"}, X2 ${t(27) ?? "—"})` : ""}`, quantidade: t(4), unidade: limpo(t(7)), custoUnitario: t(34), custo: t(40) });
        break;
      case "momentoTransporte": {
        // "Rod.Pavim. RO-00893 0,89 0,0000 / Rev.Prim. … / Leito Nat. …": composição de transporte e preço por tipo de via
        const vias = (t(10) ?? "").split(/\n/).map((x) => x.split(/\t+/).map((y) => y.trim()).filter(Boolean));
        const via = (r: RegExp) => { const v = vias.find((x) => r.test(x[0] ?? "")); return v ? `${v[1] ?? ""} (R$ ${v[2] ?? "—"})`.trim() : null; };
        an.transporte.push({ item: cd.codigo, descricao: cd.descricao, quantidade: t(5), unidade: limpo(t(8)), ln: via(/^Leito/i), rp: via(/^Rev/i), p: via(/^Rod/i), fit: null, custo: t(41) });
        break;
      }
    }
  }
  fechar();
  if (!blocos.size) throw new Error(`${arquivo}: nenhuma composição encontrada no layout conhecido.`);
  return blocos;
}

// ---------------------------------------------------------------------------
// Serviços (aba "Relatório" do arquivo SERVICOS)
// ---------------------------------------------------------------------------

async function* servicos(pasta: PastaXlsx, arquivo: string): AsyncGenerator<{ l: LinhaXlsx; codigo: string; grupo: string | null; caderno: string | null }> {
  const aba = pasta.abas.find((a) => norm(a.nome) === "RELATÓRIO");
  if (!aba) throw new Error(`${arquivo}: aba "Relatório" não encontrada.`);
  let cab = false;
  let grupo: string | null = null;
  let caderno: string | null = null;
  for await (const l of pasta.linhas(aba.nome)) {
    const c0 = limpo(texto(l, 0));
    if (!c0) continue;
    const n = norm(c0);
    if (n.startsWith("TABELA REFERENCIAL DE PREÇOS UNITÁRIOS")) { caderno = c0.replace(/^tabela referencial de preços unitários para\s*/i, ""); continue; }
    if (n === "CÓDIGO") {
      const lido = [0, 2, 6, 7].map((i) => norm(texto(l, i))).join("|");
      if (lido !== "CÓDIGO|DESCRIÇÃO DO SERVIÇO|UNIDADE|CUSTO UNITÁRIO") throw new Error(`${arquivo}: cabeçalho diferente do layout conhecido (${lido}).`);
      cab = true;
      continue;
    }
    if (!cab) continue;
    if (/^\d+$/.test(c0)) { grupo = limpo(texto(l, 2)); continue; } // título de grupo (código numérico)
    if (RE_SERVICO.test(c0)) yield { l, codigo: c0, grupo, caderno };
  }
  if (!cab) throw new Error(`${arquivo}: cabeçalho da tabela de serviços não encontrado.`);
}

export const adaptadorSicorXlsx: Adaptador = {
  id: "sicor-mg-xlsx",
  versao: "1.0.0",
  fonte: "SICOR",
  descricao: "SICOR-MG (DER-MG/SEINFRA) — tabelas XLSX de serviços e de composições por região (sem e/ou com desoneração)",

  async identificar(arquivos, { uf }) {
    const { achados, regioes, comps, regimes } = classificar(arquivos);
    if (!regimes.length) return null;
    if (uf !== "MG") return { ok: false, motivo: "O SICOR é de Minas Gerais: importe com a UF MG." };
    if (regioes.size > 1) return { ok: false, motivo: `Arquivos de regiões diferentes (${[...regioes].map(nomeRegiao).join(", ")}): importe uma região por vez.` };
    if (comps.size > 1) return { ok: false, motivo: `Arquivos de meses diferentes (${[...comps].join(", ")}).` };
    const faltando = regimes.flatMap((r) => (["SERVICOS", "COMPOSICAO"] as Tipo[]).filter((t) => !achados.has(`${r}${t}`)).map((t) => `${t === "SERVICOS" ? "serviços" : "composições"} ${NOME_REGIME[r].toLowerCase()}`));
    if (faltando.length) return { ok: false, motivo: `Pacote SICOR incompleto: falta a planilha de ${faltando.join("; ")}.` };
    const token = [...regioes][0];
    const regiaoArquivo = nomeRegiao(token);
    const regiao = NOME_ADOTADO[token] ?? regiaoArquivo;
    const competencia = [...comps][0];
    for (const a of achados.values()) {
      const c = await cabecalho(await PastaXlsx.abrir(await a.bytes()));
      if (!c) return { ok: false, motivo: `${nomeArq(a)}: cabeçalho "Região … - S/ Desoneração" e mês/ano não encontrado (layout desconhecido).` };
      const m = RE_ARQUIVO.exec(nomeArq(a))!;
      if (norm(c.regiao) !== norm(regiaoArquivo) || c.regime !== m[4].toUpperCase() || c.competencia !== competencia) {
        return { ok: false, motivo: `${nomeArq(a)}: o conteúdo indica Região ${c.regiao}, ${NOME_REGIME[c.regime].toLowerCase()}, ${c.competencia} — diferente do nome do arquivo.` };
      }
    }
    return {
      ok: true,
      identificacao: {
        adaptador: this.id,
        versao: this.versao,
        fonte: "SICOR",
        uf,
        competencia,
        layout: `SICOR-MG — Região ${regiao}: tabela de serviços e relatório de composições (XLSX)`,
        // a região vai no nome do regime: aparece na escolha da base e na referência de preço dos itens
        regimes: regimes.map((r) => ({ codigo: REGIME[r], nome: `${NOME_REGIME[r]} — Região ${regiao}` })),
        arquivos: regimes.flatMap((r) => (["SERVICOS", "COMPOSICAO"] as Tipo[]).map((t) => ({
          nome: nomeArq(achados.get(`${r}${t}`)!), papel: `${t === "SERVICOS" ? "Tabela de serviços" : "Relatório de composições"} — ${NOME_REGIME[r].toLowerCase()} — Região ${regiao}`,
        }))),
        dataEmissao: null,
        observacoes: [
          `Região ${regiao}: o SICOR-MG publica preços por região; esta base fica registrada como Região ${regiao}.`,
          ...(regimes.length === 1 ? [`Somente o regime ${NOME_REGIME[regimes[0]].toLowerCase()} foi enviado.`] : []),
          "Três cadernos: Edificações (ED), Rodoviárias (RO) e Consultoria e projetos (CO).",
          "Custo do serviço = valor publicado na tabela de serviços; composição guardada como publicada (metodologia SICRO: produção da equipe, FIC, transporte).",
          "Insumos com o preço publicado nas composições (equipamento = custo horário produtivo). Os relatórios de insumos do pacote não são usados.",
          "Momento de transporte sem custo: depende da DMT da obra.",
        ],
      },
    };
  },

  async ler(arquivos, ident: Identificacao, emitir: Emissor) {
    const { achados, regimes } = classificar(arquivos);
    const escolhidos = new Set(ident.regimes.map((r) => r.codigo));
    const regiao = /Região (.+?):/.exec(ident.layout)?.[1] ?? null;
    for (const r of regimes) {
      const regime = REGIME[r];
      if (!escolhidos.has(regime)) continue;
      const aC = achados.get(`${r}COMPOSICAO`)!;
      const nC = nomeArq(aC);
      const blocos = await lerComposicoes(await PastaXlsx.abrir(await aC.bytes()), nC);

      // serviços: custo publicado + composição
      const aS = achados.get(`${r}SERVICOS`)!;
      const nS = nomeArq(aS);
      const vistos = new Set<string>();
      for await (const { l, codigo, grupo } of servicos(await PastaXlsx.abrir(await aS.bytes()), nS)) {
        const base = { arquivo: nS, planilha: "Relatório", linha: l.numero };
        if (vistos.has(codigo)) {
          await emitir.ocorrencia({ ...base, regra: "SERVICO_REPETIDO", severidade: "INFO", mensagem: `Serviço ${codigo} repetido na tabela — ignorado.` });
          continue;
        }
        vistos.add(codigo);
        const descricao = limpo(texto(l, 2));
        const unidade = limpo(texto(l, 6));
        await emitir.item({
          ...base, tipo: "COMPOSICAO", codigo, descricao, unidade, grupo,
          atributos: { caderno: CADERNO[codigo.slice(0, 2)], ...(regiao ? { "região": regiao } : {}) }, prioridade: 10,
        });
        const bruto = texto(l, 7);
        const valor = lerNumero(bruto);
        if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Custo não numérico para o serviço ${codigo}.`, valor: bruto });
        const bloco = blocos.get(codigo);
        if (!bloco) {
          await emitir.ocorrencia({ ...base, regra: "SEM_ANALITICA", severidade: "AVISO", mensagem: `Serviço ${codigo} sem composição no relatório de composições (${NOME_REGIME[r].toLowerCase()}).` });
        } else {
          const total = lerNumero(bloco.analitica.totais.total ?? null);
          if (!total || !valor || !total.eq(valor)) {
            await emitir.ocorrencia({ ...base, regra: "ANALITICO_DIVERGENTE", severidade: "AVISO", mensagem: `Serviço ${codigo}: custo da tabela (${bruto}) diferente do custo unitário da composição (${bloco.analitica.totais.total ?? "—"}).` });
          }
        }
        const zero = valor !== null && valor.isZero();
        await emitir.preco({
          ...base, tipo: "COMPOSICAO", codigo, regime, valorTexto: bruto, valor: valor && !zero ? valor.toString() : null,
          atributos: { ...(bloco ? { analitica_sicro: bloco.analitica } : {}), ...(zero ? { sem_custo: "custo zero na publicação" } : {}) },
        });
      }
      // composições auxiliares (usadas dentro de outras, ex.: "servente com encargos complementares"):
      // não constam da tabela de serviços; entram com o custo unitário publicado no relatório de composições
      let auxiliares = 0;
      for (const [codigo, b] of blocos) {
        if (vistos.has(codigo)) continue;
        auxiliares++;
        const base = { arquivo: nC, planilha: "Relatório", linha: b.linha };
        await emitir.item({
          ...base, tipo: "COMPOSICAO", codigo, descricao: b.descricao, unidade: b.unidade, grupo: "Composição auxiliar",
          atributos: { caderno: CADERNO[codigo.slice(0, 2)], ...(regiao ? { "região": regiao } : {}), auxiliar: "não consta da tabela de serviços" }, prioridade: 20,
        });
        const bruto = b.analitica.totais.total ?? null;
        const valor = lerNumero(bruto);
        await emitir.preco({ ...base, tipo: "COMPOSICAO", codigo, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null, atributos: { analitica_sicro: b.analitica } });
      }
      if (auxiliares) {
        await emitir.ocorrencia({ arquivo: nC, regra: "COMPOSICOES_AUXILIARES", severidade: "INFO", mensagem: `${auxiliares} composição(ões) auxiliar(es) (${NOME_REGIME[r].toLowerCase()}) não constam da tabela de serviços: importadas com o custo unitário publicado no relatório de composições.` });
      }

      // insumos: o preço publicado nas composições (um por código e regime)
      const precos = new Map<string, string | null>();
      for (const b of blocos.values()) {
        for (const ins of b.insumos) {
          const valor = lerNumero(ins.preco);
          const anterior = precos.get(ins.codigo);
          if (anterior !== undefined) {
            const v = valor?.toString() ?? null;
            if (anterior !== v) {
              await emitir.ocorrencia({ arquivo: nC, linha: b.linha, regra: "PRECO_INSUMO_DIVERGENTE", severidade: "AVISO", mensagem: `Insumo ${ins.codigo} com preço ${ins.preco ?? "—"} na composição ${b.codigo}, diferente do já lido (${anterior ?? "sem preço"}); mantido o primeiro.` });
            }
            continue;
          }
          precos.set(ins.codigo, valor?.toString() ?? null);
          const base = { arquivo: nC, planilha: "Relatório", linha: b.linha };
          await emitir.item({ ...base, tipo: "INSUMO", codigo: ins.codigo, descricao: ins.descricao, unidade: ins.unidade, grupo: ins.grupo, prioridade: r === "SEM" ? 10 : 11 });
          await emitir.preco({ ...base, tipo: "INSUMO", codigo: ins.codigo, regime, valorTexto: ins.preco, valor: valor && !valor.isZero() ? valor.toString() : null, atributos: ins.atributos ?? null });
        }
      }
    }
  },
};
