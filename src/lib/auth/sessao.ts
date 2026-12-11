import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { comandoAuditoria } from "../auditoria";
import { executor } from "../banco/servidor";
import { CODIGOS_PERMISSAO, PERMISSOES, possuiPermissao, type Permissao } from "./permissoes";
import { ipAtual } from "./requisicao";
import { conferirSenha } from "./senha";
import { ultimaSolicitacao } from "../organizacoes/solicitacoes";

export type { Permissao } from "./permissoes";

export const COOKIE_SESSAO = "sessao";
const DURACAO_MS = 12 * 60 * 60 * 1000; // 12 horas
const MAX_TENTATIVAS = 5;
const BLOQUEIO_MS = 15 * 60 * 1000;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");


export type ResultadoLogin = { ok: true } | { ok: false; mensagem: string; reenviar?: boolean };

export async function entrar(email: string, senha: string): Promise<ResultadoLogin> {
  const ex = await executor();
  const ip = await ipAtual();
  const [usuario] = await ex.consulta<{
    id: string; senha_hash: string; ativo: boolean; tentativas: number; bloqueado: boolean; email_confirmado: boolean; aprovado: boolean;
  }>(
    `SELECT id, senha_hash, ativo, tentativas, (bloqueado_ate IS NOT NULL AND bloqueado_ate > now()) AS bloqueado,
            email_confirmado_em IS NOT NULL AS email_confirmado, aprovado_em IS NOT NULL AS aprovado
       FROM usuario WHERE email = $1`,
    [email.trim().toLowerCase()],
  );
  const falha: ResultadoLogin = { ok: false, mensagem: "E-mail ou senha inválidos." };

  if (usuario?.bloqueado) {
    await ex.transacao([comandoAuditoria({ usuarioId: usuario.id, acao: "LOGIN_BLOQUEADO", entidade: "usuario", entidadeId: usuario.id, ip })]);
    return { ok: false, mensagem: "Muitas tentativas. Tente novamente em alguns minutos." };
  }
  const senhaOk = await conferirSenha(senha, usuario?.senha_hash ?? null);
  // senha correta, mas a conta ainda não pode entrar: explica o motivo (não conta como tentativa)
  if (usuario && senhaOk && !(usuario.ativo && usuario.email_confirmado)) {
    await ex.transacao([comandoAuditoria({ usuarioId: usuario.id, acao: "LOGIN_NAO_LIBERADO", entidade: "usuario", entidadeId: usuario.id, ip })]);
    if (!usuario.email_confirmado) return { ok: false, mensagem: "Confirme o seu e-mail pelo link que enviamos antes de entrar.", reenviar: true };
    if (!usuario.aprovado) {
      const s = await ultimaSolicitacao(ex, usuario.id);
      if (s?.situacao === "RECUSADA") return { ok: false, mensagem: "Seu pedido de acesso à organização não foi aprovado. Procure o gestor da organização ou o administrador do sistema." };
      if (s?.tipo === "ACESSO") return { ok: false, mensagem: "Seu cadastro foi recebido e aguarda a aprovação do gestor da organização. Você receberá um e-mail quando o acesso for liberado." };
      return { ok: false, mensagem: "Seu cadastro foi recebido e aguarda a liberação do acesso pelo administrador. Você receberá um e-mail quando o acesso for liberado." };
    }
    return { ok: false, mensagem: "Usuário desativado. Fale com o administrador." };
  }
  if (!usuario || !senhaOk) {
    if (usuario) {
      const tentativas = usuario.tentativas + 1;
      const bloquear = tentativas >= MAX_TENTATIVAS;
      await ex.transacao([
        {
          sql: `UPDATE usuario SET tentativas = $2, bloqueado_ate = CASE WHEN $3 THEN now() + ($4 || ' milliseconds')::interval ELSE bloqueado_ate END WHERE id = $1`,
          params: [usuario.id, bloquear ? 0 : tentativas, bloquear, String(BLOQUEIO_MS)],
        },
        comandoAuditoria({ usuarioId: usuario.id, acao: "LOGIN_FALHOU", entidade: "usuario", entidadeId: usuario.id, ip }),
      ]);
    }
    return falha;
  }

  const token = randomBytes(32).toString("base64url");
  const expiraEm = new Date(Date.now() + DURACAO_MS);
  const h = await headers();
  await ex.transacao([
    { sql: `UPDATE usuario SET tentativas = 0, bloqueado_ate = NULL WHERE id = $1`, params: [usuario.id] },
    {
      sql: `INSERT INTO sessao (usuario_id, token_hash, expira_em, ip, user_agent) VALUES ($1, $2, $3, $4, $5)`,
      params: [usuario.id, hashToken(token), expiraEm.toISOString(), ip, h.get("user-agent")?.slice(0, 300) ?? null],
    },
    { sql: `DELETE FROM sessao WHERE usuario_id = $1 AND expira_em < now()`, params: [usuario.id] },
    comandoAuditoria({ usuarioId: usuario.id, acao: "LOGIN", entidade: "usuario", entidadeId: usuario.id, ip }),
  ]);
  (await cookies()).set(COOKIE_SESSAO, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiraEm,
  });
  return { ok: true };
}

