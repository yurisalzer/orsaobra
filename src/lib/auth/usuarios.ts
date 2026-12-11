/**
 * Gestão de usuários e permissões (multiorganização — etapa 4).
 *
 * Quem administra:
 *  - o ADMINISTRADOR GERAL (permissão global "Usuários e permissões"): cria e
 *    libera usuários, ativa/desativa contas, gera senha provisória, marca
 *    outros administradores gerais e administra os membros de qualquer
 *    organização;
 *  - o GESTOR de uma organização: administra os membros dela — permissões na
 *    organização, papel de gestor e remoção da organização.
 *
 * Regras de segurança:
 *  - sempre resta ao menos um administrador geral ativo, e ninguém retira essa
 *    função de si mesmo nem desativa a si mesmo;
 *  - o gestor não retira o último gestor ativo da organização (nem a si
 *    mesmo, se for o último); só o administrador geral pode;
 *  - membro de outra organização é tratado como "não encontrado";
 *  - toda alteração é auditada (antes/depois).
 */
import { comandosLiberacao } from "@/lib/organizacoes/solicitacoes";
import { formatarCnpj } from "@/lib/empresas/servico";
import { randomBytes } from "node:crypto";
import type { Comando, Executor } from "../banco/executor";
import { comandoAuditoria } from "../auditoria";
import { CODIGOS_ORGANIZACAO, completarPermissoesOrganizacao, DEPENDE_DE, type Permissao } from "./permissoes";
import { enviarEmail } from "../email/enviar";
import { formatarCpf } from "./cadastro";
import { gerarHashSenha, validarForcaSenha } from "./senha";

export class ErroUsuarios extends Error {}

/** Quem faz a alteração. */
export interface Autor {
  id: string;
  /** Administrador geral ("Usuários e permissões"). */
  administrador: boolean;
}

export interface MembroLista {
  id: string;
  nome: string;
  email: string;
  ativo: boolean;
  gestor: boolean;
  /** Administrador geral do sistema. */
  administrador: boolean;
  /** Permissões nesta organização. */
  permissoes: Permissao[];
  ultimoAcesso: string | null;
  criadoEm: string;
  cpf: string | null;
  telefone: string | null;
  origem: "ADMINISTRADOR" | "AUTOCADASTRO";
  emailConfirmado: boolean;
}

/** Membros de uma organização, com as permissões nela. */
export async function listarMembros(ex: Executor, organizacaoId: string): Promise<MembroLista[]> {
  const l = await ex.consulta<MembroLista>(
    `SELECT u.id, u.nome, u.email, u.ativo, m.gestor, u.cpf, u.telefone, u.origem,
            u.email_confirmado_em IS NOT NULL AS "emailConfirmado",
            EXISTS (SELECT 1 FROM usuario_permissao p WHERE p.usuario_id = u.id AND p.permissao = 'USUARIOS') AS administrador,
            ARRAY(SELECT p.permissao FROM organizacao_permissao p WHERE p.usuario_id = u.id AND p.organizacao_id = m.organizacao_id ORDER BY p.permissao) AS permissoes,
            (SELECT to_char(max(a.criado_em) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') FROM auditoria a WHERE a.usuario_id = u.id AND a.acao = 'LOGIN') AS "ultimoAcesso",
            to_char(u.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS "criadoEm"
       FROM organizacao_membro m JOIN usuario u ON u.id = m.usuario_id
      WHERE m.organizacao_id = $1
      ORDER BY u.ativo DESC, m.gestor DESC, lower(u.nome)`, [organizacaoId],
  );
  return l.map((u) => ({ ...u, cpf: u.cpf ? formatarCpf(u.cpf) : null }));
}

export interface CadastroAguardando {
  id: string;
  nome: string;
  email: string;
  cpf: string | null;
  telefone: string | null;
  criadoEm: string;
  emailConfirmado: boolean;
  /** Pedido feito no cadastro (null = usuário individual). */
  solicitacao: { tipo: "NOVA" | "ACESSO"; nome: string; cnpj: string } | null;
}

