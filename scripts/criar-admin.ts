/**
 * Cria (ou redefine a senha de) um administrador.
 * Uso: ADMIN_SENHA='...' npm run criar-admin -- email@exemplo.com "Nome Completo"
 * Funciona com PostgreSQL local (TCP) e com o Neon (HTTPS).
 */
import { ProxyAgent, setGlobalDispatcher } from "undici";
import { criarExecutor } from "../src/lib/banco/executor";
import { CODIGOS_ORGANIZACAO, CODIGOS_PERMISSAO } from "../src/lib/auth/permissoes";
import { gerarHashSenha, validarForcaSenha } from "../src/lib/auth/senha";
import { ORGANIZACAO_PADRAO_ID } from "../src/lib/organizacoes/padrao";

const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
if (proxy) setGlobalDispatcher(new ProxyAgent(proxy));

async function main() {
  const [email, nome] = process.argv.slice(2);
  const senha = process.env.ADMIN_SENHA ?? "";
  if (!email || !nome) throw new Error('Uso: npm run criar-admin -- email "Nome"');
  const problema = validarForcaSenha(senha);
  if (problema) throw new Error(`ADMIN_SENHA inválida: ${problema}`);
  const ex = await criarExecutor();
  const senhaHash = await gerarHashSenha(senha);
  const [u] = await ex.consulta<{ id: string; email: string }>(
    `INSERT INTO usuario (email, nome, senha_hash, papel, email_confirmado_em, aprovado_em, atualizado_em) VALUES (lower($1), $2, $3, 'ADMIN', now(), now(), now())
     ON CONFLICT (email) DO UPDATE SET senha_hash = EXCLUDED.senha_hash, papel = 'ADMIN', ativo = true,
       email_confirmado_em = coalesce(usuario.email_confirmado_em, now()), aprovado_em = coalesce(usuario.aprovado_em, now()), tentativas = 0, bloqueado_ate = NULL, atualizado_em = now()
     RETURNING id, email`,
    [email, nome, senhaHash],
  );
  // administrador geral = "Usuários e permissões" (todas as permissões em todas as organizações).
  // PERMISSOES="A,B" cria um usuário comum com essas permissões na organização padrão (usado nos testes).
  const lista = process.env.PERMISSOES ? process.env.PERMISSOES.split(",").filter((p) => (CODIGOS_PERMISSAO as string[]).includes(p)) : CODIGOS_PERMISSAO;
  const administrador = lista.includes("USUARIOS");
  // membro da organização padrão (Macaé); o administrador geral é gestor
  await ex.consulta(
    `INSERT INTO organizacao_membro (organizacao_id, usuario_id, gestor) VALUES ($1, $2, $3)
     ON CONFLICT (organizacao_id, usuario_id) DO UPDATE SET gestor = EXCLUDED.gestor`,
    [ORGANIZACAO_PADRAO_ID, u.id, administrador],
  );
  await ex.consulta(`DELETE FROM usuario_permissao WHERE usuario_id = $1`, [u.id]);
  if (administrador) await ex.consulta(`INSERT INTO usuario_permissao (usuario_id, permissao) VALUES ($1, 'USUARIOS')`, [u.id]);
  await ex.consulta(`DELETE FROM organizacao_permissao WHERE organizacao_id = $1 AND usuario_id = $2`, [ORGANIZACAO_PADRAO_ID, u.id]);
  await ex.consulta(
    `INSERT INTO organizacao_permissao (organizacao_id, usuario_id, permissao) SELECT $1, $2, unnest($3::text[])`,
    [ORGANIZACAO_PADRAO_ID, u.id, lista.filter((p) => (CODIGOS_ORGANIZACAO as string[]).includes(p))],
  );
  await ex.consulta(`INSERT INTO auditoria (acao, entidade, entidade_id) VALUES ('ADMIN_DEFINIDO_VIA_SCRIPT', 'usuario', $1)`, [u.id]);
  console.log(`Administrador pronto: ${u.email}`);
  await ex.encerrar?.();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
