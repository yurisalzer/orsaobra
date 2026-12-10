/**
 * Dados da página inicial: indicadores, trabalhos recentes (só os que o
 * usuário pode abrir), bases vigentes e pendências de importação.
 */
import type { Executor } from "@/lib/banco/executor";
import { possuiPermissao, type Permissao } from "@/lib/auth/permissoes";
import { idsComAcesso } from "@/lib/acesso";

export interface UsuarioInicio { id: string; permissoes: readonly Permissao[]; organizacaoId: string }

export interface Indicadores {
  obras: number;
  orcamentosEmElaboracao: number;
  orcamentosFechados: number;
  contratosVigentes: number;
  medicoesAbertas: number;
}

export interface TrabalhoRecente {
  tipo: "ORCAMENTO" | "MEDICAO";
  titulo: string;
  subtitulo: string;
  situacao: "EM_ELABORACAO" | "FECHADO" | "ABERTA";
  href: string;
  /** data/hora da última alteração (ISO) */
  atualizadoEm: string;
}

export interface BaseVigente { fonte: string; uf: string; competencia: string; numero: number }
export interface BasePendente { fonte: string; uf: string; competencia: string }

export interface PainelInicio {
  indicadores: Indicadores;
  recentes: TrabalhoRecente[];
  vigentes: BaseVigente[];
  basesPublicadas: number;
  pendentes: BasePendente[];
}

const LIMITE_RECENTES = 6;

