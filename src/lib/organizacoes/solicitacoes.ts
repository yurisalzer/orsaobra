/**
 * Cadastro com CNPJ (multiorganização — etapa 3). Ver
 * docs/PLANEJAMENTO_MAPA.md, seções 1.3 e 3.
 *
 * No autocadastro, o CNPJ (opcional) decide o destino do usuário:
 *  - CNPJ de organização existente → pedido de ACESSO, aprovado pelo gestor
 *    dela (ou pelo administrador geral);
 *  - CNPJ novo → pedido de organização NOVA; a organização só passa a existir
 *    quando o administrador libera o usuário, que vira o primeiro gestor;
 *  - sem CNPJ → usuário individual: ao ser liberado, ganha um espaço só dele
 *    (organização do tipo INDIVIDUAL), sem acesso a obras de organizações.
 */
import type { Comando, Executor } from "../banco/executor";
import { comandoAuditoria } from "../auditoria";
import { formatarCpf } from "../auth/cadastro";
import { enviarEmail } from "../email/enviar";
import { formatarCnpj, normalizarCnpj } from "../empresas/servico";
import { completarPermissoesOrganizacao, type Permissao } from "../auth/permissoes";

export class ErroSolicitacao extends Error {}

export type TipoSolicitacao = "NOVA" | "ACESSO";

export interface PedidoOrganizacao {
  /** CNPJ só com dígitos. */
  cnpj: string;
  /** Nome da organização informado no cadastro. */
  nome: string;
}

/**
 * Valida o CNPJ e o nome da organização informados no cadastro. Os dois em
 * branco = usuário individual (null). O nome é sempre pedido junto com o
 * CNPJ, para a resposta não revelar se a organização já usa o sistema.
 */
export function validarPedidoOrganizacao(cnpjInformado: string, nomeInformado: string): PedidoOrganizacao | null {
  const nome = nomeInformado.trim().replace(/\s+/g, " ");
  if (!cnpjInformado.trim()) {
    if (nome) throw new ErroSolicitacao("Informe o CNPJ da organização, ou deixe o nome em branco para usar o sistema como usuário individual.");
    return null;
  }
  const cnpj = normalizarCnpj(cnpjInformado);
  if (!cnpj) throw new ErroSolicitacao("CNPJ da organização inválido. Confira os 14 dígitos.");
  if (nome.length < 2) throw new ErroSolicitacao("Informe o nome da organização.");
  if (nome.length > 160) throw new ErroSolicitacao("O nome da organização pode ter no máximo 160 caracteres.");
  return { cnpj, nome };
}

/** Comando que registra o pedido do cadastro (acesso, se o CNPJ já tem organização; senão, organização nova). */
export async function comandoSolicitacao(ex: Executor, usuarioId: string, p: PedidoOrganizacao): Promise<Comando> {
  const [org] = await ex.consulta<{ id: string }>(`SELECT id FROM organizacao WHERE cnpj = $1 AND tipo = 'ORGANIZACAO'`, [p.cnpj]);
  return {
    sql: `INSERT INTO solicitacao_organizacao (usuario_id, tipo, cnpj, nome, organizacao_id) VALUES ($1, $2, $3, $4, $5)`,
    params: [usuarioId, org ? "ACESSO" : "NOVA", p.cnpj, p.nome, org?.id ?? null],
  };
}

export interface SolicitacaoPendente {
  id: string;
  tipo: TipoSolicitacao;
  cnpj: string;
  /** Nome informado no cadastro. */
  nome: string;
  organizacaoId: string | null;
  /** Nome atual da organização (pedido de acesso). */
  organizacaoNome: string | null;
}

export async function solicitacaoPendente(ex: Executor, usuarioId: string): Promise<SolicitacaoPendente | null> {
  const [s] = await ex.consulta<SolicitacaoPendente>(
    `SELECT s.id, s.tipo, s.cnpj, s.nome, s.organizacao_id AS "organizacaoId", o.nome AS "organizacaoNome"
       FROM solicitacao_organizacao s LEFT JOIN organizacao o ON o.id = s.organizacao_id
      WHERE s.usuario_id = $1 AND s.situacao = 'PENDENTE'`, [usuarioId],
  );
  return s ?? null;
}

