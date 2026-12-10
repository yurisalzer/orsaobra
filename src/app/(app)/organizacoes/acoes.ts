"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ErroPermissao, exigirPermissao } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { atualizarOrganizacao, ErroOrganizacao } from "@/lib/organizacoes/servico";

type Resultado = { ok: true } | { ok: false; erro: string };

const dados = z.object({
  id: z.string().uuid(),
  nome: z.string().max(200),
  cnpj: z.string().max(30),
});

/** Só o administrador do sistema (permissão "Usuários e permissões") altera organizações. */
export async function acaoAtualizarOrganizacao(d: z.input<typeof dados>): Promise<Resultado> {
  try {
    const u = await exigirPermissao("USUARIOS");
    const v = dados.parse(d);
    await atualizarOrganizacao(await executor(), v.id, { nome: v.nome, cnpj: v.cnpj }, u.id);
    revalidatePath("/organizacoes");
    return { ok: true };
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    if (e instanceof ErroOrganizacao || e instanceof ErroPermissao) return { ok: false, erro: e.message };
    if (e instanceof z.ZodError) return { ok: false, erro: e.issues[0]?.message ?? "Dados inválidos." };
    console.error(e);
    return { ok: false, erro: "Não foi possível salvar. Tente novamente." };
  }
}