/** Autocadastros que ainda não foram liberados (para o administrador geral). */
export async function listarAguardando(ex: Executor): Promise<CadastroAguardando[]> {
  const l = await ex.consulta<CadastroAguardando>(
    `SELECT u.id, u.nome, u.email, u.cpf, u.telefone, u.email_confirmado_em IS NOT NULL AS "emailConfirmado",
            to_char(u.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS "criadoEm",
            (SELECT json_build_object('tipo', s.tipo, 'nome', coalesce(o.nome, s.nome), 'cnpj', s.cnpj)
               FROM solicitacao_organizacao s LEFT JOIN organizacao o ON o.id = s.organizacao_id
              WHERE s.usuario_id = u.id AND s.situacao = 'PENDENTE') AS solicitacao
       FROM usuario u
      WHERE u.aprovado_em IS NULL AND NOT u.ativo
        -- pedido recusado pelo gestor: sai da fila
        AND NOT EXISTS (SELECT 1 FROM solicitacao_organizacao s WHERE s.usuario_id = u.id AND s.situacao = 'RECUSADA'
                         AND NOT EXISTS (SELECT 1 FROM solicitacao_organizacao p WHERE p.usuario_id = u.id AND p.situacao = 'PENDENTE'))
      ORDER BY u.criado_em`,
  );
  return l.map((u) => {
    const sol = typeof u.solicitacao === "string" ? JSON.parse(u.solicitacao) as CadastroAguardando["solicitacao"] : u.solicitacao;
    return { ...u, cpf: u.cpf ? formatarCpf(u.cpf) : null, solicitacao: sol ? { ...sol, cnpj: formatarCnpj(sol.cnpj) } : null };
  });
}

/** Exige que o autor administre a organização (administrador geral ou gestor ativo dela, fora de espaço individual). */
async function exigirGestao(ex: Executor, organizacaoId: string, autor: Autor) {
  const [o] = await ex.consulta<{ individual: boolean; gestor: boolean }>(
    `SELECT o.tipo = 'INDIVIDUAL' AS individual,
            EXISTS (SELECT 1 FROM organizacao_membro m JOIN usuario u ON u.id = m.usuario_id
                     WHERE m.organizacao_id = o.id AND m.usuario_id = $2 AND m.gestor AND u.ativo) AS gestor
       FROM organizacao o WHERE o.id = $1`, [organizacaoId, autor.id],
  );
  if (!o) throw new ErroUsuarios("Organização não encontrada.");
  if (!autor.administrador && (!o.gestor || o.individual)) throw new ErroUsuarios("Só o gestor da organização ou o administrador do sistema pode fazer isso.");
}

/** Dados do membro na organização (não membro = não encontrado). */
async function membro(ex: Executor, organizacaoId: string, usuarioId: string) {
  const [m] = await ex.consulta<{ gestor: boolean; nome: string; permissoes: Permissao[] }>(
    `SELECT m.gestor, u.nome,
            ARRAY(SELECT p.permissao FROM organizacao_permissao p WHERE p.organizacao_id = m.organizacao_id AND p.usuario_id = m.usuario_id ORDER BY p.permissao) AS permissoes
       FROM organizacao_membro m JOIN usuario u ON u.id = m.usuario_id WHERE m.organizacao_id = $1 AND m.usuario_id = $2`, [organizacaoId, usuarioId],
  );
  if (!m) throw new ErroUsuarios("Usuário não encontrado nesta organização.");
  return m;
}

/** Comando que garante, na mesma transação, que resta um administrador geral ativo. */
const garantirAdministrador: Comando = {
  sql: `SELECT imp_exigir(EXISTS (SELECT 1 FROM usuario u JOIN usuario_permissao p ON p.usuario_id = u.id AND p.permissao = 'USUARIOS' WHERE u.ativo),
                          'É preciso manter ao menos um usuário ativo com a permissão "Usuários e permissões".')`,
  params: [],
};

/** Comando que garante que a organização continua com um gestor ativo (não se aplica ao administrador geral). */
const garantirGestor = (organizacaoId: string, autor: Autor): Comando[] => autor.administrador ? [] : [{
  sql: `SELECT imp_exigir(EXISTS (SELECT 1 FROM organizacao_membro m JOIN usuario u ON u.id = m.usuario_id WHERE m.organizacao_id = $1 AND m.gestor AND u.ativo),
                          'A organização precisa ter ao menos um gestor. Passe a função a outro membro antes de deixá-la; só o administrador do sistema pode retirar o último gestor.')`,
  params: [organizacaoId],
}];

