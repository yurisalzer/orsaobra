import { expect, test, type Page } from "@playwright/test";
import { execSync } from "node:child_process";

const ADMIN = "admin.cadastro@exemplo.com.br";
const SENHA_ADMIN = "SenhaForte2026";
const NOVO = "maria.souza@exemplo.com.br";
const SENHA = "MinhaSenha2026";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const GESTOR = "gestora.cadastro@exemplo.com.br";
const PEDRO = "pedro.lima@exemplo.com.br";
const MACAE = "a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60";
const sql = (comando: string) => execSync(`npx dotenv -e .env.test -- tsx tests/e2e/sql-teste.ts`, { input: comando, stdio: ["pipe", "inherit", "inherit"] });

const ultimoEmail = (para: string, motivo: string) =>
  execSync(`npx dotenv -e .env.test -- tsx tests/e2e/ler-email.ts ${para} ${motivo}`).toString();

test.beforeAll(() => {
  execSync("npx dotenv -e .env.test -- tsx tests/e2e/preparar-banco.ts", { stdio: "inherit" });
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${ADMIN} "Admin Cadastro"`, { env: { ...process.env, ADMIN_SENHA: SENHA_ADMIN }, stdio: "inherit" });
});

async function tentarEntrar(page: Page, email: string, senha: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
}

test("cadastro pela tela de login, confirmação por e-mail e liberação pelo administrador", async ({ page, browser }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Criar conta" }).click();
  await expect(page.getByRole("heading", { name: "Criar conta" })).toBeVisible();

  await page.getByLabel("Nome completo").fill("Maria Souza");
  await page.getByLabel("E-mail").fill(NOVO);
  await page.getByLabel("CPF").fill("52998224724"); // dígito errado
  await page.getByLabel(/^Senha/).fill(SENHA);
  await page.getByLabel("Confirme a senha").fill(SENHA);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(/CPF inválido/);
  // os campos continuam preenchidos; a máscara formata o CPF
  await expect(page.getByLabel("Nome completo")).toHaveValue("Maria Souza");
  await page.getByLabel("CPF").fill("52998224725");
  await expect(page.getByLabel("CPF")).toHaveValue("529.982.247-25");
  await page.getByLabel(/^Telefone/).fill("21987654321");
  await expect(page.getByLabel(/^Telefone/)).toHaveValue("(21) 98765-4321");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("Cadastro recebido");
  await expect(page.locator("main").getByRole("status")).toContainText(NOVO);

  // antes de confirmar o e-mail: não entra, e a tela oferece reenviar
  await tentarEntrar(page, NOVO, SENHA);
  await expect(page.locator("form").getByRole("alert")).toContainText("Confirme o seu e-mail");
  await expect(page.getByRole("link", { name: "Reenviar o e-mail de confirmação" })).toBeVisible();

  // abre o link do e-mail
  const link = /https?:\/\/\S+\/cadastro\/confirmar\?token=[\w-]+/.exec(ultimoEmail(NOVO, "CONFIRMACAO"))![0];
  await page.goto(new URL(link).pathname + new URL(link).search);
  await expect(page.locator("main").getByRole("status")).toContainText("E-mail confirmado");

  // confirmado, mas ainda sem liberação
  await tentarEntrar(page, NOVO, SENHA);
  await expect(page.locator("form").getByRole("alert")).toContainText("aguarda a liberação do acesso pelo administrador");
  expect(ultimoEmail(ADMIN, "NOVO_CADASTRO")).toContain("Maria Souza");

  // o administrador libera
  const ctx = await browser.newContext();
  const adm = await ctx.newPage();
  adm.on("dialog", (d) => d.accept());
  await tentarEntrar(adm, ADMIN, SENHA_ADMIN);
  await expect(adm.getByRole("heading", { name: /^Olá, / })).toBeVisible();
  await adm.goto("/usuarios");
  await expect(adm.getByText("1 cadastro aguarda a liberação")).toBeVisible();
  await expect(adm.getByText("CPF 529.982.247-25 · Tel. (21) 98765-4321")).toBeVisible();
  await adm.getByLabel("Permissões iniciais — Maria Souza").selectOption("Leitor");
  await adm.getByRole("button", { name: "Liberar Maria Souza" }).click();
  await expect(adm.getByRole("status").filter({ hasText: "liberado" })).toBeVisible();
  await expect(adm.getByText("Acesso liberado — Orçamento de Obras")).toBeVisible(); // caixa de saída
  await ctx.close();

  await tentarEntrar(page, NOVO, SENHA);
  await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible();
  const menu = page.getByRole("navigation");
  await expect(menu.getByRole("link", { name: "Consulta" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Importações" })).toHaveAttribute("aria-disabled", "true"); // visível, mas só para administradores
  await expect(menu.getByRole("button", { name: "Sair" })).toBeVisible();
  // cadastro sem CNPJ: usuário individual, num espaço só dele
  await expect(page.getByText("Espaço individual — Maria Souza")).toBeVisible();
  await expect(menu.getByRole("link", { name: "Pedidos de acesso" })).toHaveCount(0);
});

test("cadastro com o CNPJ de uma organização existente: o gestor dela aprova o acesso", async ({ page, browser }) => {
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${GESTOR} "Gestora Cadastro"`, { env: { ...process.env, ADMIN_SENHA: SENHA_ADMIN, PERMISSOES: "CONSULTA" }, stdio: "inherit" });
  sql(`UPDATE organizacao SET cnpj = '11222333000181' WHERE id = '${MACAE}';
       UPDATE organizacao_membro SET gestor = true WHERE organizacao_id = '${MACAE}' AND usuario_id = (SELECT id FROM usuario WHERE email = '${GESTOR}')`);

  await page.goto("/cadastro");
  await page.getByLabel("Nome completo").fill("Pedro Lima");
  await page.getByLabel("E-mail").fill(PEDRO);
  await page.getByLabel("CPF").fill("08301661305");
  await page.getByLabel(/^CNPJ da organização/).fill("11222333000181");
  await expect(page.getByLabel(/^CNPJ da organização/)).toHaveValue("11.222.333/0001-81");
  await expect(page.getByLabel(/^Nome da organização/)).toHaveAttribute("required", ""); // o nome vai junto com o CNPJ
  await page.getByLabel(/^Nome da organização/).fill("Prefeitura de Macaé");
  await page.getByLabel(/^Senha/).fill(SENHA);
  await page.getByLabel("Confirme a senha").fill(SENHA);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("Cadastro recebido");

  const link = /https?:\/\/\S+\/cadastro\/confirmar\?token=[\w-]+/.exec(ultimoEmail(PEDRO, "CONFIRMACAO"))![0];
  await page.goto(new URL(link).pathname + new URL(link).search);
  await expect(page.locator("main").getByRole("status")).toContainText("E-mail confirmado");
  await tentarEntrar(page, PEDRO, SENHA);
  await expect(page.locator("form").getByRole("alert")).toContainText("aguarda a aprovação do gestor da organização");
  expect(ultimoEmail(GESTOR, "PEDIDO_ACESSO")).toContain("Pedro Lima");

  // a gestora aprova em "Pedidos de acesso", com as permissões iniciais

  const ctx = await browser.newContext();
  const g = await ctx.newPage();
  g.on("dialog", (d) => d.accept());
  await tentarEntrar(g, GESTOR, SENHA_ADMIN);
  await expect(g.getByRole("heading", { name: /^Olá, / })).toBeVisible();
  await g.getByRole("navigation").getByRole("link", { name: "Pedidos de acesso" }).click();
  await expect(g.getByRole("row", { name: /Pedro Lima.*Prefeitura Municipal de Macaé/ })).toBeVisible();
  await g.getByLabel("Permissões iniciais — Pedro Lima").selectOption("Leitor");
  await g.getByRole("button", { name: "Aprovar Pedro Lima" }).click();
  await expect(g.getByRole("status").filter({ hasText: "aprovado" })).toBeVisible();
  await expect(g.getByText("Nenhum pedido de acesso aguardando decisão.")).toBeVisible();

  // a gestora administra os membros da organização em "Usuários e Permissões"
  await g.getByRole("navigation").getByRole("link", { name: "Usuários e Permissões" }).click();
  await expect(g.getByLabel("Consulta de preços — Pedro Lima")).toBeChecked();
  await expect(g.getByLabel("Editar orçamentos — Pedro Lima")).not.toBeChecked();
  await g.getByLabel("Editar orçamentos — Pedro Lima").check();
  await expect(g.getByText("Salvando…")).toHaveCount(0);
  await g.reload();
  await expect(g.getByLabel("Editar orçamentos — Pedro Lima")).toBeChecked();
  // só o administrador do sistema ativa contas ou marca administradores
  await expect(g.getByLabel("Ativo — Pedro Lima")).toHaveCount(0);
  await expect(g.getByLabel("Administrador do sistema — Pedro Lima")).toHaveCount(0);
  // a gestora não pode sair da função sem passá-la adiante
  sql(`UPDATE organizacao_membro SET gestor = false WHERE organizacao_id = '${MACAE}' AND usuario_id <> (SELECT id FROM usuario WHERE email = '${GESTOR}')`);
  await g.getByLabel("Gestor — Gestora Cadastro").click();
  await expect(g.locator("main").getByRole("alert")).toContainText("ao menos um gestor");
  await g.reload();
  await expect(g.getByLabel("Gestor — Gestora Cadastro")).toBeChecked();
  // passa a função a Pedro e então pode deixá-la
  await g.getByLabel("Gestor — Pedro Lima").check();
  await expect(g.getByText("Salvando…")).toHaveCount(0);
  await g.getByLabel("Gestor — Gestora Cadastro").uncheck();
  await expect(g.getByText("Salvando…")).toHaveCount(0);
  await g.reload();
  await expect(g.getByText(/Esta página é do gestor da organização/)).toBeVisible();
  await ctx.close();

  await tentarEntrar(page, PEDRO, SENHA);
  await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible();
  await expect(page.getByText("Prefeitura Municipal de Macaé")).toBeVisible(); // organização ativa no topo
  sql(`UPDATE organizacao SET cnpj = NULL WHERE id = '${MACAE}'`);
});

test("reenviar confirmação responde sem revelar se o e-mail existe", async ({ page }) => {
  await page.goto("/cadastro/reenviar");
  await page.getByLabel("E-mail").fill("nao.existe@exemplo.com.br");
  await page.getByRole("button", { name: "Reenviar e-mail" }).click();
  await expect(page.locator("main").getByRole("status")).toContainText("Se houver um cadastro aguardando confirmação");
});
