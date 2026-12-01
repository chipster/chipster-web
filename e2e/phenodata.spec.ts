import { Locator, Page } from "@playwright/test";

import { expect, fillWhenRendered, test, waitForDevCheck } from "./fixtures";
import {
  Api,
  createDataset,
  createJob,
  datasetNode,
  getPhenodataContent,
  getPhenodataRows,
  openSession,
  TEST_JOB,
  updateDataset,
  visualizationTab,
} from "./session-api";

/*
 * The phenodata editor: a Handsontable table of the phenodata.tsv of the selected
 * dataset. Each edit is saved to the dataset on the server, and the table follows
 * the changes that others make to it. Headers as text, where an added column
 * goes, removing a column with its values, undo and Reset's "Delete columns" are
 * tested in escape-user-text.spec.ts.
 */

const EXPR = "identifier\tchip.a\tchip.b\ng1\t1\t2\ng2\t3\t4\n";

const PHENODATA = "sample\toriginal_name\tgroup\tdescription\nchip.a\ta.cel\t\tfirst\nchip.b\tb.cel\t\tsecond\n";

async function openPhenodata(page: Page, api: Api, sessionId: string, phenodata: string): Promise<[string, Locator]> {
  const datasetId = await createDataset(
    api,
    sessionId,
    { name: "expr.tsv", x: 100, y: 100, metadataFiles: [{ name: "phenodata.tsv", content: phenodata }] },
    EXPR,
  );
  await openSession(page, sessionId, datasetId);
  await datasetNode(page, datasetId).click();
  await visualizationTab(page, "Phenodata").click();
  const table = page.locator("ch-phenodata-visualization");
  await expect(rows(table).first()).toBeVisible();
  return [datasetId, table];
}

function rows(table: Locator): Locator {
  return table.locator(".ht_master tbody tr");
}

function cell(table: Locator, row: number, col: number): Locator {
  return rows(table).nth(row).locator("td").nth(col);
}

async function expectTable(table: Locator, expected: string[][]) {
  await expect(rows(table)).toHaveCount(expected.length);
  for (const [i, row] of expected.entries()) {
    await expect(rows(table).nth(i).locator("td")).toHaveText(row);
  }
}

test("phenodata cell edits are saved to the dataset", async ({ page, api, sessionId }) => {
  const [datasetId, table] = await openPhenodata(page, api, sessionId, PHENODATA);

  // typing in a selected cell replaces its value, Enter saves it and moves down
  await cell(table, 0, 2).click();
  await page.keyboard.type("ctrl");
  await page.keyboard.press("Enter");
  await page.keyboard.type("treated");
  await page.keyboard.press("Enter");

  // an existing value is replaced too. The editor stays open past the second
  // after the last edit when the component would rebuild the table if it took
  // the events of its own saves above for someone else's change
  await cell(table, 1, 3).dblclick();
  await page.waitForTimeout(1500);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("changed");
  await page.keyboard.press("Enter");

  await expect
    .poll(async () => getPhenodataRows(api, sessionId, datasetId))
    .toEqual([
      ["sample", "original_name", "group", "description"],
      ["chip.a", "a.cel", "ctrl", "first"],
      ["chip.b", "b.cel", "treated", "changed"],
    ]);
  await expect(table.getByText("Group column contains empty values")).toBeHidden();
  await waitForDevCheck(page);
});

test("a cell that starts with a quote is saved quoted and doesn't take the rows after it", async ({
  page,
  api,
  sessionId,
}) => {
  const [datasetId, table] = await openPhenodata(page, api, sessionId, PHENODATA);

  await cell(table, 0, 3).click();
  await page.keyboard.type('"x');
  await page.keyboard.press("Enter");

  const expected = [
    ["sample", "original_name", "group", "description"],
    ["chip.a", "a.cel", "", '"x'],
    ["chip.b", "b.cel", "", "second"],
  ];
  await expect.poll(async () => getPhenodataRows(api, sessionId, datasetId)).toEqual(expected);
  // quoted for the R tools too, which would read the raw "x like the app did
  expect(await getPhenodataContent(api, sessionId, datasetId)).toBe(
    'sample\toriginal_name\tgroup\tdescription\nchip.a\ta.cel\t\t"""x"\nchip.b\tb.cel\t\tsecond\n',
  );
  // the groups of both rows are still empty
  await expect(table.getByText("Group column contains empty values")).toBeVisible();

  // a rebuild of the table reads the saved phenodata back as it was
  await visualizationTab(page, "Details").click();
  await visualizationTab(page, "Phenodata").click();
  await expectTable(table, expected.slice(1));
  await waitForDevCheck(page);
});

