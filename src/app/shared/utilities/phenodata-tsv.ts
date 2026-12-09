/*
 * The phenodata.tsv format that the phenodata editor writes and reads. Plain
 * functions without imports, so that the e2e tests can read the phenodata like
 * the app does.
 */

/**
 * The phenodata.tsv content of the rows, the headers first, with a final newline.
 * An empty cell (also null or undefined) is an empty string.
 *
 * A cell that contains a double quote, a #, a tab or a line break is put in
 * double quotes, and its double quotes are doubled. Otherwise the readers would
 * take the quote as the start of a quoted field that runs to the next quote, over
 * the following cells and rows: parsePhenodata() here (a double quote at the start
 * of a cell), read.delim() and read.table() in the tools (a double quote anywhere).
 * read.table() also cuts a cell at a # that isn't in quotes.
 *
 * A single quote isn't quoted, although read.table() with its default quote
 * argument takes it as a quote character too: several tools read the phenodata
 * with quote = "" (e.g. merge-pheno-and-data.R), which keeps the double quotes in
 * the cell as text. A cell like "patient's" would get literal quotes in their
 * outputs, whereas the apostrophe itself passes through them unchanged. The
 * quoted cells do reach those tools with their quotes, which is the lesser harm:
 * a raw quote or # would break the default readers.
 */
export function formatPhenodata(rows: (string | null | undefined)[][]): string {
  const formatCell = (cell: string | null | undefined) => {
    const value = cell ?? "";
    return /["#\t\n\r]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
  };
  return rows.map((row) => row.map(formatCell).join("\t")).join("\n") + "\n";
}

/**
 * The rows of a phenodata.tsv content, split into cells. A final line break
 * doesn't start a row, and an empty content has no rows.
 *
 * The content is unquoted only when it is in the format of formatPhenodata():
 * every cell with a double quote or a # is a quoted field. Otherwise the quotes
 * are text. That is how the tools write the phenodata: they read it with
 * read.table(), which unquotes the cells, and write their output phenodata with
 * write.table(quote = FALSE). (comp's PhenodataUtils.processPhenodata() passes
 * the output through as text, only escaping tabs and line breaks.) So a cell that
 * the app had quoted starts with a raw quote again, and reading it as a quoted
 * field would swallow the following cells and rows. Two raw quotes may still
 * look like a quoted field over the rows between them, e.g. a cell "x and a
 * later cell 5", so a quoted field over line breaks is read as text when that
 * gives every row the columns of the headers. The content of a program that
 * quotes like formatPhenodata() but leaves a # or a quote unquoted is read as
 * text too.
 */
export function parsePhenodata(content: string): string[][] {
  const quoted = parseQuoted(content);
  if (quoted == null) {
    return parseRaw(content);
  }
  if (quoted.some((row) => row.some((cell) => /[\n\r]/.test(cell)))) {
    // a quoted field over line breaks: raw quotes that happen to pair across
    // rows, if the raw rows have the columns of the headers
    const raw = parseRaw(content);
    if (raw.every((row) => row.length === raw[0].length)) {
      return raw;
    }
  }
  return quoted;
}

/**
 * The rows of a content in the format of formatPhenodata(), null if it isn't in
 * that format.
 */
function parseQuoted(content: string): string[][] | null {
  // a quoted field with its quotes doubled, or an unquoted cell up to a tab, a
  // line break, a quote or a #
  const cell = /"((?:[^"]|"")*)"|[^\t\r\n"#]*/y;
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < content.length) {
    cell.lastIndex = i;
    const match = cell.exec(content);
    row.push(match[1] != null ? match[1].replace(/""/g, '"') : match[0]);
    i = cell.lastIndex;
    if (i >= content.length) {
      rows.push(row);
    } else if (content[i] === "\t") {
      i++;
      if (i >= content.length) {
        // an empty last cell without a final line break
        row.push("");
        rows.push(row);
      }
    } else if (content[i] === "\n" || content[i] === "\r") {
      i += content[i] === "\r" && content[i + 1] === "\n" ? 2 : 1;
      rows.push(row);
      row = [];
    } else {
      // a quote or a # in an unquoted cell, or text after a closing quote
      return null;
    }
  }
  return rows;
}

/**
 * The rows of a content with the quotes as text.
 */
function parseRaw(content: string): string[][] {
  const lines = content.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === "") {
    // a final line break doesn't start a row, and an empty content has no rows
    lines.pop();
  }
  return lines.map((line) => line.split("\t"));
}