export async function sair() {
  const jar = await cookies();
  const token = jar.get(COOKIE_SESSAO)?.value;
  if (token) await (await executor()).consulta(`DELETE FROM sessao WHERE token_hash = $1`, [hashToken(token)]);
  jar.delete(COOKIE_SESSAO);
  jar.delete(COOKIE_ORGANIZACAO);
}

/**
 * Troca a organização ativa (seletor do topo). Só aceita uma organização que o
 * usuário pode usar; devolve false se não puder.
 */
export async function trocarOrganizacao(organizacaoId: string): Promise<boolean> {
  const u = await usuarioAtual();
  if (!u || !u.organizacoes.some((o) => o.id === organizacaoId)) return false;
  (await cookies()).set(COOKIE_ORGANIZACAO, organizacaoId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  return true;
}

export const COOKIE_ORGANIZACAO = "organizacao";

export interface OrganizacaoDoUsuario {
  id: string;
  nome: string;
  /** é membro (o administrador geral também vê as que não é) */
  membro: boolean;
  /** é gestor desta organização */
  gestor: boolean;
  /** espaço individual (usuário cadastrado sem CNPJ) */
  individual: boolean;
  /** permissões do usuário nesta organização */
  permissoes: string[];
}

export interface UsuarioSessao {
  id: string;
  email: string;
  nome: string;
  /** Permissões efetivas na organização ativa (o administrador geral tem todas). */
  permissoes: Permissao[];
  /** Administrador geral do sistema ("Usuários e permissões"). */
  administrador: boolean;
  /** Organizações que o usuário pode usar (o administrador geral, todas as ativas). */
  organizacoes: OrganizacaoDoUsuario[];
  /** Organização ativa: todos os dados mostrados e gravados são dela. null = nenhuma. */
  organizacaoId: string | null;
}

/** Usuário logado com uma organização ativa (garantido por exigirUsuario/exigirPermissao). */
export type UsuarioComOrganizacao = UsuarioSessao & { organizacaoId: string };

export async function usuarioAtual(): Promise<UsuarioSessao | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE_SESSAO)?.value;
  if (!token) return null;
  const [u] = await (await executor()).consulta<Omit<UsuarioSessao, "organizacaoId" | "permissoes">>(
    `SELECT u.id, u.email, u.nome,
            EXISTS (SELECT 1 FROM usuario_permissao p WHERE p.usuario_id = u.id AND p.permissao = 'USUARIOS') AS administrador,
            coalesce((SELECT json_agg(json_build_object('id', g.id, 'nome', g.nome, 'membro', m.usuario_id IS NOT NULL, 'gestor', coalesce(m.gestor, false),
                                                  'individual', g.tipo = 'INDIVIDUAL',
                                                  'permissoes', ARRAY(SELECT op.permissao FROM organizacao_permissao op
                                                                       WHERE op.organizacao_id = g.id AND op.usuario_id = u.id ORDER BY op.permissao))
                                      ORDER BY g.nome, g.id)
                        FROM organizacao g LEFT JOIN organizacao_membro m ON m.organizacao_id = g.id AND m.usuario_id = u.id
                       WHERE g.ativa
                         -- o administrador geral vê todas as organizações; espaços individuais, só o próprio
                         AND (m.usuario_id IS NOT NULL
                              OR g.tipo = 'ORGANIZACAO' AND EXISTS (SELECT 1 FROM usuario_permissao p WHERE p.usuario_id = u.id AND p.permissao = 'USUARIOS'))),
                     '[]'::json) AS organizacoes
       FROM sessao s JOIN usuario u ON u.id = s.usuario_id
      WHERE s.token_hash = $1 AND s.expira_em > now() AND u.ativo AND u.email_confirmado_em IS NOT NULL`,
    [hashToken(token)],
  );
  if (!u) return null;
  const organizacoes = typeof u.organizacoes === "string" ? (JSON.parse(u.organizacoes) as OrganizacaoDoUsuario[]) : u.organizacoes;
  // organização escolhida no seletor (cookie), conferida contra as permitidas;
  // sem escolha válida, a primeira de que é membro (ou a primeira disponível)
  const escolhida = jar.get(COOKIE_ORGANIZACAO)?.value;
  const organizacaoId = organizacoes.find((o) => o.id === escolhida)?.id ?? organizacoes.find((o) => o.membro)?.id ?? organizacoes[0]?.id ?? null;
  // administrador geral: todas as permissões em qualquer organização; os demais, as da organização ativa
  const daOrganizacao = organizacoes.find((o) => o.id === organizacaoId)?.permissoes ?? [];
  const permissoes = u.administrador ? [...CODIGOS_PERMISSAO] : daOrganizacao.filter((p): p is Permissao => CODIGOS_PERMISSAO.includes(p as Permissao));
  return { ...u, organizacoes, organizacaoId, permissoes };
}

