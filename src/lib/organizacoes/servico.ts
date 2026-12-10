/**
 * Organizações (multiorganização). Consulta e edição do nome e do CNPJ pelo
 * administrador geral. Os espaços individuais (usuários cadastrados sem
 * CNPJ) não aparecem aqui: são contados à parte e não têm CNPJ.
 * Ver docs/PLANEJAMENTO_MAPA.md, seção 3.
 */
import type { Executor } from "../banco/executor";
import { comandoAuditoria } from "../auditoria";
import { formatarCnpj, normalizarCnpj } from "../empresas/servico";

export class ErroOrganizacao extends Error {}

export interface MembroOrganizacao {
  usuarioId: string;
  nome: string;
  email: string;
  gestor: boolean;
  ativo: boolean;
}

export interface Organizacao {
  id: string;
  nome: string;
  /** Somente dígitos; null enquanto não informado. */
  cnpj: string | null;
  ativa: boolean;
  obras: number;
  empresas: number;
  membros: MembroOrganizacao[];
}

export async function listarOrganizacoes(ex: Executor): Promise<Organizacao[]> {
  const orgs = await ex.consulta<Omit<Organizacao, "membros">>(
    `SELECT o.id, o.nome, o.cnpj, o.ativa,
            (SELECT count(*)::int FROM obra b WHERE b.organizacao_id = o.id) AS obras,
            (SELECT count(*)::int FROM empresa e WHERE e.organizacao_id = o.id) AS empresas
       FROM organizacao o WHERE o.tipo = 'ORGANIZACAO' ORDER BY lower(o.nome)`,
  );
  const membros = await ex.consulta<MembroOrganizacao & { organizacaoId: string }>(
    `SELECT m.organizacao_id AS "organizacaoId", u.id AS "usuarioId", u.nome, u.email, m.gestor, u.ativo
       FROM organizacao_membro m JOIN usuario u ON u.id = m.usuario_id
      ORDER BY m.gestor DESC, lower(u.nome)`,
  );
  return orgs.map((o) => ({
    ...o,
    membros: membros.filter((m) => m.organizacaoId === o.id)
      .map((m) => ({ usuarioId: m.usuarioId, nome: m.nome, email: m.email, gestor: m.gestor, ativo: m.ativo })),
  }));
}

export async function contarEspacosIndividuais(ex: Executor): Promise<number> {
  const [r] = await ex.consulta<{ n: number }>(`SELECT count(*)::int AS n FROM organizacao WHERE tipo = 'INDIVIDUAL'`);
  return r.n;
}

/** Altera nome e CNPJ (CNPJ vazio = não informado). Auditado. */
export async function atualizarOrganizacao(
  ex: Executor, id: string, d: { nome: string; cnpj: string }, autorId: string,
): Promise<void> {
  const nome = d.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 2) throw new ErroOrganizacao("Informe o nome da organização.");
  if (nome.length > 160) throw new ErroOrganizacao("O nome pode ter no máximo 160 caracteres.");
  let cnpj: string | null = null;
  if (d.cnpj.trim()) {
    cnpj = normalizarCnpj(d.cnpj);
    if (!cnpj) throw new ErroOrganizacao("CNPJ inválido. Confira os 14 dígitos.");
  }
  const [antes] = await ex.consulta<{ nome: string; cnpj: string | null }>(`SELECT nome, cnpj FROM organizacao WHERE id = $1 AND tipo = 'ORGANIZACAO'`, [id]);
  if (!antes) throw new ErroOrganizacao("Organização não encontrada.");
  if (cnpj) {
    const [outra] = await ex.consulta<{ nome: string }>(`SELECT nome FROM organizacao WHERE cnpj = $1 AND id <> $2`, [cnpj, id]);
    if (outra) throw new ErroOrganizacao(`O CNPJ ${formatarCnpj(cnpj)} já pertence à organização “${outra.nome}”.`);
  }
  if (antes.nome === nome && antes.cnpj === cnpj) return;
  await ex.transacao([
    { sql: `UPDATE organizacao SET nome = $2, cnpj = $3, atualizado_em = now() WHERE id = $1`, params: [id, nome, cnpj] },
    comandoAuditoria({ usuarioId: autorId, acao: "ORGANIZACAO_ALTERADA", entidade: "organizacao", entidadeId: id, antes, depois: { nome, cnpj } }),
  ]);
}
