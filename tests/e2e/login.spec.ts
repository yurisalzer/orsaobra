import { expect, test } from "@playwright/test";
import { execSync } from "node:child_process";

const EMAIL = "admin.e2e@exemplo.com.br";
const SENHA = "SenhaForte2026";

test.beforeAll(() => {
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${EMAIL} "Admin E2E"`, {
    env: { ...process.env, ADMIN_SENHA: SENHA },
    stdio: "inherit",
  });
});

test("sem sessão, redireciona para o login", async ({ page }) => {
  await page.goto("/orcamentos");
  await expect(page).toHaveURL(/\/login$/);
});

test("política de privacidade é pública e tem link no login e no cadastro", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Política de Privacidade" }).click();
  await expect(page).toHaveURL(/\/privacidade$/);
  await expect(page.getByRole("heading", { name: "Política de Privacidade" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Seus direitos (LGPD)" })).toBeVisible();
  await expect(page.locator("main a[href^='mailto:']")).toHaveAttribute("href", "mailto:contato@yws.eng.br");
  await page.goto("/cadastro");
  await expect(page.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/privacidade");
});

test("cookie forjado não dá acesso", async ({ page, context }) => {
  await context.addCookies([{ name: "sessao", value: "forjado", url: "http://localhost:3100" }]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("senha errada mostra erro", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(EMAIL);
  await page.getByLabel("Senha").fill("errada12345");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("E-mail ou senha inválidos.");
});

test("login, tela inicial e saída", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(EMAIL);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Menu principal" });
  // a marca "Orçamento de Obras" fica no topo do menu lateral, sem ser link (o "Início" leva à página inicial)
  await expect(page.getByRole("link", { name: "Orçamento de Obras" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Início" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("banner")).toContainText("Admin E2E");
  await expect(page.getByRole("banner")).toContainText("Administrador");
  await expect(menu.getByRole("link", { name: "Importações" })).toBeVisible();
  const cadastros = menu.getByRole("group", { name: "Cadastros" });
  await expect(cadastros).toContainText("Usuários e Permissões");
  await expect(cadastros).toContainText("Empresas");
  await expect(cadastros).toContainText("Setores");
  await expect(cadastros).not.toContainText("Contato");
  await expect(menu.getByRole("group", { name: "Principal" }).getByRole("link", { name: "BDIs" })).toBeVisible();
  // indicadores, trabalhos recentes, atalhos e bases vigentes
  await expect(page.getByRole("heading", { name: "Continue de onde parou" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bases vigentes" })).toBeVisible();
  // busca rápida no topo leva à consulta de preços
  await page.getByLabel("Pesquisa rápida de insumo ou composição").fill("cimento");
  await page.getByRole("button", { name: "Pesquisar" }).click();
  await expect(page).toHaveURL(/\/consulta\?q=cimento/);
  await expect(page.getByLabel("Buscar", { exact: true })).toHaveValue("cimento");
  await page.goto("/");
  const cookie = (await page.context().cookies()).find((c) => c.name === "sessao");
  expect(cookie?.httpOnly).toBe(true);
  await page.screenshot({ path: "test-results/tela-inicial.png", fullPage: true });
  await menu.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
