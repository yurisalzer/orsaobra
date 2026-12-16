/**
 * Adaptador EMOP-RJ — boletim mensal em XLSX (a partir de 11/2026 a EMOP
 * deixou de publicar os DBF). Verificado no boletim de 11/2026 (ver
 * docs/LAYOUTS.md).
 *
 * São as mesmas seis tabelas e os mesmos campos dos DBF (EMOP, DIPR, COMP,
 * MAT, ELEM, REUT), uma por arquivo `TTTTMMAA.xlsx`, com uma aba e o nome dos
 * campos na primeira linha. As regras de leitura são as de emop-comum.ts.
 *
 * Diferenças tratadas aqui:
 *  - Os textos vêm sem os espaços de preenchimento do DBF. A descrição longa
 *    continua cortada na largura do antigo campo (60 no DIPR, 40 no MAT e no
 *    REUT), inclusive no meio de palavras ("…REGIAO METROP" + "OLITANA…"):
 *    parte com a largura cheia continua na seguinte; parte mais curta termina
 *    numa quebra (espaço). É a mesma regra do DBF.
 *  - Os números vêm como número do Excel, às vezes com resíduo de ponto
 *    flutuante (1.1964999999999999); o leitor de XLSX devolve o valor exato
 *    que o Excel exibe (1.1965), dentro das casas decimais dos campos do DBF.
 *  - Não há data de atualização gravada nas tabelas (dataEmissao fica vazia).
 */
import type { ArquivoEntrada } from "../leitores/arquivo";
import { PastaXlsx, type LinhaXlsx } from "../leitores/xlsx";
import type { Adaptador, Emissor, Identificacao } from "../tipos";
import {
  ASSINATURAS, OBSERVACOES_REGRAS, ORDEM_PAPEIS, PAPEIS, REGIMES, TABELAS, competenciaEmop, lerTabelasEmop, regimeEmop,
  type RegistroEmop, type Tabela,
} from "./emop-comum";

const RE_ARQ = /^(EMOP|DIPR|COMP|MAT|ELEM|REUT)(\d{2})(\d{2})\.xlsx$/i;

/** Largura dos campos de descrição (a mesma dos DBF), usada para juntar as partes. */
export const LARGURA_DESCRICAO: Partial<Record<Tabela, Record<string, number>>> = {
  DIPR: { DESCR1: 60, DESCR2: 60, DESCR3: 60, DESCR4: 60, DESCR5: 60, DESCR6: 60 },
  MAT: { DESCRICAO: 40, DESCR1: 40, DESCR2: 40, DESCR3: 40 },
  REUT: { DESCRICAO: 40, DESCR1: 40, DESCR2: 40, DESCR3: 40 },
};

const nomesCampos = (t: Tabela) => ASSINATURAS[t].map((c) => c.split(":")[0]);

function localizar(arquivos: ArquivoEntrada[]) {
  const achados = new Map<Tabela, { arq: ArquivoEntrada; mmaa: string }>();
  for (const a of arquivos) {
    const m = RE_ARQ.exec(a.nome);
    if (m) achados.set(m[1].toUpperCase() as Tabela, { arq: a, mmaa: m[2] + m[3] });
  }
  return achados;
}

/** Abre a pasta e devolve a primeira aba e as colunas de cada campo (pela 1ª linha). */
async function abrir(arq: ArquivoEntrada, t: Tabela) {
  const pasta = await PastaXlsx.abrir(await arq.bytes());
  const aba = pasta.abas[0]?.nome;
  if (!aba) throw new Error("planilha sem abas");
  const linhas = pasta.linhas(aba);
  const primeira = (await linhas.next()).value as LinhaXlsx | undefined;
  const colunas = new Map<string, number>();
  for (const [col, cel] of primeira?.celulas ?? []) {
    const nome = cel.valor?.trim().toUpperCase();
    if (nome) colunas.set(nome, col);
  }
  const faltam = nomesCampos(t).filter((c) => !colunas.has(c));
  return { linhas, colunas, faltam };
}

