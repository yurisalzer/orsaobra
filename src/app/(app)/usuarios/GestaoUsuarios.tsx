"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState, useTransition } from "react";
import { completarPermissoesOrganizacao, MODELOS_ORGANIZACAO, PERMISSOES_ORGANIZACAO, type Permissao } from "@/lib/auth/permissoes";
import type { CadastroAguardando, MembroLista } from "@/lib/auth/usuarios";
import type { EmailRegistrado } from "@/lib/email/enviar";
import {
  acaoAplicarModelo, acaoCriarUsuario, acaoDefinirAdministrador, acaoDefinirAtivo, acaoDefinirGestor, acaoDefinirPermissao, acaoLiberar,
  acaoRedefinirSenha, acaoRemoverMembro,
} from "./acoes";

const campo = "mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm";
type Resultado<T> = { ok: true; dados: T } | { ok: false; erro: string };

const rotuloPerfil = (m: { administrador: boolean; gestor: boolean; permissoes: readonly string[] }) =>
  m.administrador ? "Administrador do sistema" : [m.gestor && "Gestor", m.permissoes.includes("ORCAMENTOS_EDITAR") ? "Orçamentista" : m.permissoes.length ? "Leitor" : "Sem permissões"]
    .filter(Boolean).join(" · ");

/** O que a liberação faz, conforme o pedido feito no cadastro. */
const destinoDaLiberacao = (u: CadastroAguardando) => !u.solicitacao
  ? "Sem CNPJ: ganha um espaço individual (usa o sistema sozinho)."
  : u.solicitacao.tipo === "ACESSO"
    ? `Pede acesso à organização “${u.solicitacao.nome}” (CNPJ ${u.solicitacao.cnpj}); o gestor dela também pode aprovar em “Pedidos de acesso”.`
    : `Pede uma organização nova: “${u.solicitacao.nome}” (CNPJ ${u.solicitacao.cnpj}). Ao liberar, a organização é criada e ele(a) será o(a) gestor(a).`;

function NovoUsuario({ aoFechar }: { aoFechar: () => void }) {
  const [d, setD] = useState({ nome: "", email: "", senha: "", modelo: "Orçamentista" });
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const criar = () => iniciar(async () => {
    setErro(null);
    const r = await acaoCriarUsuario({ nome: d.nome, email: d.email, senha: d.senha, permissoes: MODELOS_ORGANIZACAO.find((m) => m.nome === d.modelo)!.permissoes });
    if (!r.ok) return setErro(r.erro);
    aoFechar();
    router.refresh();
  });
  return (
    <section className="space-y-3 rounded-xl border border-marca-200 bg-white p-5">
      <h2 className="font-medium">Novo usuário</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Nome<input value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} className={campo} /></label>
        <label className="text-sm">E-mail<input type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} className={campo} /></label>
        <label className="text-sm">Senha provisória (mín. 10 caracteres, letras e números)
          <input value={d.senha} onChange={(e) => setD({ ...d, senha: e.target.value })} autoComplete="new-password" className={campo} />
        </label>
        <label className="text-sm">Permissões iniciais
          <select value={d.modelo} onChange={(e) => setD({ ...d, modelo: e.target.value })} aria-label="Permissões iniciais" className={campo}>
            {MODELOS_ORGANIZACAO.map((m) => <option key={m.nome}>{m.nome}</option>)}
          </select>
        </label>
      </div>
      <p className="text-xs text-slate-500">
        O usuário entra na organização ativa (a escolhida no topo da página). Depois de criar, ajuste as permissões nas caixas.
        Informe a senha ao usuário; ele pode trocá-la em “Minha conta”.
      </p>
      {erro && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
      <div className="flex gap-2">
        <button onClick={criar} disabled={pendente} className="rounded-md bg-marca-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pendente ? "Criando…" : "Criar usuário"}</button>
        <button onClick={aoFechar} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
      </div>
    </section>
  );
}

