"use server";

import { redirect } from "next/navigation";
import { sair, trocarOrganizacao } from "@/lib/auth/sessao";

export async function acaoSair() {
  await sair();
  redirect("/login");
}

/** Troca a organização ativa e volta ao início (a página aberta pode ser de outra organização). */
export async function acaoTrocarOrganizacao(organizacaoId: string) {
  if (!(await trocarOrganizacao(String(organizacaoId)))) return { ok: false as const, erro: "Organização não disponível para o seu usuário." };
  redirect("/");
}