export async function painelInicio(ex: Executor, u: UsuarioInicio): Promise<PainelInicio> {
  const verOrc = possuiPermissao(u.permissoes, "ORCAMENTOS_VER");
  const verMed = possuiPermissao(u.permissoes, "MEDICOES_VER");
  const importa = possuiPermissao(u.permissoes, "IMPORTACAO");

  const [[ind], vigentes, [pub], pendentes, orcIds, ctrIds] = await Promise.all([
    ex.consulta<Indicadores>(
      // indicadores da organização ativa
      `SELECT (SELECT count(*)::int FROM obra o WHERE o.organizacao_id = $1) AS obras,
              (SELECT count(*)::int FROM orcamento oc JOIN obra o ON o.id = oc.obra_id
                WHERE o.organizacao_id = $1 AND NOT EXISTS (SELECT 1 FROM orcamento_revisao r WHERE r.orcamento_id = oc.id AND r.status = 'FECHADA')) AS "orcamentosEmElaboracao",
              (SELECT count(*)::int FROM orcamento oc JOIN obra o ON o.id = oc.obra_id
                WHERE o.organizacao_id = $1 AND EXISTS (SELECT 1 FROM orcamento_revisao r WHERE r.orcamento_id = oc.id AND r.status = 'FECHADA')) AS "orcamentosFechados",
              (SELECT count(*)::int FROM contrato c JOIN obra o ON o.id = c.obra_id WHERE o.organizacao_id = $1 AND c.situacao = 'VIGENTE') AS "contratosVigentes",
              (SELECT count(*)::int FROM medicao m JOIN contrato c ON c.id = m.contrato_id JOIN obra o ON o.id = c.obra_id
                WHERE o.organizacao_id = $1 AND m.situacao = 'EM_ELABORACAO') AS "medicoesAbertas"`,
      [u.organizacaoId],
    ),
    // a competência publicada mais recente de cada fonte e UF
    ex.consulta<BaseVigente>(
      `SELECT DISTINCT ON (f.codigo, b.uf) f.codigo AS fonte, b.uf, to_char(b.competencia, 'MM/YYYY') AS competencia, r.numero
         FROM base_revisao r JOIN base_mensal b ON b.id = r.base_id JOIN fonte f ON f.id = b.fonte_id
        WHERE r.status = 'PUBLICADA' AND f.oficial
        ORDER BY f.codigo, b.uf, b.competencia DESC, r.numero DESC`,
    ),
    ex.consulta<{ n: number }>(`SELECT count(*)::int AS n FROM base_revisao WHERE status = 'PUBLICADA'`),
    importa
      ? ex.consulta<BasePendente>(
        `SELECT f.codigo AS fonte, b.uf, to_char(b.competencia, 'MM/YYYY') AS competencia
           FROM base_revisao r JOIN base_mensal b ON b.id = r.base_id JOIN fonte f ON f.id = b.fonte_id
          WHERE r.status IN ('EM_IMPORTACAO', 'VALIDADA') ORDER BY b.competencia DESC, f.codigo`,
      )
      : Promise.resolve([]),
    verOrc ? idsComAcesso(ex, "orcamento", u) : Promise.resolve(new Set<string>()),
    verMed ? idsComAcesso(ex, "contrato", u) : Promise.resolve(new Set<string>()),
  ]);

  // null = vê todos (administrador); conjunto vazio = nenhum
  const filtro = (s: Set<string> | null) => (s === null ? null : [...s]);
  const [orcamentos, medicoes] = await Promise.all([
    verOrc
      ? ex.consulta<{ revisaoId: string; titulo: string; codigo: string | null; obra: string; numero: number; fechado: boolean; atualizadoEm: string }>(
        `SELECT u.id AS "revisaoId", oc.titulo, oc.codigo, o.nome AS obra, u.numero, u.status = 'FECHADA' AS fechado, u.atualizado_em AS "atualizadoEm"
           FROM orcamento oc JOIN obra o ON o.id = oc.obra_id
           JOIN LATERAL (SELECT * FROM orcamento_revisao r WHERE r.orcamento_id = oc.id ORDER BY r.numero DESC LIMIT 1) u ON true
          WHERE o.organizacao_id = $3 AND ($1::uuid[] IS NULL OR oc.id = ANY($1::uuid[]))
          ORDER BY u.atualizado_em DESC LIMIT $2`,
        [filtro(orcIds), LIMITE_RECENTES, u.organizacaoId],
      )
      : Promise.resolve([]),
    verMed
      ? ex.consulta<{ id: string; contratoId: string; numero: number; contrato: string; obra: string; atualizadoEm: string }>(
        `SELECT m.id, m.contrato_id AS "contratoId", m.numero, c.numero AS contrato, o.nome AS obra, m.atualizado_em AS "atualizadoEm"
           FROM medicao m JOIN contrato c ON c.id = m.contrato_id JOIN obra o ON o.id = c.obra_id
          WHERE o.organizacao_id = $3 AND m.situacao = 'EM_ELABORACAO' AND ($1::uuid[] IS NULL OR c.id = ANY($1::uuid[]))
          ORDER BY m.atualizado_em DESC LIMIT $2`,
        [filtro(ctrIds), LIMITE_RECENTES, u.organizacaoId],
      )
      : Promise.resolve([]),
  ]);

  const recentes: TrabalhoRecente[] = [
    ...orcamentos.map((x): TrabalhoRecente => ({
      tipo: "ORCAMENTO", titulo: `${x.codigo ? `${x.codigo} — ` : ""}${x.titulo}`, subtitulo: `${x.obra} · revisão ${x.numero}`,
      situacao: x.fechado ? "FECHADO" : "EM_ELABORACAO", href: `/orcamentos/revisao/${x.revisaoId}`, atualizadoEm: new Date(x.atualizadoEm).toISOString(),
    })),
    ...medicoes.map((x): TrabalhoRecente => ({
      tipo: "MEDICAO", titulo: `Medição nº ${x.numero}`, subtitulo: `Contrato ${x.contrato} · ${x.obra}`,
      situacao: "ABERTA", href: `/contratos/${x.contratoId}/medicoes/${x.id}`, atualizadoEm: new Date(x.atualizadoEm).toISOString(),
    })),
  ].sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm)).slice(0, LIMITE_RECENTES);

  return { indicadores: ind, recentes, vigentes, basesPublicadas: pub.n, pendentes };
}

const FUSO = "America/Sao_Paulo";
const dia = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: FUSO }); // AAAA-MM-DD

/** "hoje", "ontem" ou a data (DD/MM/AAAA), no fuso de Brasília. */
export function quandoAtualizado(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const hoje = dia(agora);
  const ontem = dia(new Date(agora.getTime() - 86_400_000));
  const k = dia(d);
  if (k === hoje) return `hoje, ${d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" })}`;
  if (k === ontem) return "ontem";
  return d.toLocaleDateString("pt-BR", { timeZone: FUSO });
}

/** "Segunda-feira, 7 de dezembro de 2026" (fuso de Brasília). */
export function dataPorExtenso(agora = new Date()): string {
  const t = agora.toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
