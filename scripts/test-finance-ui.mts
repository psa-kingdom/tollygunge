import { expect, type Page } from "@playwright/test";
export async function switchLedgerBook(
  page: Page,
  book: string,
  confirm = true,
) {
  if (
    (await page
      .getByTestId("active-finance-book")
      .getAttribute("data-book")) === book
  )
    return;
  await page
    .getByRole("button", { name: "Switch account", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Switch finance account",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Finance book", { exact: true }).selectOption(book);
  if (confirm) {
    await dialog
      .getByRole("button", {
        name: /^(Confirm switch|Discard changes and switch)$/,
      })
      .click();
    await expect(page.getByTestId("active-finance-book")).toHaveAttribute(
      "data-book",
      book,
    );
  }
}