/** Autocadastros aguardando a liberação do administrador geral. */
function Aguardando({ lista, rodar, pendente, setAviso }: {
  lista: CadastroAguardando[]; pendente: boolean; setAviso: (t: string) => void;
  rodar: <T>(f: () => Promise<Resultado<T>>, depois?: (d: T) => void) => void;
}) {
  const [modelo, setModelo] = useState<Record<string, string>>({});
  if (!lista.length) return null;
  return (
    <section aria-label="Cadastros aguardando liberação" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm">
      <h2 className="font-medium text-amber-900">{lista.length === 1 ? "1 cadastro aguarda" : `${lista.length} cadastros aguardam`} a liberação do acesso</h2>
      <ul className="divide-y divide-amber-200">
        {lista.map((u) => (
          <li key={u.id} className="flex flex-wrap items-end justify-between gap-3 py-2">
            <div>
              <div className="font-medium">{u.nome} <span className="font-normal text-slate-600">({u.email})</span></div>
              {(u.cpf || u.telefone) && <div className="text-xs text-slate-600">{u.cpf && <>CPF {u.cpf}</>}{u.cpf && u.telefone && " · "}{u.telefone && <>Tel. {u.telefone}</>}</div>}
              <div className="text-xs text-slate-600">Autocadastro em {u.criadoEm}{!u.emailConfirmado && " · e-mail ainda não confirmado"}</div>
              <div className="text-xs text-amber-900">{destinoDaLiberacao(u)}</div>
            </div>
            <div className="flex items-end gap-2">
              <label className="text-xs">Permissões iniciais
                <select aria-label={`Permissões iniciais — ${u.nome}`} value={modelo[u.id] ?? ""} onChange={(e) => setModelo({ ...modelo, [u.id]: e.target.value })}
                  className="mt-1 block rounded border border-slate-300 bg-white px-1 py-1 text-sm">
                  <option value="">Nenhuma</option>
                  {MODELOS_ORGANIZACAO.map((m) => <option key={m.nome}>{m.nome}</option>)}
                </select>
              </label>
              <button disabled={pendente} aria-label={`Liberar ${u.nome}`} className="rounded-md bg-marca-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                onClick={() => {
                  if (!window.confirm(`Liberar o acesso de ${u.nome}? ${destinoDaLiberacao(u)} Ele(a) será avisado(a) por e-mail.`)) return;
                  const perms = MODELOS_ORGANIZACAO.find((m) => m.nome === modelo[u.id])?.permissoes ?? [];
                  rodar(() => acaoLiberar(u.id, perms), () => setAviso(`Acesso de ${u.nome} liberado. Um e-mail de aviso foi registrado para ${u.email}.`));
                }}>Liberar</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ROTULO_STATUS: Record<EmailRegistrado["status"], string> = { ENVIADO: "enviado", FALHOU: "falhou", NAO_CONFIGURADO: "não enviado (envio não configurado)" };

function CaixaSaida({ emails, configurado }: { emails: EmailRegistrado[]; configurado: boolean }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 text-sm">
      <h2 className="font-medium">E-mails enviados pelo sistema</h2>
      {!configurado && (
        <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-amber-900">
          O envio de e-mails ainda não está configurado: as mensagens (confirmação de cadastro, avisos) ficam registradas aqui, mas não chegam aos destinatários.
        </p>
      )}
      {emails.length === 0 ? <p className="mt-2 text-slate-500">Nenhum e-mail registrado.</p> : (
        <ul className="mt-2 divide-y divide-slate-100">
          {emails.map((e) => (
            <li key={e.id} className="py-2">
              <details>
                <summary className="cursor-pointer">
                  <span className="text-slate-500">{e.criadoEm}</span> · {e.para} · <span className="font-medium">{e.assunto}</span>{" "}
                  <span className={e.status === "ENVIADO" ? "text-green-700" : e.status === "FALHOU" ? "text-red-700" : "text-amber-700"}>({ROTULO_STATUS[e.status]})</span>
                </summary>
                {e.erro && <p className="mt-1 text-xs text-red-700">{e.erro}</p>}
                <pre className="mt-1 whitespace-pre-wrap break-all rounded bg-slate-50 p-2 font-sans text-xs text-slate-700">{e.texto}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function GestaoUsuarios({ membros, aguardando, euId, administrador, emails, emailConfigurado }: {
  membros: MembroLista[]; aguardando: CadastroAguardando[]; euId: string; administrador: boolean; emails: EmailRegistrado[]; emailConfigurado: boolean;
}) {
  const router = useRouter();
  const [novo, setNovo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  // estado local para resposta imediata das caixas; quando a lista do servidor muda, ela prevalece
  const [perms, setPerms] = useState<Record<string, Permissao[]>>(() => Object.fromEntries(membros.map((u) => [u.id, u.permissoes])));
  // o mesmo para Ativo, Gestor e Administrador: a marcação aparece na hora e volta se o servidor recusar
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  useEffect(() => { setPerms(Object.fromEntries(membros.map((u) => [u.id, u.permissoes]))); setMarcas({}); }, [membros]);
  const marca = (u: MembroLista, campo: "ativo" | "gestor" | "administrador") => marcas[`${u.id}:${campo}`] ?? u[campo];
  const marcar = (u: MembroLista, campo: "ativo" | "gestor" | "administrador", v: boolean) => setMarcas((m) => ({ ...m, [`${u.id}:${campo}`]: v }));

  const rodar = <T,>(f: () => Promise<Resultado<T>>, depois?: (d: T) => void) => iniciar(async () => {
    setErro(null); setAviso(null);
    const r = await f();
    if (!r.ok) {
      setErro(r.erro);
      setPerms(Object.fromEntries(membros.map((u) => [u.id, u.permissoes])));
      setMarcas({});
      router.refresh();
      return;
    }
    depois?.(r.dados);
    router.refresh();
  });

  const alternar = (u: MembroLista, p: Permissao, conceder: boolean) => {
    const atual = new Set<string>(perms[u.id]);
    if (conceder) atual.add(p); else atual.delete(p);
    setPerms({ ...perms, [u.id]: completarPermissoesOrganizacao(atual) });
    rodar(() => acaoDefinirPermissao(u.id, p, conceder), (final) => setPerms((x) => ({ ...x, [u.id]: final })));
  };

  return (
    <div className="space-y-4">
      {administrador && !novo && <button onClick={() => setNovo(true)} className="rounded-md bg-marca-600 px-4 py-2 text-sm font-medium text-white">Novo usuário</button>}
      {novo && <NovoUsuario aoFechar={() => setNovo(false)} />}
      {erro && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{erro}</p>}
      {aviso && <p role="status" className="whitespace-pre-line rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{aviso}</p>}
      {pendente && <p className="text-xs text-slate-500" aria-live="polite">Salvando…</p>}
      {administrador && <Aguardando lista={aguardando} rodar={rodar} pendente={pendente} setAviso={setAviso} />}

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600">
            <tr>
              <th className="px-3 py-2 text-left">Usuário</th>
              {administrador && <th className="px-2 text-center">Ativo</th>}
              <th className="px-2 text-center" title="Administra os membros desta organização e aprova os pedidos de acesso">Gestor</th>
              {PERMISSOES_ORGANIZACAO.map((p) => <th key={p.codigo} className="px-2 text-center font-medium" title={p.descricao}>{p.nome}</th>)}
              {administrador && <th className="px-2 text-center font-medium" title="Administrador do sistema: todas as permissões em todas as organizações">Administrador do sistema</th>}
              <th className="px-3 text-left">Ações</th>
            </tr>
          </thead>
          <tbody>
            {membros.map((u) => {
              const eu = u.id === euId;
              const ps = perms[u.id] ?? [];
              return (
                <tr key={u.id} className={`border-t border-slate-100 align-middle ${u.ativo ? "" : "bg-slate-50 text-slate-400"}`}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{u.nome}{eu && <span className="ml-1 text-xs text-slate-500">(você)</span>}</div>
                    <div className="text-xs text-slate-500">{u.email}</div>
                    {(u.cpf || u.telefone) && <div className="text-xs text-slate-500">{u.cpf && <>CPF {u.cpf}</>}{u.cpf && u.telefone && " · "}{u.telefone && <>Tel. {u.telefone}</>}</div>}
                    <div className="text-xs text-slate-500">{rotuloPerfil({ ...u, permissoes: ps })} · último acesso: {u.ultimoAcesso ?? "nunca"}</div>
                    {!u.ativo && <div className="text-xs font-medium text-slate-500">Desativado</div>}
                    {u.ativo && !u.emailConfirmado && <div className="mt-1 text-xs font-medium text-amber-800">E-mail ainda não confirmado: não consegue entrar</div>}
                  </td>
                  {administrador && (
                    <td className="text-center">
                      <input type="checkbox" checked={marca(u, "ativo")} disabled={eu || pendente} aria-label={`Ativo — ${u.nome}`} className="h-4 w-4"
                        onChange={(e) => { const v = e.target.checked; marcar(u, "ativo", v); rodar(() => acaoDefinirAtivo(u.id, v)); }} />
                    </td>
                  )}
                  <td className="text-center">
                    <input type="checkbox" checked={marca(u, "gestor")} disabled={pendente} aria-label={`Gestor — ${u.nome}`} className="h-4 w-4"
                      onChange={(e) => {
                        const v = e.target.checked;
                        if (!v && eu && !window.confirm("Retirar de você mesmo(a) o papel de gestor desta organização?")) return;
                        marcar(u, "gestor", v);
                        rodar(() => acaoDefinirGestor(u.id, v));
                      }} />
                  </td>
                  {PERMISSOES_ORGANIZACAO.map((p) => (
                    <td key={p.codigo} className="text-center">
                      <input type="checkbox" className="h-4 w-4" checked={u.administrador || ps.includes(p.codigo)} disabled={pendente || u.administrador}
                        aria-label={`${p.nome} — ${u.nome}`} title={u.administrador ? "O administrador do sistema tem todas as permissões." : p.descricao}
                        onChange={(e) => alternar(u, p.codigo, e.target.checked)} />
                    </td>
                  ))}
                  {administrador && (
                    <td className="text-center">
                      <input type="checkbox" checked={marca(u, "administrador")} disabled={pendente || eu} aria-label={`Administrador do sistema — ${u.nome}`} className="h-4 w-4"
                        onChange={(e) => {
                          const v = e.target.checked;
                          if (v && !window.confirm(`Tornar ${u.nome} administrador(a) do sistema? Terá todas as permissões em todas as organizações.`)) return;
                          marcar(u, "administrador", v);
                          rodar(() => acaoDefinirAdministrador(u.id, v));
                        }} />
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 text-xs">
                    <select aria-label={`Aplicar modelo — ${u.nome}`} value="" disabled={pendente || u.administrador} className="rounded border border-slate-300 px-1 py-0.5"
                      onChange={(e) => {
                        const m = MODELOS_ORGANIZACAO.find((x) => x.nome === e.target.value);
                        if (m && window.confirm(`Aplicar o modelo "${m.nome}" a ${u.nome}? As permissões atuais nesta organização serão substituídas.`)) {
                          setPerms({ ...perms, [u.id]: m.permissoes });
                          rodar(() => acaoAplicarModelo(u.id, m.permissoes));
                        }
                      }}>
                      <option value="">Aplicar modelo…</option>
                      {MODELOS_ORGANIZACAO.map((m) => <option key={m.nome}>{m.nome}</option>)}
                    </select>{" "}
                    {administrador && (
                      <button className="text-marca-700 underline disabled:opacity-50" disabled={pendente} onClick={() => {
                        if (window.confirm(`Gerar nova senha provisória para ${u.nome}? As sessões abertas dele(a) serão encerradas.`)) {
                          rodar(() => acaoRedefinirSenha(u.id), (senha) => setAviso(`Nova senha provisória de ${u.nome} (${u.email}):\n${senha}\nAnote e informe ao usuário — ela não será mostrada de novo.`));
                        }
                      }}>Nova senha</button>
                    )}{" "}
                    <button className="text-red-700 underline disabled:opacity-50" disabled={pendente} aria-label={`Remover ${u.nome} da organização`} onClick={() => {
                      if (window.confirm(`Remover ${u.nome} desta organização? Ele(a) deixa de ver os dados dela; a conta continua existindo.`)) {
                        rodar(() => acaoRemoverMembro(u.id), () => setAviso(`${u.nome} foi removido(a) da organização.`));
                      }
                    }}>Remover</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {administrador && <CaixaSaida emails={emails} configurado={emailConfigurado} />}

      <section className="rounded-xl border border-slate-200 bg-white p-5 text-sm">
        <h2 className="font-medium">O que cada permissão libera</h2>
        <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-[14rem_1fr]">
          <dt className="font-medium">Gestor</dt><dd className="text-slate-600">Administra os membros desta organização (permissões, gestores, remoção) e aprova os pedidos de acesso.</dd>
          {PERMISSOES_ORGANIZACAO.map((p) => <Fragment key={p.codigo}><dt className="font-medium">{p.nome}</dt><dd className="text-slate-600">{p.descricao}</dd></Fragment>)}
          <dt className="font-medium">Administrador do sistema</dt><dd className="text-slate-600">Todas as permissões em todas as organizações; cria e libera usuários, importa bases e troca gestores.</dd>
        </dl>
        <p className="mt-2 text-xs text-slate-500">
          As permissões valem só nesta organização. “Editar orçamentos” e “Relatórios” incluem “Ver orçamentos”; “Composições próprias” inclui “Consulta de preços”.
          Toda organização precisa de ao menos um gestor: o gestor pode passar a função a outro membro e depois retirá-la de si, mas só o administrador do sistema
          retira o último gestor.
        </p>
      </section>
    </div>
  );
}