/** Última decisão sobre o pedido do usuário (para a mensagem do login). */
export async function ultimaSolicitacao(ex: Executor, usuarioId: string) {
  const [s] = await ex.consulta<{ tipo: TipoSolicitacao; situacao: "PENDENTE" | "APROVADA" | "RECUSADA" }>(
    `SELECT tipo, situacao FROM solicitacao_organizacao WHERE usuario_id = $1 ORDER BY criado_em DESC LIMIT 1`, [usuarioId],
  );
  return s ?? null;
}

const membro = (organizacaoId: string, usuarioId: string, gestor: boolean): Comando => ({
  sql: `INSERT INTO organizacao_membro (organizacao_id, usuario_id, gestor) VALUES ($1, $2, $3)
        ON CONFLICT (organizacao_id, usuario_id) DO UPDATE SET gestor = organizacao_membro.gestor OR EXCLUDED.gestor`,
  params: [organizacaoId, usuarioId, gestor],
});

const decidir = (id: string, situacao: "APROVADA" | "RECUSADA", autorId: string, organizacaoId?: string): Comando => ({
  sql: `UPDATE solicitacao_organizacao SET situacao = $2, decidido_em = now(), decidido_por = $3, organizacao_id = coalesce($4, organizacao_id)
         WHERE id = $1 AND situacao = 'PENDENTE'`,
  params: [id, situacao, autorId, organizacaoId ?? null],
});

/**
 * Liberação de um autocadastro pelo administrador geral: os comandos que dão
 * ao usuário a sua organização, conforme o pedido feito no cadastro, e a frase
 * que descreve o resultado (para o e-mail de aviso).
 */
export async function comandosLiberacao(
  ex: Executor, usuario: { id: string; nome: string }, autorId: string,
): Promise<{ comandos: Comando[]; descricao: string; organizacaoId: string }> {
  const s = await solicitacaoPendente(ex, usuario.id);
  if (!s) {
    const id = crypto.randomUUID();
    return {
      comandos: [
        { sql: `INSERT INTO organizacao (id, nome, tipo) VALUES ($1, $2, 'INDIVIDUAL')`, params: [id, `Espaço individual — ${usuario.nome}`.slice(0, 160)] },
        membro(id, usuario.id, true),
        comandoAuditoria({ usuarioId: autorId, acao: "ESPACO_INDIVIDUAL_CRIADO", entidade: "organizacao", entidadeId: id, depois: { usuarioId: usuario.id } }),
      ],
      descricao: "Você usará o sistema como usuário individual, num espaço só seu.",
      organizacaoId: id,
    };
  }
  // organização que já existe: a do pedido de acesso, ou uma que passou a usar o CNPJ depois do pedido
  const existente = s.tipo === "ACESSO"
    ? { id: s.organizacaoId!, nome: s.organizacaoNome! }
    : (await ex.consulta<{ id: string; nome: string }>(`SELECT id, nome FROM organizacao WHERE cnpj = $1 AND tipo = 'ORGANIZACAO'`, [s.cnpj]))[0];
  if (existente) {
    return {
      comandos: [
        membro(existente.id, usuario.id, false),
        decidir(s.id, "APROVADA", autorId, existente.id),
        comandoAuditoria({ usuarioId: autorId, acao: "ACESSO_ORGANIZACAO_APROVADO", entidade: "organizacao", entidadeId: existente.id, depois: { usuarioId: usuario.id, solicitacaoId: s.id } }),
      ],
      descricao: `Você foi incluído(a) na organização “${existente.nome}”.`,
      organizacaoId: existente.id,
    };
  }
  const id = crypto.randomUUID();
  return {
    comandos: [
      { sql: `INSERT INTO organizacao (id, nome, cnpj, tipo) VALUES ($1, $2, $3, 'ORGANIZACAO')`, params: [id, s.nome, s.cnpj] },
      membro(id, usuario.id, true),
      decidir(s.id, "APROVADA", autorId, id),
      // outros pedidos de organização nova com o mesmo CNPJ viram pedidos de acesso a ela
      {
        sql: `UPDATE solicitacao_organizacao SET tipo = 'ACESSO', organizacao_id = $2 WHERE cnpj = $1 AND tipo = 'NOVA' AND situacao = 'PENDENTE'`,
        params: [s.cnpj, id],
      },
      comandoAuditoria({ usuarioId: autorId, acao: "ORGANIZACAO_CRIADA", entidade: "organizacao", entidadeId: id, depois: { nome: s.nome, cnpj: s.cnpj, gestor: usuario.id, solicitacaoId: s.id } }),
    ],
    descricao: `A organização “${s.nome}” (CNPJ ${formatarCnpj(s.cnpj)}) foi criada, e você é o(a) gestor(a) dela.`,
    organizacaoId: id,
  };
}