test("phenodata reset clears the values and resets to the phenodata of when the view was opened", async ({
  page,
  api,
  sessionId,
}) => {
  const filled = "sample\toriginal_name\tgroup\tdescription\nchip.a\ta.cel\t1\tfirst\nchip.b\tb.cel\t2\tsecond\n";
  const [datasetId, table] = await openPhenodata(page, api, sessionId, filled);
  const modal = page.locator(".modal-content");

  // nothing has changed yet, so there's nothing to reset to
  await table.getByRole("button", { name: "Reset" }).click();
  await expect(modal.getByRole("button", { name: "Reset to previous" })).toBeDisabled();
  await expect(modal.getByRole("button", { name: "Delete columns" })).toBeEnabled();

  // clear the values of the editable columns, the columns stay
  await modal.getByRole("button", { name: "Clear values" }).click();
  await expect
    .poll(async () => getPhenodataRows(api, sessionId, datasetId))
    .toEqual([
      ["sample", "original_name", "group", "description"],
      ["chip.a", "a.cel", "", ""],
      ["chip.b", "b.cel", "", ""],
    ]);
  await expectTable(table, [
    ["chip.a", "a.cel", "", ""],
    ["chip.b", "b.cel", "", ""],
  ]);
  await expect(table.getByText("Group column contains empty values")).toBeVisible();

  // no values left to clear, but now there's a change to undo
  await table.getByRole("button", { name: "Reset" }).click();
  await expect(modal.getByRole("button", { name: "Clear values" })).toBeDisabled();
  await modal.getByRole("button", { name: "Reset to previous" }).click();
  await expect
    .poll(async () => getPhenodataRows(api, sessionId, datasetId))
    .toEqual([
      ["sample", "original_name", "group", "description"],
      ["chip.a", "a.cel", "1", "first"],
      ["chip.b", "b.cel", "2", "second"],
    ]);
  await expectTable(table, [
    ["chip.a", "a.cel", "1", "first"],
    ["chip.b", "b.cel", "2", "second"],
  ]);
  await expect(table.getByText("Group column contains empty values")).toBeHidden();
  await waitForDevCheck(page);
});

test("the phenodata table follows a change that someone else makes", async ({ page, api, sessionId }) => {
  const [datasetId, table] = await openPhenodata(page, api, sessionId, PHENODATA);
  await expect(table.getByText("Group column contains empty values")).toBeVisible();

  // like another browser with the same session open
  const changed =
    "sample\toriginal_name\tgroup\tdescription\textra\nchip.a\ta.cel\t1\tfirst\tx\nchip.b\tb.cel\t2\tsecond\ty\n";
  await updateDataset(api, sessionId, datasetId, {
    metadataFiles: [{ name: "phenodata.tsv", content: changed }],
  });

  await expect(table.locator(".ht_clone_top thead th")).toHaveText([
    "sample",
    "original_name",
    "group",
    "description",
    "extra",
  ]);
  await expectTable(table, [
    ["chip.a", "a.cel", "1", "first", "x"],
    ["chip.b", "b.cel", "2", "second", "y"],
  ]);
  await expect(table.getByText("Group column contains empty values")).toBeHidden();
  await waitForDevCheck(page);
});