/**
 * Texto da célula no formato do DBF: descrições com a largura cheia ficam como
 * estão (o texto continua na parte seguinte); as mais curtas recebem um espaço
 * no fim, que juntarDescricao entende como quebra.
 */
function valor(l: LinhaXlsx, col: number | undefined, largura?: number): string | null {
  if (col === undefined) return null;
  const v = l.celulas.get(col)?.valor;
  if (v === undefined || v === null || v.trim() === "") return null;
  if (!largura) return v.trim();
  const t = v.trimEnd();
  return t.length >= largura ? t : `${t} `;
}

async function* registros(arq: ArquivoEntrada, t: Tabela): AsyncGenerator<{ linha: number; registro: RegistroEmop }> {
  const { linhas, colunas, faltam } = await abrir(arq, t);
  if (faltam.length) throw new Error(`${arq.nome}: colunas ausentes: ${faltam.join(", ")}`);
  const larguras = LARGURA_DESCRICAO[t] ?? {};
  for await (const l of linhas) {
    const registro: RegistroEmop = {};
    let vazia = true;
    for (const campo of nomesCampos(t)) {
      const v = valor(l, colunas.get(campo), larguras[campo]);
      registro[campo] = v;
      if (v !== null) vazia = false;
    }
    if (!vazia) yield { linha: l.numero, registro };
  }
}

export const adaptadorEmopXlsx: Adaptador = {
  id: "emop-xlsx",
  versao: "1.0.0",
  fonte: "EMOP",
  descricao: "EMOP-RJ — boletim mensal em XLSX (EMOP, DIPR, COMP, MAT, ELEM, REUT)",

  regimeDoCodigo(tipo, codigo) {
    return tipo === "COMPOSICAO" ? regimeEmop(codigo) : null;
  },

  async identificar(arquivos, { uf }) {
    const achados = localizar(arquivos);
    if (achados.size === 0) return null;
    const faltam = TABELAS.filter((t) => !achados.has(t));
    if (faltam.length) return { ok: false, motivo: `Arquivos EMOP incompletos: faltam ${faltam.map((t) => `${t}MMAA.xlsx`).join(", ")}.` };
    const meses = new Set([...achados.values()].map((a) => a.mmaa));
    if (meses.size > 1) return { ok: false, motivo: `Arquivos de competências diferentes: ${[...meses].join(", ")}.` };
    if (uf !== "RJ") return { ok: false, motivo: "A EMOP publica apenas para o Estado do Rio de Janeiro (UF RJ)." };
    const mmaa = [...meses][0];
    const competencia = competenciaEmop(mmaa);
    if (!competencia) return { ok: false, motivo: `Mês inválido no nome dos arquivos: ${mmaa}.` };

    for (const t of TABELAS) {
      const arq = achados.get(t)!.arq;
      try {
        const { faltam: ausentes } = await abrir(arq, t);
        if (ausentes.length) return { ok: false, motivo: `Layout não reconhecido — ${arq.nome}: colunas ausentes: ${ausentes.join(", ")}.` };
      } catch (e) {
        return { ok: false, motivo: `${arq.nome}: ${(e as Error).message}` };
      }
    }
    return {
      ok: true,
      identificacao: {
        adaptador: this.id,
        versao: this.versao,
        fonte: "EMOP",
        uf: "RJ",
        competencia,
        layout: "EMOP XLSX (mesmos campos do DBF, cabeçalho na 1ª linha)",
        regimes: REGIMES,
        arquivos: ORDEM_PAPEIS.map((t) => ({ nome: achados.get(t)!.arq.nome, papel: PAPEIS[t] })),
        dataEmissao: null,
        observacoes: [
          "Descrições juntadas pela largura dos antigos campos do DBF (60 no DIPR, 40 no MAT e no REUT).",
          ...OBSERVACOES_REGRAS,
        ],
      },
    };
  },

  async ler(arquivos, _ident: Identificacao, emitir: Emissor) {
    const a = localizar(arquivos);
    await lerTabelasEmop({ nome: (t) => a.get(t)!.arq.nome, registros: (t) => registros(a.get(t)!.arq, t) }, emitir);
  },
};