export function temPermissao(u: { permissoes: readonly string[] }, p: Permissao): boolean {
  return possuiPermissao(u.permissoes, p);
}

/** Pode administrar os membros da organização ativa: administrador geral ou gestor dela (não vale para espaço individual). */
export function gereOrganizacaoAtiva(u: UsuarioSessao): boolean {
  if (u.administrador) return true;
  const o = u.organizacoes.find((x) => x.id === u.organizacaoId);
  return !!o && o.gestor && !o.individual;
}

/** Erro de permissão em ações do servidor (vira mensagem para o usuário). */
export class ErroPermissao extends Error {
  constructor(p: Permissao) {
    super(`Você não tem permissão para esta ação (${PERMISSOES.find((x) => x.codigo === p)!.nome}). Fale com o administrador.`);
  }
}

/**
 * Para páginas: exige login e, se informada, a permissão (sem ela, mostra a
 * página "sem acesso"). Para ações, use exigirPermissao.
 */
export async function exigirUsuario(permissao?: Permissao): Promise<UsuarioComOrganizacao> {
  const u = await usuarioAtual();
  if (!u) redirect("/login");
  if (!u.organizacaoId) redirect("/sem-organizacao");
  if (permissao && !temPermissao(u, permissao)) redirect(`/sem-acesso?p=${permissao}`);
  return u as UsuarioComOrganizacao;
}

/** Para ações do servidor: exige login e a permissão; sem ela, lança ErroPermissao. */
export async function exigirPermissao(permissao: Permissao): Promise<UsuarioComOrganizacao> {
  const u = await usuarioAtual();
  if (!u) redirect("/login");
  if (!u.organizacaoId) redirect("/sem-organizacao");
  if (!temPermissao(u, permissao)) throw new ErroPermissao(permissao);
  return u as UsuarioComOrganizacao;
}

/** Usuário logado (sem permissão específica) com organização ativa; para ações. */
export async function exigirLogin(): Promise<UsuarioComOrganizacao> {
  const u = await usuarioAtual();
  if (!u) redirect("/login");
  if (!u.organizacaoId) redirect("/sem-organizacao");
  return u as UsuarioComOrganizacao;
}
