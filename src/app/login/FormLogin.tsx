"use client";

import Link from "next/link";
import { useActionState } from "react";
import { acaoEntrar, type EstadoLogin } from "./acoes";

export function FormLogin() {
  const [estado, acao, pendente] = useActionState<EstadoLogin, FormData>(acaoEntrar, {});
  return (
    <form action={acao}>
      <label className="block">
        <span className="mb-1.5 mt-4 block text-[13.5px] font-medium login-rotulo">E-mail</span>
        <input name="email" type="email" required autoComplete="username" className="login-campo h-[46px] w-full rounded-[3px] border px-3.5 text-[15px]" />
      </label>
      <label className="block">
        <span className="mb-1.5 mt-4 block text-[13.5px] font-medium login-rotulo">Senha</span>
        <input name="senha" type="password" required autoComplete="current-password" className="login-campo h-[46px] w-full rounded-[3px] border px-3.5 text-[15px]" />
      </label>
      {estado.erro && (
        <p role="alert" className="mt-4 rounded-[3px] bg-red-50 px-3 py-2 text-sm text-red-700">
          {estado.erro}
          {estado.reenviar && <> <Link href="/cadastro/reenviar" className="font-medium underline">Reenviar o e-mail de confirmação</Link></>}
        </p>
      )}
      <button type="submit" disabled={pendente} className="login-botao mt-6 h-[50px] w-full rounded-[2px] text-base font-semibold disabled:opacity-60">
        {pendente ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