/** Quem é avisado de um cadastro confirmado: os gestores ativos (pedido de acesso) ou os administradores. */
export async function destinatariosDoPedido(ex: Executor, usuarioId: string) {
  const s = await solicitacaoPendente(ex, usuarioId);
  const admins = () => ex.consulta<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM usuario u JOIN usuario_permissao p ON p.usuario_id = u.id AND p.permissao = 'USUARIOS' WHERE u.ativo`,
  );
  if (s?.tipo === "ACESSO") {
    const gestores = await ex.consulta<{ id: string; email: string }>(
      `SELECT u.id, u.email FROM organizacao_membro m JOIN usuario u ON u.id = m.usuario_id
        WHERE m.organizacao_id = $1 AND m.gestor AND u.ativo AND u.email_confirmado_em IS NOT NULL`, [s.organizacaoId],
    );
    // organização sem gestor ativo: o administrador geral decide
    return { solicitacao: s, paraGestores: gestores.length > 0, destinatarios: gestores.length ? gestores : await admins() };
  }
  return { solicitacao: s, paraGestores: false, destinatarios: await admins() };
}

// ---------------------------------------------------------------------------
// Pedidos de acesso: decididos pelo gestor da organização (ou pelo administrador geral)

export interface PedidoAcesso {
  id: string;
  organizacaoId: string;
  organizacao: string;
  usuarioId: string;
  nome: string;
  email: string;
  cpf: string | null;
  telefone: string | null;
  criadoEm: string;
}

/** Pedidos de acesso pendentes (e-mail já confirmado) das organizações de que o usuário é gestor; o administrador geral vê todos. */
export async function listarPedidosAcesso(ex: Executor, usuarioId: string, administrador: boolean): Promise<PedidoAcesso[]> {
  const l = await ex.consulta<PedidoAcesso>(
    `SELECT s.id, s.organizacao_id AS "organizacaoId", o.nome AS organizacao, u.id AS "usuarioId", u.nome, u.email, u.cpf, u.telefone,
            to_char(s.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS "criadoEm"
       FROM solicitacao_organizacao s
       JOIN organizacao o ON o.id = s.organizacao_id
       JOIN usuario u ON u.id = s.usuario_id
      WHERE s.situacao = 'PENDENTE' AND s.tipo = 'ACESSO' AND u.email_confirmado_em IS NOT NULL
        AND ($2 OR EXISTS (SELECT 1 FROM organizacao_membro m WHERE m.organizacao_id = s.organizacao_id AND m.usuario_id = $1 AND m.gestor))
      ORDER BY lower(o.nome), s.criado_em`, [usuarioId, administrador],
  );
  return l.map((p) => ({ ...p, cpf: p.cpf ? formatarCpf(p.cpf) : null }));
}

/** O usuário é gestor de alguma organização (não individual)? Decide se vê "Pedidos de acesso". */
export async function ehGestor(ex: Executor, usuarioId: string): Promise<boolean> {
  const [r] = await ex.consulta<{ g: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM organizacao_membro m JOIN organizacao o ON o.id = m.organizacao_id
                     WHERE m.usuario_id = $1 AND m.gestor AND o.tipo = 'ORGANIZACAO' AND o.ativa) AS g`, [usuarioId],
  );
  return r.g;
}

/**
 * Aprova ou recusa um pedido de acesso. Só o gestor da organização do pedido
 * ou o administrador geral decide. Aprovar libera o usuário (ativo) e o inclui
 * na organização com as permissões iniciais escolhidas (que o gestor pode
 * ajustar depois em "Usuários e permissões").
 */
