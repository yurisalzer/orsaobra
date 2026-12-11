"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { exigirLogin } from "@/lib/auth/sessao";
import { CODIGOS_ORGANIZACAO, type Permissao } from "@/lib/auth/permissoes";
import { urlBase } from "@/lib/auth/requisicao";
import { executor } from "@/lib/banco/servidor";
import { decidirPedidoAcesso, ErroSolicitacao } from "@/lib/organizacoes/solicitacoes";

type Resultado = { ok: true } | { ok: false; erro: string };

/** Aprova ou recusa um pedido de acesso; o servidor confere se o usuário é gestor da organização do pedido (ou administrador geral). */
export async function acaoDecidirPedido(pedidoId: string, aprovar: boolean, permissoes: string[] = []): Promise<Resultado> {
  try {
    const u = await exigirLogin();
    await decidirPedidoAcesso(await executor(), z.string().uuid().parse(pedidoId), z.boolean().parse(aprovar),
      { id: u.id, administrador: u.administrador }, await urlBase(),
      z.array(z.enum(CODIGOS_ORGANIZACAO as [Permissao, ...Permissao[]])).parse(permissoes));
    revalidatePath("/pedidos");
    return { ok: true };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    if (e instanceof ErroSolicitacao) return { ok: false, erro: e.message };
    if (e instanceof z.ZodError) return { ok: false, erro: "Pedido inválido." };
    console.error(e);
    return { ok: false, erro: "Não foi possível salvar. Tente novamente." };
  }
}
