import { expect, test, type Page } from "@playwright/test";
import { execSync } from "node:child_process";

const ADMIN = "admin.organizacoes@exemplo.com.br";
const SENHA = "SenhaForte2026";
const LEITOR = "leitor.organizacoes@exemplo.com.br";
// segunda organização (etapa 2: isolamento); apagada no fim para não afetar os outros testes
const OUTRA = "e5a1d0c2-7b3f-4e9a-8c1d-0f2e3a4b5c6d";
const sql = (comando: string) => execSync(`npx dotenv -e .env.test -- tsx tests/e2e/sql-teste.ts`, { input: comando, stdio: ["pipe", "inherit", "inherit"] });

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test.beforeAll(() => {
  // não esvazia o banco: outros testes (ex.: tema) usam usuários criados antes
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${ADMIN} "Admin Organizações"`, { env: { ...process.env, ADMIN_SENHA: SENHA }, stdio: "inherit" });
  execSync(`npx dotenv -e .env.test -- tsx scripts/criar-admin.ts ${LEITOR} "Leitor Organizações"`, { env: { ...process.env, ADMIN_SENHA: SENHA, PERMISSOES: "CONSULTA" }, stdio: "inherit" });
  sql(`DELETE FROM obra WHERE organizacao_id = '${OUTRA}'; DELETE FROM organizacao WHERE id = '${OUTRA}';
       INSERT INTO organizacao (id, nome) VALUES ('${OUTRA}', 'Prefeitura Zeta (teste)');
       INSERT INTO obra (nome, organizacao_id) VALUES ('Obra exclusiva da Zeta', '${OUTRA}');`);
});

test.afterAll(() => {
  sql(`DELETE FROM obra WHERE organizacao_id = '${OUTRA}'; DELETE FROM organizacao WHERE id = '${OUTRA}';`);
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

test("administrador geral troca a organização ativa e só vê os dados dela", async ({ page }) => {
  await entrar(page, ADMIN);
  const seletor = page.getByRole("combobox", { name: "Organização" });
  await expect(seletor).toHaveValue("a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60"); // começa na organização de que é membro
  await page.goto("/orcamentos");
  await expect(page.getByRole("heading", { name: "Obras e orçamentos" })).toBeVisible();
  await expect(page.getByText("Obra exclusiva da Zeta")).toHaveCount(0);

  await seletor.selectOption({ label: "Prefeitura Zeta (teste)" });
  await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible(); // a troca volta ao início
  await expect(page.getByRole("combobox", { name: "Organização" })).toHaveValue(OUTRA);
  await page.goto("/orcamentos");
  await expect(page.getByText("Obra exclusiva da Zeta")).toBeVisible();

  await page.getByRole("combobox", { name: "Organização" }).selectOption({ label: "Prefeitura Municipal de Macaé" });
  await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible();
  await page.goto("/orcamentos");
  await expect(page.getByRole("heading", { name: "Obras e orçamentos" })).toBeVisible();
  await expect(page.getByText("Obra exclusiva da Zeta")).toHaveCount(0);
});

test("membro de uma só organização não vê o seletor", async ({ page }) => {
  await entrar(page, LEITOR);
  await expect(page.getByRole("combobox", { name: "Organização" })).toHaveCount(0);
});
