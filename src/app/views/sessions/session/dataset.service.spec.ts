import { Dataset } from "chipster-js-common";
import { describe, expect, it } from "vitest";
import { DatasetService } from "./dataset.service";

/*
 * The checks behind the warnings of the phenodata editor, and the format that it
 * saves the phenodata in, see formatPhenodata().
 */
describe("DatasetService", () => {
  const service = new DatasetService();

  function withPhenodata(content: string): Dataset {
    return { metadataFiles: [{ name: "phenodata.tsv", content }] } as Dataset;
  }

  const noPhenodata = { metadataFiles: [] } as unknown as Dataset;

  describe("hasGroupColumn", () => {
    it("should find the group column anywhere in the headers", () => {
      expect(service.hasGroupColumn(withPhenodata("sample\toriginal_name\tgroup\na\ta.cel\t1\n"))).toBe(true);
      expect(service.hasGroupColumn(withPhenodata("sample\tdescription\tgroup\textra\na\tx\t1\ty\n"))).toBe(true);
    });

    it("should find it in a phenodata without rows", () => {
      expect(service.hasGroupColumn(withPhenodata("sample\toriginal_name\tgroup\n"))).toBe(true);
    });

    it("should not find it in a phenodata without one", () => {
      expect(service.hasGroupColumn(withPhenodata("sample\toriginal_name\tdescription\na\ta.cel\tx\n"))).toBe(false);
    });

    it("should look only at the headers", () => {
      expect(service.hasGroupColumn(withPhenodata("sample\toriginal_name\na\tgroup\n"))).toBe(false);
    });

    it("should not find it without phenodata, or in an empty one", () => {
      expect(service.hasGroupColumn(noPhenodata)).toBe(false);
      expect(service.hasGroupColumn({} as Dataset)).toBe(false);
      expect(service.hasGroupColumn(withPhenodata(""))).toBe(false);
    });
  });

  describe("formatPhenodata", () => {
    it("should join the cells with tabs and the rows with newlines, with a final newline", () => {
      expect(
        service.formatPhenodata([
          ["sample", "group", "description"],
          ["a", "1", ""],
          ["b", null, undefined],
        ]),
      ).toBe("sample\tgroup\tdescription\na\t1\t\nb\t\t\n");
    });

    it("should quote a cell with a double quote, a #, a tab or a line break, not one with a single quote", () => {
      expect(
        service.formatPhenodata([
          ["sample", "description"],
          ['"x', 'says "hi"'],
          ["patient's", "z #1"],
          ["a\tb", "c\nd"],
          ["e\rf", "plain text"],
        ]),
      ).toBe('sample\tdescription\n"""x"\t"says ""hi"""\npatient\'s\t"z #1"\n"a\tb"\t"c\nd"\n"e\rf"\tplain text\n');
    });

    it("should read back the rows it wrote, also when a cell starts with a quote", () => {
      const rows = [
        ["sample", "group", "description"],
        ['"a', "1", '"x'],
        ["b", "", "y"],
        ["c", '"', 'says "hi"'],
        ["d", "2", "patient's #1"],
        ["e", "3", "a\tb\nc"],
      ];
      const dataset = withPhenodata(service.formatPhenodata(rows));

      expect(service.parsePhenodata(service.getOwnPhenodata(dataset))).toEqual(rows);
      // the empty group of the row after the quote is still seen
      expect(service.isPhenodataFilled(dataset)).toBe(false);
    });
  });

  describe("parsePhenodata", () => {
    it("should split the rows and cells, also with CRLF line breaks and without a final one", () => {
      expect(service.parsePhenodata("sample\tgroup\na\t1\t\nb\t\t\n")).toEqual([
        ["sample", "group"],
        ["a", "1", ""],
        ["b", "", ""],
      ]);
      expect(service.parsePhenodata("sample\tgroup\r\na\t1\r\n")).toEqual([
        ["sample", "group"],
        ["a", "1"],
      ]);
      expect(service.parsePhenodata("sample\tgroup\na\t1")).toEqual([
        ["sample", "group"],
        ["a", "1"],
      ]);
      expect(service.parsePhenodata("")).toEqual([]);
    });

    it("should keep an empty last cell without a final line break", () => {
      expect(service.parsePhenodata("sample\tgroup\na\t")).toEqual([
        ["sample", "group"],
        ["a", ""],
      ]);
      expect(service.parsePhenodata("a\t")).toEqual([["a", ""]]);
    });

    it("should read the quotes as text when a cell with a quote or a # isn't quoted", () => {
      // tools unquote the cells on read and write them out with quote = FALSE
      const content = 'sample\tgroup\tdescription\na\t1\t"x\nb\t\ty\nc\t2\t"\nd\t3\tsays "hi"\n';
      expect(service.parsePhenodata(content)).toEqual([
        ["sample", "group", "description"],
        ["a", "1", '"x'],
        ["b", "", "y"],
        ["c", "2", '"'],
        ["d", "3", 'says "hi"'],
      ]);
      // the empty group of the row after the raw quote is still seen
      expect(service.isPhenodataFilled(withPhenodata(content))).toBe(false);

      // the raw "x would close at the quote of row c, but the # of row d isn't quoted
      expect(service.parsePhenodata('sample\tdescription\na\t"x\nb\ty\nc\t"\nd\tz #1\n')).toEqual([
        ["sample", "description"],
        ["a", '"x'],
        ["b", "y"],
        ["c", '"'],
        ["d", "z #1"],
      ]);
    });

    it("should read raw quotes that pair across rows as text when the raw rows have the columns", () => {
      expect(service.parsePhenodata('sample\tdescription\na\t"x\nb\t5"\nc\ty\n')).toEqual([
        ["sample", "description"],
        ["a", '"x'],
        ["b", '5"'],
        ["c", "y"],
      ]);
      // a quoted line break of the app's format, whose raw rows don't have the columns
      expect(service.parsePhenodata('sample\tdescription\na\t"x\nb\t5"\nc\n')).toEqual([
        ["sample", "description"],
        ["a", "x\nb\t5"],
        ["c"],
      ]);
    });
  });

  describe("isPhenodataFilled", () => {
    it("should be filled when every row has a group", () => {
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\na\t1\nb\t2\n"))).toBe(true);
    });

    it("should accept empty cells in the other columns", () => {
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\tdescription\na\t1\t\nb\t2\t\n"))).toBe(true);
    });

    it("should not be filled when a group is empty, also in the last row or the last column", () => {
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\tdescription\na\t\tx\nb\t2\ty\n"))).toBe(false);
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\tdescription\na\t1\tx\nb\t\ty\n"))).toBe(false);
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\na\t1\nb\t\n"))).toBe(false);
    });

    it("should not be filled when a row is shorter than the headers", () => {
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\tdescription\na\t1\tx\nb\t2\n"))).toBe(false);
    });

    it("should not be filled without a group column", () => {
      expect(service.isPhenodataFilled(withPhenodata("sample\tdescription\na\tx\n"))).toBe(false);
    });

    it("should not be filled without rows", () => {
      expect(service.isPhenodataFilled(withPhenodata("sample\tgroup\n"))).toBe(false);
    });

    it("should not be filled without phenodata, or with an empty one", () => {
      expect(service.isPhenodataFilled(noPhenodata)).toBe(false);
      expect(service.isPhenodataFilled({} as Dataset)).toBe(false);
      expect(service.isPhenodataFilled(withPhenodata(""))).toBe(false);
    });
  });
});
