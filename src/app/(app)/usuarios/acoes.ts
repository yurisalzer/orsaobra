"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ErroPermissao, exigirLogin, exigirPermissao } from "@/lib/auth/sessao";
import { CODIGOS_ORGANIZACAO, type Permissao } from "@/lib/auth/permissoes";
import {
  criarUsuario, definirAdministrador, definirAtivo, definirGestor, definirPermissao, ErroUsuarios, redefinirSenha, removerMembro, substituirPermissoes,
  type Autor,
} from "@/lib/auth/usuarios";
import { executor } from "@/lib/banco/servidor";
import { urlBase } from "@/lib/auth/requisicao";

type Resultado<T> = { ok: true; dados: T } | { ok: false; erro: string };

/**
 * Executa a ação. Com `soAdministrador`, exige o administrador geral; sem ela,
 * basta estar logado: o serviço confere se é gestor da organização ativa (ou
 * administrador geral). As ações sobre membros valem sempre para a organização ativa.
 */
async function executar<T>(soAdministrador: boolean, f: (autor: Autor, organizacaoId: string) => Promise<T>): Promise<Resultado<T>> {
  try {
    const u = soAdministrador ? await exigirPermissao("USUARIOS") : await exigirLogin();
    const dados = await f({ id: u.id, administrador: u.administrador }, u.organizacaoId);
    revalidatePath("/usuarios");
    return { ok: true, dados };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    if (e instanceof ErroUsuarios || e instanceof ErroPermissao) return { ok: false, erro: e.message };
    if (e instanceof z.ZodError) return { ok: false, erro: e.issues[0]?.message ?? "Dados inválidos." };
    const msg = (e as Error).message ?? "";
    if (/ao menos um usuário ativo|ao menos um gestor/.test(msg)) return { ok: false, erro: msg.replace(/^.*?ERROR:\s*/, "") };
    console.error(e);
    return { ok: false, erro: "Não foi possível salvar. Tente novamente." };
  }
}

const uuid = z.string().uuid();
const permissao = z.enum(CODIGOS_ORGANIZACAO as [Permissao, ...Permissao[]]);
const permissoes = z.array(permissao);

// --- gestor da organização ativa ou administrador geral
export async function acaoDefinirPermissao(usuarioId: string, p: string, conceder: boolean) {
  return executar(false, (autor, org) => executor().then((ex) => definirPermissao(ex, org, uuid.parse(usuarioId), permissao.parse(p), conceder, autor)));
}
export async function acaoAplicarModelo(usuarioId: string, lista: string[]) {
  return executar(false, (autor, org) => executor().then((ex) => substituirPermissoes(ex, org, uuid.parse(usuarioId), permissoes.parse(lista), autor)));
}
export async function acaoDefinirGestor(usuarioId: string, gestor: boolean) {
  return executar(false, (autor, org) => executor().then((ex) => definirGestor(ex, org, uuid.parse(usuarioId), z.boolean().parse(gestor), autor)));
}
export async function acaoRemoverMembro(usuarioId: string) {
  return executar(false, (autor, org) => executor().then((ex) => removerMembro(ex, org, uuid.parse(usuarioId), autor)));
}

// --- só o administrador geral
export async function acaoDefinirAtivo(usuarioId: string, ativo: boolean) {
  return executar(true, (autor) => executor().then(async (ex) => definirAtivo(ex, uuid.parse(usuarioId), z.boolean().parse(ativo), autor.id, await urlBase())));
}
export async function acaoLiberar(usuarioId: string, lista: string[]) {
  return executar(true, (autor) => executor().then(async (ex) => definirAtivo(ex, uuid.parse(usuarioId), true, autor.id, await urlBase(), permissoes.parse(lista))));
}
export async function acaoDefinirAdministrador(usuarioId: string, sim: boolean) {
  return executar(true, (autor) => executor().then((ex) => definirAdministrador(ex, uuid.parse(usuarioId), z.boolean().parse(sim), autor)));
}
export async function acaoCriarUsuario(d: { nome: string; email: string; senha: string; permissoes: string[] }) {
  return executar(true, (autor, org) => executor().then((ex) => criarUsuario(ex, {
    nome: z.string().max(120).parse(d.nome), email: z.string().max(200).parse(d.email), senha: z.string().max(200).parse(d.senha),
    permissoes: permissoes.parse(d.permissoes),
  }, autor.id, org)));
}
export async function acaoRedefinirSenha(usuarioId: string) {
  return executar(true, (autor) => executor().then((ex) => redefinirSenha(ex, uuid.parse(usuarioId), autor.id)));
}