export async function decidirPedidoAcesso(
  ex: Executor, pedidoId: string, aprovar: boolean, autor: { id: string; administrador: boolean }, urlBase?: string,
  permissoesIniciais: Permissao[] = [],
): Promise<void> {
  const [p] = await ex.consulta<{ usuario_id: string; organizacao_id: string; organizacao: string; nome: string; email: string; email_confirmado: boolean; gestor: boolean }>(
    `SELECT s.usuario_id, s.organizacao_id, o.nome AS organizacao, u.nome, u.email, u.email_confirmado_em IS NOT NULL AS email_confirmado,
            EXISTS (SELECT 1 FROM organizacao_membro m JOIN usuario g ON g.id = m.usuario_id
                     WHERE m.organizacao_id = s.organizacao_id AND m.usuario_id = $2 AND m.gestor AND g.ativo) AS gestor
       FROM solicitacao_organizacao s JOIN organizacao o ON o.id = s.organizacao_id JOIN usuario u ON u.id = s.usuario_id
      WHERE s.id = $1 AND s.tipo = 'ACESSO' AND s.situacao = 'PENDENTE'`, [pedidoId, autor.id],
  );
  // pedido de outra organização: tratado como inexistente
  if (!p || !(p.gestor || autor.administrador)) throw new ErroSolicitacao("Pedido de acesso não encontrado ou já decidido.");
  if (!p.email_confirmado) throw new ErroSolicitacao("O usuário ainda não confirmou o e-mail.");
  const auditoria = comandoAuditoria({
    usuarioId: autor.id, acao: aprovar ? "ACESSO_ORGANIZACAO_APROVADO" : "ACESSO_ORGANIZACAO_RECUSADO",
    entidade: "organizacao", entidadeId: p.organizacao_id, depois: { usuarioId: p.usuario_id, solicitacaoId: pedidoId },
  });
  if (!aprovar) {
    await ex.transacao([decidir(pedidoId, "RECUSADA", autor.id), auditoria]);
    await enviarEmail(ex, {
      para: p.email, motivo: "ACESSO_RECUSADO", usuarioId: p.usuario_id,
      assunto: "Pedido de acesso não aprovado — Orçamento de Obras",
      texto: `Olá, ${p.nome}.\n\nO seu pedido de acesso à organização “${p.organizacao}” no sistema Orçamento de Obras não foi aprovado.\n\n` +
        `Se acredita que isso é um engano, procure o gestor da organização ou o administrador do sistema.`,
    });
    return;
  }
  const iniciais = completarPermissoesOrganizacao(permissoesIniciais);
  await ex.transacao([
    { sql: `UPDATE usuario SET ativo = true, aprovado_em = coalesce(aprovado_em, now()), atualizado_em = now() WHERE id = $1`, params: [p.usuario_id] },
    membro(p.organizacao_id, p.usuario_id, false),
    { sql: `INSERT INTO organizacao_permissao (organizacao_id, usuario_id, permissao) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING`, params: [p.organizacao_id, p.usuario_id, iniciais] },
    decidir(pedidoId, "APROVADA", autor.id),
    auditoria,
    comandoAuditoria({ usuarioId: autor.id, acao: "PERMISSOES_ALTERADAS", entidade: "usuario", entidadeId: p.usuario_id, depois: { organizacaoId: p.organizacao_id, permissoes: iniciais } }),
  ]);
  await enviarEmail(ex, {
    para: p.email, motivo: "ACESSO_LIBERADO", usuarioId: p.usuario_id,
    assunto: "Acesso liberado — Orçamento de Obras",
    texto: `Olá, ${p.nome}.\n\nO seu acesso à organização “${p.organizacao}” no sistema Orçamento de Obras foi aprovado.` +
      (urlBase ? ` Entre com o seu e-mail e a senha cadastrada: ${urlBase}/login` : " Entre com o seu e-mail e a senha cadastrada.") +
      (iniciais.length ? "" : `\n\nAs funcionalidades que você poderá usar serão definidas pelo gestor da organização.`),
  });
}

/** Pedidos de organização nova ainda pendentes (para a tela "Organizações"). */
export async function listarPedidosOrganizacaoNova(ex: Executor) {
  const l = await ex.consulta<{ id: string; nome: string; cnpj: string; usuario: string; email: string; emailConfirmado: boolean; criadoEm: string }>(
    `SELECT s.id, s.nome, s.cnpj, u.nome AS usuario, u.email, u.email_confirmado_em IS NOT NULL AS "emailConfirmado",
            to_char(s.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS "criadoEm"
       FROM solicitacao_organizacao s JOIN usuario u ON u.id = s.usuario_id
      WHERE s.situacao = 'PENDENTE' AND s.tipo = 'NOVA' ORDER BY s.criado_em`,
  );
  return l.map((p) => ({ ...p, cnpj: formatarCnpj(p.cnpj) }));
}