test("sample and original_name can't be edited or removed, and a missing group column is shown", async ({
  page,
  api,
  sessionId,
}) => {
  const phenodata = "sample\toriginal_name\tdescription\nchip.a\ta.cel\tfirst\nchip.b\tb.cel\tsecond\n";
  const [datasetId, table] = await openPhenodata(page, api, sessionId, phenodata);
  await expect(table.getByText("Group column is missing")).toBeVisible();
  await expect(table.getByText("Group column contains empty values")).toBeHidden();

  // only the editable column has the remove button
  const headers = table.locator(".ht_clone_top thead th");
  await expect(headers).toHaveText(["sample", "original_name", "description"]);
  await expect(headers.filter({ hasText: "description" }).locator("#phenodata-header-button")).toHaveCount(1);
  await expect(headers.locator("#phenodata-header-button")).toHaveCount(1);

  // typing in the read-only cells does nothing, Delete neither
  await cell(table, 0, 0).dblclick();
  await page.keyboard.type("x");
  await page.keyboard.press("Enter");
  await cell(table, 1, 1).click();
  await page.keyboard.press("Delete");
  // an edit after them, to know when they would have been saved too
  await cell(table, 0, 2).click();
  await page.keyboard.type("changed");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => getPhenodataRows(api, sessionId, datasetId))
    .toEqual([
      ["sample", "original_name", "description"],
      ["chip.a", "a.cel", "changed"],
      ["chip.b", "b.cel", "second"],
    ]);
  await expectTable(table, [
    ["chip.a", "a.cel", "changed"],
    ["chip.b", "b.cel", "second"],
  ]);

  // a group column without values is an empty one
  await table.getByRole("button", { name: "Add column" }).click();
  await fillWhenRendered(page.locator(".modal-content input"), "group");
  await page.locator(".modal-content").getByRole("button", { name: "Add" }).click();
  await expect(table.getByText("Group column contains empty values")).toBeVisible();
  await expect(table.getByText("Group column is missing")).toBeHidden();
  await waitForDevCheck(page);
});

test("the phenodata view shows the phenodata of an ancestor, or that there is none", async ({
  page,
  api,
  sessionId,
}) => {
  const parentId = await createDataset(
    api,
    sessionId,
    { name: "expr.tsv", x: 100, y: 100, metadataFiles: [{ name: "phenodata.tsv", content: PHENODATA }] },
    EXPR,
  );
  const jobId = await createJob(api, sessionId, {
    ...TEST_JOB,
    state: "COMPLETED",
    inputs: [{ inputId: "input0", displayName: "expr.tsv", datasetId: parentId }],
  });
  // a file made from expr.tsv, without phenodata of its own
  const childId = await createDataset(api, sessionId, { name: "filtered.tsv", x: 100, y: 200, sourceJob: jobId }, EXPR);
  // an expression file that has no phenodata, nor ancestors
  const otherId = await createDataset(api, sessionId, { name: "other.tsv", x: 300, y: 100 }, EXPR);
  const view = page.locator("ch-phenodata-visualization");

  // selecting another file leaves the phenodata tab, so it's opened again for each
  await openSession(page, sessionId, childId);
  await datasetNode(page, childId).click();
  await visualizationTab(page, "Phenodata").click();
  await expect(view.getByText("Using phenodata of")).toBeVisible();
  await expect(view.locator("i").filter({ hasText: "expr.tsv" })).toBeVisible();
  // shown, not edited here
  await expect(view.locator(".htCore")).toHaveCount(0);
  await expect(view.getByRole("button", { name: "Add column" })).toBeHidden();

  await datasetNode(page, otherId).click();
  await visualizationTab(page, "Phenodata").click();
  await expect(view.getByText("No phenodata available")).toBeVisible();
  await expect(view.locator(".htCore")).toHaveCount(0);

  // the parent itself has the table
  await datasetNode(page, parentId).click();
  await visualizationTab(page, "Phenodata").click();
  await expectTable(view, [
    ["chip.a", "a.cel", "", "first"],
    ["chip.b", "b.cel", "", "second"],
  ]);
  await expect(view.getByText("Using phenodata of")).toBeHidden();
  await waitForDevCheck(page);
});