/** Comandos que gravam o conjunto de permissões do membro na organização. */
const gravarPermissoes = (organizacaoId: string, usuarioId: string, permissoes: Permissao[]): Comando[] => [
  { sql: `DELETE FROM organizacao_permissao WHERE organizacao_id = $1 AND usuario_id = $2 AND NOT (permissao = ANY($3::text[]))`, params: [organizacaoId, usuarioId, permissoes] },
  { sql: `INSERT INTO organizacao_permissao (organizacao_id, usuario_id, permissao) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING`, params: [organizacaoId, usuarioId, permissoes] },
];

function exigirPermissaoDeOrganizacao(p: string) {
  if (!CODIGOS_ORGANIZACAO.includes(p as Permissao)) throw new ErroUsuarios("Esta permissão não é marcada por organização.");
}

/**
 * Marca ou desmarca uma permissão de um membro na organização. Dependências
 * são mantidas: marcar "Editar orçamentos" marca "Ver orçamentos"; desmarcar
 * "Ver orçamentos" desmarca o que depende dela. Retorna as permissões finais.
 */
export async function definirPermissao(
  ex: Executor, organizacaoId: string, alvoId: string, permissao: Permissao, conceder: boolean, autor: Autor,
): Promise<Permissao[]> {
  exigirPermissaoDeOrganizacao(permissao);
  await exigirGestao(ex, organizacaoId, autor);
  const atual = await membro(ex, organizacaoId, alvoId);
  const nova = new Set<string>(atual.permissoes);
  if (conceder) nova.add(permissao);
  else {
    nova.delete(permissao);
    // o que depende da permissão retirada também sai
    for (const [p, d] of Object.entries(DEPENDE_DE)) if (d === permissao) nova.delete(p);
  }
  const final = completarPermissoesOrganizacao(nova);
  await ex.transacao([
    ...gravarPermissoes(organizacaoId, alvoId, final),
    comandoAuditoria({ usuarioId: autor.id, acao: "PERMISSOES_ALTERADAS", entidade: "usuario", entidadeId: alvoId, antes: { organizacaoId, permissoes: atual.permissoes }, depois: { organizacaoId, permissoes: final } }),
  ]);
  return final;
}

/** Substitui todas as permissões do membro na organização (ex.: aplicar um modelo). */
export async function substituirPermissoes(ex: Executor, organizacaoId: string, alvoId: string, permissoes: Permissao[], autor: Autor): Promise<Permissao[]> {
  await exigirGestao(ex, organizacaoId, autor);
  const atual = await membro(ex, organizacaoId, alvoId);
  const final = completarPermissoesOrganizacao(permissoes);
  await ex.transacao([
    ...gravarPermissoes(organizacaoId, alvoId, final),
    comandoAuditoria({ usuarioId: autor.id, acao: "PERMISSOES_ALTERADAS", entidade: "usuario", entidadeId: alvoId, antes: { organizacaoId, permissoes: atual.permissoes }, depois: { organizacaoId, permissoes: final } }),
  ]);
  return final;
}

/**
 * Dá ou retira o papel de gestor. O gestor pode passar a função a outro
 * membro e depois retirá-la de si mesmo; não pode deixar a organização sem
 * gestor ativo. O administrador geral troca o gestor de qualquer organização.
 */
export async function definirGestor(ex: Executor, organizacaoId: string, alvoId: string, gestor: boolean, autor: Autor): Promise<void> {
  await exigirGestao(ex, organizacaoId, autor);
  const atual = await membro(ex, organizacaoId, alvoId);
  if (atual.gestor === gestor) return;
  await ex.transacao([
    { sql: `UPDATE organizacao_membro SET gestor = $3 WHERE organizacao_id = $1 AND usuario_id = $2`, params: [organizacaoId, alvoId, gestor] },
    ...garantirGestor(organizacaoId, autor),
    comandoAuditoria({ usuarioId: autor.id, acao: gestor ? "GESTOR_DEFINIDO" : "GESTOR_RETIRADO", entidade: "organizacao", entidadeId: organizacaoId, depois: { usuarioId: alvoId } }),
  ]);
}

