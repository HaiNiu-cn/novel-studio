import { test, expect } from "@playwright/test";

test("login form validates fields and displays API errors accessibly", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "继续写下去。" })).toBeVisible();

  const email = page.getByLabel("邮箱");
  const password = page.getByLabel("密码");
  await expect(email).toHaveAttribute("type", "email");
  await expect(email).toHaveAttribute("required", "");
  await expect(password).toHaveAttribute("minlength", "8");

  await page.route("**/api/auth/login", (route) => route.fulfill({
    status: 401,
    contentType: "application/json",
    body: JSON.stringify({ message: "邮箱或密码错误" }),
  }));

  await email.fill("writer@example.test");
  await password.fill("incorrect-password");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "邮箱或密码错误" })).toHaveText("邮箱或密码错误");
  expect(pageErrors).toEqual([]);
});

test("registration page exposes the required account fields", async ({ page }) => {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "开启你的创作旅程。" })).toBeVisible();
  await expect(page.getByLabel("显示名称")).toBeVisible();
  await expect(page.getByLabel("邮箱")).toHaveAttribute("type", "email");
  await expect(page.getByLabel("密码")).toHaveAttribute("minlength", "8");
  await expect(page.getByRole("button", { name: "创建账号" })).toBeVisible();
});
