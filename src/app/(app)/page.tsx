import { nomeFonte } from "@/lib/referencia/fontes";
import Link from "next/link";
import { exigirUsuario, temPermissao } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { dataPorExtenso, painelInicio, quandoAtualizado, type TrabalhoRecente } from "@/lib/inicio";
import { SeloFonte } from "@/components/SeloFonte";

export const dynamic = "force-dynamic";

const SITUACAO: Record<TrabalhoRecente["situacao"], { nome: string; cor: string }> = {
  EM_ELABORACAO: { nome: "Em elaboração", cor: "bg-amber-100 text-amber-900" },
  ABERTA: { nome: "Aberta", cor: "bg-amber-100 text-amber-900" },
  FECHADO: { nome: "Fechado", cor: "bg-green-100 text-green-800" },
};

export default async function Inicio() {
  const u = await exigirUsuario();
  const ex = await executor();
  const p = await painelInicio(ex, u);
  const pode = {
    orcVer: temPermissao(u, "ORCAMENTOS_VER"), orcEditar: temPermissao(u, "ORCAMENTOS_EDITAR"), consulta: temPermissao(u, "CONSULTA"),
    medVer: temPermissao(u, "MEDICOES_VER"), medEditar: temPermissao(u, "MEDICOES_EDITAR"), composicoes: temPermissao(u, "COMPOSICOES"),
    importacao: temPermissao(u, "IMPORTACAO"),
  };
  const i = p.indicadores;
  const fontes = new Set(p.vigentes.map((b) => b.fonte)).size;
  const ufs = new Set(p.vigentes.map((b) => b.uf)).size;
  const atalhos = [
    pode.orcEditar && { href: "/orcamentos/novo", rotulo: "Novo orçamento" },
    pode.consulta && { href: "/consulta", rotulo: "Consultar preços" },
    pode.medVer && { href: "/contratos", rotulo: "Lançar medição" },
    pode.composicoes && { href: "/composicoes", rotulo: "Composição própria" },
  ].filter((x): x is { href: string; rotulo: string } => !!x);

  return (
    <div className="space-y-4">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-slate-500">{dataPorExtenso()}</p>
          <h1 className="text-2xl font-semibold">Olá, {u.nome}</h1>
          <p className="mt-1 text-slate-500">Acompanhe orçamentos, contratos e medições em um só lugar.</p>
        </div>
        <div className="flex gap-2.5">
          {pode.medVer && <Link href="/contratos" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Lançar medição</Link>}
          {pode.orcEditar && <Link href="/orcamentos/novo" className="rounded-lg bg-marca-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-90">+ Novo orçamento</Link>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {pode.orcVer && <Indicador titulo="Obras" valor={i.obras} detalhe="cadastradas" href="/orcamentos" />}
        {pode.orcVer && <Indicador titulo="Orçamentos em elaboração" valor={i.orcamentosEmElaboracao} detalhe={`${i.orcamentosFechados} fechado${i.orcamentosFechados === 1 ? "" : "s"}`} href="/orcamentos" />}
        {pode.medVer && <Indicador titulo="Contratos em execução" valor={i.contratosVigentes} detalhe={`${i.medicoesAbertas} ${i.medicoesAbertas === 1 ? "medição aberta" : "medições abertas"}`} href="/contratos" />}
        <Indicador titulo="Bases publicadas" valor={p.basesPublicadas} detalhe={`${fontes} fonte${fontes === 1 ? "" : "s"} · ${ufs} UF${ufs === 1 ? "" : "s"}`} href={pode.consulta ? "/consulta" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {(pode.orcVer || pode.medVer) && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2" aria-labelledby="t-recentes">
            <h2 id="t-recentes" className="mb-3 font-semibold">Continue de onde parou</h2>
            {p.recentes.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum orçamento ou medição aberta ainda.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr><th className="py-1.5 font-medium">Trabalho</th><th className="font-medium">Tipo</th><th className="font-medium">Situação</th><th className="font-medium">Atualizado</th></tr>
                  </thead>
                  <tbody>
                    {p.recentes.map((r) => (
                      <tr key={r.href} className="border-t border-slate-100">
                        <td className="py-2 pr-3">
                          <Link href={r.href} className="font-semibold text-slate-900 hover:text-marca-700 hover:underline">{r.titulo}</Link>
                          <p className="text-xs text-slate-500">{r.subtitulo}</p>
                        </td>
                        <td className="pr-3">{r.tipo === "ORCAMENTO" ? "Orçamento" : "Medição"}</td>
                        <td className="pr-3"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${SITUACAO[r.situacao].cor}`}>{SITUACAO[r.situacao].nome}</span></td>
                        <td className="whitespace-nowrap text-xs text-slate-500">{quandoAtualizado(r.atualizadoEm)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
        <div className="space-y-4">
          {atalhos.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="t-atalhos">
              <h2 id="t-atalhos" className="mb-3 font-semibold">Atalhos</h2>
              <div className="grid grid-cols-2 gap-2.5">
                {atalhos.map((a) => (
                  <Link key={a.rotulo} href={a.href} className="rounded-lg border border-marca-200 bg-marca-50 px-3 py-3 text-sm font-semibold text-marca-900 hover:border-marca-600">{a.rotulo}</Link>
                ))}
              </div>
            </section>
          )}
          {pode.importacao && p.pendentes.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" aria-label="Pendências de importação">
              <p className="font-semibold">Pendência (só administradores)</p>
              <p className="mt-1">
                {p.pendentes.length} base{p.pendentes.length === 1 ? "" : "s"} aguardando validação/publicação: {p.pendentes.map((b) => `${nomeFonte(b.fonte)} ${b.uf} ${b.competencia}`).join(", ")}.{" "}
                <Link href="/importacao" className="underline">Revisar e publicar</Link>
              </p>
            </section>
          )}
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="t-bases">
        <h2 id="t-bases" className="mb-3 font-semibold">Bases vigentes</h2>
        {p.vigentes.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nenhuma base publicada ainda. Um administrador deve importar e publicar as bases SINAPI, EMOP-RJ, SICRO, SCO-Rio, SICOR-MG, URBEL-BH, SUDECAP-BH, SIURB-SP ou DER-ES em Importações.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {p.vigentes.map((b) => (
              <li key={`${b.fonte}-${b.uf}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                title={b.numero === 0 ? "Original" : `Retificação ${b.numero}`}>
                <SeloFonte fonte={b.fonte} /> {b.uf} · {b.competencia}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Indicador({ titulo, valor, detalhe, href }: { titulo: string; valor: number; detalhe: string; href?: string }) {
  const corpo = (
    <>
      <p className="text-sm text-slate-500">{titulo}</p>
      <p className="mt-1 text-3xl font-semibold text-marca-900">{valor.toLocaleString("pt-BR")}</p>
      <p className="text-sm text-slate-500">{detalhe}</p>
    </>
  );
  return href
    ? <Link href={href} className="block rounded-xl border border-slate-200 bg-white p-5 hover:border-marca-600">{corpo}</Link>
    : <div className="rounded-xl border border-slate-200 bg-white p-5">{corpo}</div>;
}