/** Retira o membro da organização (com as permissões dele nela). A conta continua existindo. */
export async function removerMembro(ex: Executor, organizacaoId: string, alvoId: string, autor: Autor): Promise<void> {
  await exigirGestao(ex, organizacaoId, autor);
  const atual = await membro(ex, organizacaoId, alvoId);
  await ex.transacao([
    { sql: `DELETE FROM organizacao_membro WHERE organizacao_id = $1 AND usuario_id = $2`, params: [organizacaoId, alvoId] },
    ...garantirGestor(organizacaoId, autor),
    comandoAuditoria({ usuarioId: autor.id, acao: "MEMBRO_REMOVIDO", entidade: "organizacao", entidadeId: organizacaoId, antes: { usuarioId: alvoId, gestor: atual.gestor, permissoes: atual.permissoes } }),
  ]);
}

/** Marca ou retira o administrador geral (só o administrador geral; ninguém retira de si mesmo). */
export async function definirAdministrador(ex: Executor, alvoId: string, administrador: boolean, autor: Autor): Promise<void> {
  if (!autor.administrador) throw new ErroUsuarios("Só o administrador do sistema pode fazer isso.");
  if (alvoId === autor.id && !administrador) throw new ErroUsuarios("Você não pode retirar de si mesmo a permissão de gerenciar usuários.");
  const [u] = await ex.consulta<{ ok: number }>(`SELECT 1 AS ok FROM usuario WHERE id = $1`, [alvoId]);
  if (!u) throw new ErroUsuarios("Usuário não encontrado.");
  await ex.transacao([
    administrador
      ? { sql: `INSERT INTO usuario_permissao (usuario_id, permissao) VALUES ($1, 'USUARIOS') ON CONFLICT DO NOTHING`, params: [alvoId] }
      : { sql: `DELETE FROM usuario_permissao WHERE usuario_id = $1 AND permissao = 'USUARIOS'`, params: [alvoId] },
    garantirAdministrador,
    comandoAuditoria({ usuarioId: autor.id, acao: administrador ? "ADMINISTRADOR_DEFINIDO" : "ADMINISTRADOR_RETIRADO", entidade: "usuario", entidadeId: alvoId }),
  ]);
}

/**
 * Ativa ou desativa a conta (administrador geral). A primeira ativação de um
 * autocadastro é a liberação do acesso: registra aprovado_em, dá ao usuário a
 * organização do pedido feito no cadastro (acesso, organização nova ou espaço
 * individual) com as permissões iniciais escolhidas, e o avisa por e-mail.
 */
export async function definirAtivo(
  ex: Executor, alvoId: string, ativo: boolean, autorId: string, urlBase?: string, permissoesIniciais: Permissao[] = [],
) {
  if (alvoId === autorId && !ativo) throw new ErroUsuarios("Você não pode desativar o seu próprio usuário.");
  const [alvo] = await ex.consulta<{ nome: string; email: string; aprovado: boolean; email_confirmado: boolean }>(
    `SELECT nome, email, aprovado_em IS NOT NULL AS aprovado, email_confirmado_em IS NOT NULL AS email_confirmado FROM usuario WHERE id = $1`, [alvoId],
  );
  if (!alvo) throw new ErroUsuarios("Usuário não encontrado.");
  const liberacao = ativo && !alvo.aprovado;
  const destino = liberacao ? await comandosLiberacao(ex, { id: alvoId, nome: alvo.nome }, autorId) : null;
  const iniciais = completarPermissoesOrganizacao(permissoesIniciais);
  await ex.transacao([
    { sql: `UPDATE usuario SET ativo = $2, aprovado_em = CASE WHEN $2 THEN coalesce(aprovado_em, now()) ELSE aprovado_em END, atualizado_em = now() WHERE id = $1`, params: [alvoId, ativo] },
    // desativado: encerra as sessões abertas
    ...(ativo ? [] : [{ sql: `DELETE FROM sessao WHERE usuario_id = $1`, params: [alvoId] }]),
    ...(destino ? [...destino.comandos, ...gravarPermissoes(destino.organizacaoId, alvoId, iniciais)] : []),
    garantirAdministrador,
    comandoAuditoria({
      usuarioId: autorId, acao: liberacao ? "ACESSO_LIBERADO" : ativo ? "USUARIO_ATIVADO" : "USUARIO_DESATIVADO", entidade: "usuario", entidadeId: alvoId,
      ...(destino ? { depois: { organizacaoId: destino.organizacaoId, permissoes: iniciais } } : {}),
    }),
  ]);
  if (liberacao) {
    await enviarEmail(ex, {
      para: alvo.email, motivo: "ACESSO_LIBERADO", usuarioId: alvoId,
      assunto: "Acesso liberado — Orçamento de Obras",
      texto: `Olá, ${alvo.nome}.\n\nO administrador liberou o seu acesso ao sistema Orçamento de Obras. ${destino!.descricao}` +
        (urlBase ? ` Entre com o seu e-mail e a senha cadastrada: ${urlBase}/login` : " Entre com o seu e-mail e a senha cadastrada.") +
        (alvo.email_confirmado ? "" : "\n\nAntes, confirme o seu e-mail pelo link que enviamos no cadastro."),
    });
  }
}

