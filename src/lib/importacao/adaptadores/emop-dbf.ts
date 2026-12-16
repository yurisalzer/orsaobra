/**
 * Adaptador EMOP-RJ — arquivos DBF mensais (EMOP, DIPR, COMP, MAT, ELEM, REUT).
 * Layout verificado no boletim de 09/2026 (ver docs/LAYOUTS.md). A partir de
 * 11/2026 a EMOP publica as mesmas tabelas em XLSX (adaptador emop-xlsx).
 * As regras de leitura ficam em emop-comum.ts.
 */
import type { ArquivoEntrada } from "../leitores/arquivo";
import { decodificadores, lerCabecalhoDbf, lerDbf, type CampoDbf } from "../leitores/dbf";
import type { Adaptador, Emissor, Identificacao } from "../tipos";
import {
  ASSINATURAS, OBSERVACOES_REGRAS, ORDEM_PAPEIS, PAPEIS, REGIMES, TABELAS, competenciaEmop, lerTabelasEmop, regimeEmop, type Tabela,
} from "./emop-comum";

export { formatarCodigoEmop, juntarDescricao, regimeEmop } from "./emop-comum";

const RE_ARQ = /^(EMOP|DIPR|COMP|MAT|ELEM|REUT)(\d{2})(\d{2})\.dbf$/i;

function localizar(arquivos: ArquivoEntrada[]) {
  const achados = new Map<Tabela, { arq: ArquivoEntrada; mmaa: string }>();
  for (const a of arquivos) {
    const m = RE_ARQ.exec(a.nome);
    if (m) achados.set(m[1].toUpperCase() as Tabela, { arq: a, mmaa: m[2] + m[3] });
  }
  return achados;
}

function conferirAssinatura(t: Tabela, campos: CampoDbf[]): string | null {
  const tem = new Set(campos.map((c) => `${c.nome}:${c.tipo}`));
  const faltam = ASSINATURAS[t].filter((x) => !tem.has(x));
  return faltam.length ? `${t}: campos ausentes ou de tipo diferente: ${faltam.join(", ")}` : null;
}

export const adaptadorEmopDbf: Adaptador = {
  id: "emop-dbf",
  versao: "1.0.0",
  fonte: "EMOP",
  descricao: "EMOP-RJ — boletim mensal em DBF (EMOP, DIPR, COMP, MAT, ELEM, REUT)",

  regimeDoCodigo(tipo, codigo) {
    return tipo === "COMPOSICAO" ? regimeEmop(codigo) : null;
  },

  async identificar(arquivos, { uf }) {
    const achados = localizar(arquivos);
    if (achados.size === 0) return null;
    const faltam = TABELAS.filter((t) => !achados.has(t));
    if (faltam.length) return { ok: false, motivo: `Arquivos EMOP incompletos: faltam ${faltam.map((t) => `${t}MMAA.dbf`).join(", ")}.` };
    const meses = new Set([...achados.values()].map((a) => a.mmaa));
    if (meses.size > 1) return { ok: false, motivo: `Arquivos de competências diferentes: ${[...meses].join(", ")}.` };
    if (uf !== "RJ") return { ok: false, motivo: "A EMOP publica apenas para o Estado do Rio de Janeiro (UF RJ)." };
    const mmaa = [...meses][0];
    const competencia = competenciaEmop(mmaa);
    if (!competencia) return { ok: false, motivo: `Mês inválido no nome dos arquivos: ${mmaa}.` };

    const observacoes: string[] = [];
    let dataArquivo: string | null = null;
    for (const t of TABELAS) {
      try {
        const cab = await lerCabecalhoDbf(achados.get(t)!.arq.abrir());
        const erro = conferirAssinatura(t, cab.campos);
        if (erro) return { ok: false, motivo: `Layout não reconhecido — ${erro}.` };
        dataArquivo ??= cab.ultimaAtualizacao;
        if (cab.ultimaAtualizacao && cab.ultimaAtualizacao.slice(0, 7) < competencia) {
          observacoes.push(`${t}: data gravada no arquivo (${cab.ultimaAtualizacao}) é anterior à competência.`);
        }
      } catch (e) {
        return { ok: false, motivo: `${achados.get(t)!.arq.nome}: ${(e as Error).message}` };
      }
    }
    observacoes.push(...OBSERVACOES_REGRAS);
    return {
      ok: true,
      identificacao: {
        adaptador: this.id,
        versao: this.versao,
        fonte: "EMOP",
        uf: "RJ",
        competencia,
        layout: "EMOP DBF (dBase III, CP850)",
        regimes: REGIMES,
        arquivos: ORDEM_PAPEIS.map((t) => ({ nome: achados.get(t)!.arq.nome, papel: PAPEIS[t] })),
        dataEmissao: dataArquivo,
        observacoes,
      },
    };
  },

  async ler(arquivos, _ident: Identificacao, emitir: Emissor) {
    const a = localizar(arquivos);
    await lerTabelasEmop({
      nome: (t) => a.get(t)!.arq.nome,
      registros: (t) => lerDbf(a.get(t)!.arq.abrir(), { decodificar: decodificadores.cp850, aparar: false }),
    }, emitir);
  },
};
