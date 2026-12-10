import { expect, test, type Page } from "@playwright/test";
import { execSync } from "node:child_process";

const ADMIN = "admin.organizacoes@exemplo.com.br";
const SENHA = "SenhaForte2026";
const LEITOR = "leitor.organizacoes@exemplo.com.br";

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test.beforeAll(() => {
  // não esvazia o banco: outros testes (ex.: tema) usam usuários criados antes
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${ADMIN} "Admin Organizações"`, { env: { ...process.env, ADMIN_SENHA: SENHA }, stdio: "inherit" });
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${LEITOR} "Leitor Organizações"`, { env: { ...process.env, ADMIN_SENHA: SENHA, PERMISSOES: "CONSULTA" }, stdio: "inherit" });
});

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible();
}

test("administrador vê a organização, os membros e informa o CNPJ", async ({ page }) => {
  await entrar(page, ADMIN);
  await page.getByRole("link", { name: "Organizações" }).click();
  await expect(page.getByRole("heading", { name: "Organizações", level: 1 })).toBeVisible();
  const org = page.getByRole("region", { name: "Prefeitura Municipal de Macaé" });
  await expect(org.getByRole("row", { name: /Admin Organizações.*Gestor/ })).toBeVisible();
  await expect(org.getByRole("row", { name: /Leitor Organizações.*Membro/ })).toBeVisible();

  // parte do CNPJ em branco ("não informado")
  await org.getByRole("button", { name: "Editar nome e CNPJ" }).click();
  await org.getByLabel(/CNPJ/).fill("");
  await org.getByRole("button", { name: "Salvar organização" }).click();
  await expect(org.getByText("não informado")).toBeVisible();

  await org.getByRole("button", { name: "Editar nome e CNPJ" }).click();
  await org.getByLabel(/CNPJ/).fill("11.111.111/1111-11");
  await org.getByRole("button", { name: "Salvar organização" }).click();
  await expect(org.getByRole("alert")).toContainText("CNPJ inválido");
  await org.getByLabel(/CNPJ/).fill("11222333000181");
  await org.getByRole("button", { name: "Salvar organização" }).click();
  await expect(org.getByText("11.222.333/0001-81")).toBeVisible();
});

test("quem não é administrador não vê nem abre a tela", async ({ page }) => {
  await entrar(page, LEITOR);
  await expect(page.getByRole("link", { name: "Organizações" })).toHaveCount(0);
  await page.goto("/organizacoes");
  await expect(page.getByRole("heading", { name: "Organizações", level: 1 })).toHaveCount(0);
});
