import Link from "next/link";
import { Archivo, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { FormLogin } from "./FormLogin";

const titulo = Archivo({ subsets: ["latin"], weight: ["700", "800"], variable: "--fonte-titulo", display: "swap" });
const texto = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--fonte-texto", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--fonte-mono", display: "swap" });

const FUNCOES = [
  { titulo: "Consulta de preços", texto: "Insumos e composições, com e sem desoneração, e histórico por competência." },
  { titulo: "Orçamentos e revisões", texto: "Etapas, memória de cálculo, BDI e comparação entre revisões." },
  { titulo: "Composições próprias", texto: "Insumos e serviços da sua equipe, com cotações registradas." },
  { titulo: "Cronograma e curva ABC", texto: "Físico-financeiro e itens de maior peso, de serviços e de insumos." },
  { titulo: "Contratos e medições", texto: "Planilha contratual, medições com memória e desembolso." },
  { titulo: "Relatórios PDF e Excel", texto: "Do orçamento sintético ao boletim de medição, com cabeçalho do órgão e assinaturas." },
];

const FONTES = [
  { nome: "SINAPI", cor: "bg-[#dbeafe] text-[#1e40af]" }, { nome: "EMOP-RJ", cor: "bg-[#d1fae5] text-[#065f46]" },
  { nome: "SICRO", cor: "bg-[#fef3c7] text-[#92400e]" }, { nome: "SCO-Rio", cor: "bg-[#fce7f3] text-[#9d174d]" },
  { nome: "SICOR-MG", cor: "bg-[#ccfbf1] text-[#115e59]" }, { nome: "URBEL-BH", cor: "bg-[#ffedd5] text-[#c2410c]" }, { nome: "SUDECAP-BH", cor: "bg-[#fef9c3] text-[#854d0e]" },
  { nome: "SIURB-SP", cor: "bg-[#e0e7ff] text-[#3730a3]" }, { nome: "DER-ES", cor: "bg-[#ecfccb] text-[#3f6212]" },
];

export default function PaginaLogin() {
  return (
    <main className={`tela-login ${titulo.variable} ${texto.variable} ${mono.variable} grid flex-1 lg:grid-cols-[1fr_520px]`}>
      {/* painel azul: apresentação e funções */}
      <section className="login-grade flex flex-col px-6 sm:px-12 xl:px-[72px]" aria-label="Apresentação">
        <div className="flex h-[78px] flex-none items-center border-b border-white/10">
          <span className="flex items-center gap-3 text-[19px] font-bold tracking-tight login-titulo">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-sm bg-[#f5a524] text-[#0f2f55]" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6" /></svg>
            </span>
            Orçamento de Obras
          </span>
        </div>
        <div className="py-10 lg:py-16">
          <p className="login-mono text-xs font-medium tracking-[0.3em] text-[#f5a524]">ORÇAR · CONTRATAR · MEDIR</p>
          <h1 className="login-titulo mt-4 max-w-3xl text-[34px] font-extrabold leading-[1.05] tracking-tight sm:text-[44px] xl:text-[52px]">
            Orçamentos de obras públicas com bases oficiais, do edital ao boletim de medição.
          </h1>
          <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-[#c8d3e3]">
            Preços de 9 fontes de referência, composições analíticas, BDI, cronograma e relatórios prontos — com a origem de cada preço registrada.
          </p>
          <ul className="mt-10 grid max-w-3xl gap-x-7 gap-y-4 sm:grid-cols-2">
            {FUNCOES.map((f, i) => (
              <li key={f.titulo} className="flex gap-3.5">
                <span className="login-mono text-[#f5a524]" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <p className="font-semibold">{f.titulo}</p>
                  <p className="mt-0.5 text-sm text-[#aebcd0]">{f.texto}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <ul className="mt-auto flex flex-wrap gap-2 border-t border-white/10 py-5" aria-label="Bases de referência">
          {FONTES.map((f) => <li key={f.nome} className={`rounded-[3px] px-2 py-0.5 text-[11px] font-semibold ${f.cor}`}>{f.nome}</li>)}
        </ul>
      </section>

      {/* acesso */}
      <section className="login-acesso flex flex-col justify-center px-6 py-12 sm:px-16" aria-labelledby="titulo-acesso">
        <div className="mx-auto w-full max-w-sm lg:max-w-none">
          <p className="login-mono text-xs tracking-[0.2em] login-suave">ACESSO</p>
          <h2 id="titulo-acesso" className="login-titulo mt-2 text-[32px] font-extrabold tracking-tight">Entrar</h2>
          <p className="mb-2 text-[15px] login-suave">Use o e-mail e a senha cadastrados.</p>
          <FormLogin />
          <p className="login-linha mt-6 border-t pt-5 text-center text-sm login-suave">
            Ainda não tem acesso? <Link href="/cadastro" className="login-link font-semibold underline">Criar conta</Link>
          </p>
          <p className="mt-14 text-center text-xs login-suave">Desenvolvido por: Yuri Salzer · © 2026 - Todos os direitos reservados.</p>
          <p className="mt-2 text-center text-xs login-suave"><Link href="/privacidade" className="login-link underline">Política de Privacidade</Link></p>
        </div>
      </section>
    </main>
  );
}