/** Senha provisória legível (sem caracteres ambíguos), com letras e números. */
export function gerarSenhaProvisoria(): string {
  const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  const numeros = "23456789";
  const todos = letras + numeros;
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += (i === 3 ? numeros : i === 0 ? letras : todos)[b[i] % (i === 3 ? numeros.length : i === 0 ? letras.length : todos.length)];
  return s;
}

/**
 * Cria o usuário já liberado (administrador geral), como membro da
 * organização informada (a organização ativa de quem cria), com as
 * permissões dadas nela.
 */
export async function criarUsuario(
  ex: Executor, d: { nome: string; email: string; senha: string; permissoes: Permissao[] }, autorId: string, organizacaoId: string,
) {
  const nome = d.nome.trim();
  const email = d.email.trim().toLowerCase();
  if (nome.length < 2) throw new ErroUsuarios("Informe o nome.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroUsuarios("E-mail inválido.");
  const problema = validarForcaSenha(d.senha);
  if (problema) throw new ErroUsuarios(problema);
  const [existe] = await ex.consulta<{ id: string }>(`SELECT id FROM usuario WHERE email = $1`, [email]);
  if (existe) throw new ErroUsuarios("Já existe um usuário com esse e-mail.");
  const id = crypto.randomUUID();
  const permissoes = completarPermissoesOrganizacao(d.permissoes);
  await ex.transacao([
    { sql: `INSERT INTO usuario (id, email, nome, senha_hash, papel, email_confirmado_em, aprovado_em, atualizado_em) VALUES ($1, $2, $3, $4, 'LEITOR', now(), now(), now())`, params: [id, email, nome, await gerarHashSenha(d.senha)] },
    { sql: `INSERT INTO organizacao_membro (organizacao_id, usuario_id) VALUES ($1, $2)`, params: [organizacaoId, id] },
    ...gravarPermissoes(organizacaoId, id, permissoes),
    comandoAuditoria({ usuarioId: autorId, acao: "USUARIO_CRIADO", entidade: "usuario", entidadeId: id, depois: { nome, email, organizacaoId, permissoes } }),
  ]);
  return id;
}

/** Nova senha provisória (o usuário troca em "Minha conta"); encerra as sessões e desbloqueia. */
export async function redefinirSenha(ex: Executor, alvoId: string, autorId: string): Promise<string> {
  const [u] = await ex.consulta<{ ok: number }>(`SELECT 1 AS ok FROM usuario WHERE id = $1`, [alvoId]);
  if (!u) throw new ErroUsuarios("Usuário não encontrado.");
  const senha = gerarSenhaProvisoria();
  await ex.transacao([
    { sql: `UPDATE usuario SET senha_hash = $2, tentativas = 0, bloqueado_ate = NULL, atualizado_em = now() WHERE id = $1`, params: [alvoId, await gerarHashSenha(senha)] },
    { sql: `DELETE FROM sessao WHERE usuario_id = $1`, params: [alvoId] },
    comandoAuditoria({ usuarioId: autorId, acao: "SENHA_REDEFINIDA", entidade: "usuario", entidadeId: alvoId }),
  ]);
  return senha;
}
