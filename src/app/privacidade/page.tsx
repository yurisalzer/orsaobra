import Link from "next/link";
import { destinoContato } from "@/lib/contato/contato";

export const metadata = { title: "Política de Privacidade — Orçamento de Obras" };
// o e-mail de contato vem da configuração do servidor (CONTATO_EMAIL)
export const dynamic = "force-dynamic";

/** Página pública (sem login): exigida pelo Google para o app de backup e linkada no login e no cadastro. */
export default function PaginaPrivacidade() {
  const contato = destinoContato();
  const secoes: { titulo: string; texto: React.ReactNode }[] = [
    { titulo: "Quem somos", texto: "O Orçamento de Obras (orca.yws.eng.br) é um sistema para elaborar orçamentos de obras públicas e privadas." },
    {
      titulo: "Dados que coletamos",
      texto: <>No cadastro: nome, e-mail, CPF, telefone e, quando informado, CNPJ e nome da organização. No uso: os orçamentos, medições e demais registros que você cria, e registros de acesso (data do último acesso e auditoria das alterações).</>,
    },
    {
      titulo: "Para que usamos",
      texto: "Para identificar você, liberar o acesso à sua organização, enviar e-mails do próprio sistema (confirmação de cadastro, liberação de acesso, recuperação de senha) e manter o histórico das alterações. Não vendemos nem compartilhamos seus dados para publicidade.",
    },
    {
      titulo: "Onde ficam",
      texto: "Banco de dados no Neon (PostgreSQL); aplicação na Cloudflare; e-mails enviados pelo Resend; cópias de segurança criptografadas no Google Drive do administrador do sistema.",
    },
    { titulo: "Quem tem acesso", texto: "Os membros da sua organização, conforme as permissões definidas pelo gestor, e o administrador do sistema." },
    {
      titulo: "Seus direitos (LGPD)",
      texto: "Você pode pedir acesso, correção ou exclusão dos seus dados pelo e-mail de contato abaixo.",
    },
    { titulo: "Contato", texto: <a href={`mailto:${contato}`} className="font-medium text-marca-700 underline">{contato}</a> },
  ];
  return (
    <main className="flex flex-1 items-start justify-center px-4 py-8">
      <article className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-medium text-marca-900">Orçamento de Obras</p>
        <h1 className="mb-6 mt-1 text-2xl font-semibold text-marca-900">Política de Privacidade</h1>
        <div className="space-y-5 text-[15px] leading-relaxed text-slate-700">
          {secoes.map((s) => (
            <section key={s.titulo} aria-labelledby={`sec-${s.titulo}`}>
              <h2 id={`sec-${s.titulo}`} className="font-semibold text-marca-900">{s.titulo}</h2>
              <p className="mt-1">{s.texto}</p>
            </section>
          ))}
        </div>
        <p className="mt-8 border-t border-slate-100 pt-4 text-center text-sm text-slate-600">
          <Link href="/login" className="font-medium text-marca-700 underline">Ir para o login</Link>
        </p>
      </article>
    </main>
  );
}
