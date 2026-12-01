import { Injectable } from "@angular/core";
import { Dataset, PhenodataUtils } from "chipster-js-common";
import MetadataFile from "chipster-js-common/lib/model/metadata-file";
import log from "loglevel";
import { v4 as uuidv4 } from "uuid";
import UtilsService from "../../../shared/utilities/utils";

export interface Sample {
  sampleId: string;
  sampleName: string;
}

export interface SingleEndSample extends Sample {
  file: Dataset;
}

export interface PairedEndSample extends Sample {
  pairs: SampleFilePair[];
}

export interface SampleFilePair {
  pairId: string;
  r1File: Dataset;
  r2File: Dataset;
}

export interface SampleGroups {
  singleEndSamples: SingleEndSample[];
  pairedEndSamples: PairedEndSample[];
  pairMissingSamples: PairedEndSample[];
  sampleDataMissing: Dataset[];
}

@Injectable({ providedIn: "root" })
export class DatasetService {
  static readonly R1 = "R1";
  static readonly R2 = "R2";
  static readonly SAMPLE_DATA_FILENAME = "sample.json";

  readonly PHENODATA_PREFIX = "phenodata";
  readonly PHENODATA_FILENAME = "phenodata.tsv";
  readonly GROUP_COLUMN = "group";

  hasOwnPhenodata(dataset: Dataset): boolean {
    return PhenodataUtils.hasOwnPhenodata(dataset);
  }

  getOwnPhenodata(dataset: Dataset): string {
    return PhenodataUtils.getOwnPhenodata(dataset);
  }

  getOwnPhenodataFile(dataset: Dataset): MetadataFile {
    return PhenodataUtils.getOwnPhenodataFile(dataset);
  }

  isPhenodataFilled(dataset: Dataset): boolean {
    // TODO maybe use parent phenodata
    const allRows = this.parsePhenodataRows(dataset);
    if (allRows == null || allRows.length < 2) {
      return false;
    }
    const headers = allRows[0];
    const groupIndex = headers.indexOf(this.GROUP_COLUMN);
    if (groupIndex === -1) {
      return false;
    }

    const contentRows = allRows.slice(1);
    return contentRows.every(
      (row) => row.length === headers.length && row[groupIndex] != null && row[groupIndex] !== "",
    );
  }

  hasGroupColumn(dataset: Dataset): boolean {
    const allRows = this.parsePhenodataRows(dataset);
    return allRows != null && allRows[0].includes(this.GROUP_COLUMN);
  }

  private parsePhenodataRows(dataset: Dataset): string[][] | null {
    if (!this.hasOwnPhenodata(dataset)) {
      return null;
    }
    const allRows = this.parsePhenodata(this.getOwnPhenodata(dataset));
    return allRows.length > 0 ? allRows : null;
  }

  /**
   * The rows of a phenodata.tsv content, split into cells. A final line break
   * doesn't start a row, and an empty content has no rows.
   *
   * The content is read in the format of formatPhenodata() when it is in that
   * format: every cell that has a double quote or a # is a quoted field, which
   * starts with a quote and runs over tabs and line breaks to its closing quote
   * (one that isn't doubled and is followed by a tab, a line break or the end of
   * the content), and its doubled quotes are made single again. Otherwise the
   * quotes are text like any other character and a cell ends at the next tab or
   * line break. That is the format of the phenodata that the tools write: they
   * read the phenodata with read.table(), which unquotes the cells, and write
   * their output phenodata with write.table(quote = FALSE), so a cell that the
   * app had quoted starts with a raw quote again. d3.tsvParseRows would read such
   * a cell as a quoted field that runs to the next quote or to the end of the
   * content and swallow the following cells and rows. A raw content whose quotes
   * happen to form quoted fields, e.g. a cell "x and a later cell 5", is still
   * read as quoted.
   */
  parsePhenodata(content: string): string[][] {
    return this.parseTsv(content, true) ?? this.parseTsv(content, false);
  }

  /**
   * The rows of the content, with the quoted fields unquoted when `quoted`. Null
   * when `quoted` and the content isn't in the format of formatPhenodata().
   */
  private parseTsv(content: string, quoted: boolean): string[][] | null {
    const rows: string[][] = [];
    let row: string[] = [];
    let i = 0;
    while (i < content.length) {
      if (quoted && content[i] === '"') {
        const closingQuote = this.findClosingQuote(content, i + 1);
        if (closingQuote < 0) {
          return null;
        }
        row.push(content.slice(i + 1, closingQuote).replace(/""/g, '"'));
        i = closingQuote + 1;
      } else {
        let end = i;
        while (end < content.length && !this.isSeparator(content[end])) {
          end++;
        }
        const cell = content.slice(i, end);
        if (quoted && /["#]/.test(cell)) {
          return null;
        }
        row.push(cell);
        i = end;
      }
      if (i >= content.length) {
        rows.push(row);
      } else if (content[i] === "\t") {
        i++;
      } else {
        // a line break: \n, \r or \r\n
        i += content[i] === "\r" && content[i + 1] === "\n" ? 2 : 1;
        rows.push(row);
        row = [];
      }
    }
    return rows;
  }

  /**
   * The index of the quote that closes a quoted field whose content starts at
   * `from`, or -1 if the field isn't well-formed: a quote inside it that isn't
   * doubled or doesn't end the field, or no closing quote at all.
   */
  private findClosingQuote(content: string, from: number): number {
    for (let i = from; i < content.length; i++) {
      if (content[i] === '"') {
        if (content[i + 1] === '"') {
          i++;
        } else if (i + 1 >= content.length || this.isSeparator(content[i + 1])) {
          return i;
        } else {
          return -1;
        }
      }
    }
    return -1;
  }

  private isSeparator(char: string): boolean {
    return char === "\t" || char === "\n" || char === "\r";
  }

  /**
   * The phenodata.tsv content of the rows, the headers first, with a final newline.
   * An empty cell (also null or undefined) is an empty string.
   *
   * A cell that contains a double quote, a #, a tab or a line break is put in
   * double quotes, and its double quotes are doubled. Otherwise the readers would
   * take the quote as the start of a quoted field that runs to the next quote, over
   * the following cells and rows: parsePhenodata() here (a double quote at the start
   * of a cell, when it has a closing quote), read.delim() and read.table() in the
   * tools (a double quote anywhere).
   * read.table() also cuts a cell at a # that isn't in quotes. d3.tsvFormatRows
   * would quote only the double quotes, tabs and line breaks.
   *
   * A single quote isn't quoted, although read.table() with its default quote
   * argument takes it as a quote character too: several tools read the phenodata
   * with quote = "" (e.g. merge-pheno-and-data.R), which keeps the double quotes in
   * the cell as text. A cell like "patient's" would get literal quotes in their
   * outputs, whereas the apostrophe itself passes through them unchanged.
   */
  formatPhenodata(rows: (string | null | undefined)[][]): string {
    const formatCell = (cell: string | null | undefined) => {
      const value = cell ?? "";
      return /["#\t\n\r]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
    };
    return rows.map((row) => row.map(formatCell).join("\t")).join("\n") + "\n";
  }

  removeMetadataFile(dataset: Dataset, metadataName: string) {
    if (dataset.metadataFiles != null) {
      dataset.metadataFiles = dataset.metadataFiles.filter((metadataFile) => metadataFile.name !== metadataName);
    }
  }

  getMetadataFile(dataset: Dataset, metadataName: string): MetadataFile {
    return dataset.metadataFiles?.find((metadataFile) => metadataFile.name === metadataName);
  }

  addMetadataFile(dataset: Dataset, metadataFile: MetadataFile) {
    // remove possible previous metadata file with the same name
    this.removeMetadataFile(dataset, metadataFile.name);

    if (dataset.metadataFiles != null) {
      dataset.metadataFiles.push(metadataFile);
    } else {
      dataset.metadataFiles = [metadataFile];
    }
  }

  setPhenodata(dataset: Dataset, phenodata: string) {
    this.addMetadataFile(dataset, {
      name: this.PHENODATA_FILENAME,
      content: phenodata,
    });
  }

  setSampleData(dataset: Dataset, sampleName: string, sampleId: string, pairId?: string, direction?: string) {
    // if pairId and direction undefined, they will not be included in the json
    const content = JSON.stringify({
      sampleName,
      sampleId,
      pairId,
      direction,
    });

    this.addMetadataFile(dataset, {
      name: DatasetService.SAMPLE_DATA_FILENAME,
      content,
    });
  }

  clearSampleData(dataset: Dataset) {
    this.removeMetadataFile(dataset, DatasetService.SAMPLE_DATA_FILENAME);
  }

  findSingleSampleFiles(datasets: Dataset[], token: string): SingleEndSample[] {
    return datasets
      .filter((dataset) => dataset.name.includes(token))
      .map((dataset) => ({
        file: dataset,
        sampleId: uuidv4(),
        sampleName: dataset.name,
      }));
  }

  findSamplePairs(datasets: Dataset[], r1Token = "R1", r2Token = "R2"): PairedEndSample[] {
    const samplesArray: PairedEndSample[] = [];

    // r1 files
    const r1Files = datasets.filter((dataset) => dataset.name.includes(r1Token));

    // r2 files
    const r2Files = datasets.filter((dataset) => !r1Files.includes(dataset) && dataset.name.includes(r2Token));

    // find pair for each r1File
    r1Files.forEach((r1File) => {
      const sampleName = r1File.name.substring(0, r1File.name.lastIndexOf(r1Token));
      const r2File = r2Files.find(
        (candidate) => candidate.name.substring(0, candidate.name.lastIndexOf(r2Token)) === sampleName,
      );

      if (r2File != null) {
        samplesArray.push({
          sampleId: uuidv4(),
          sampleName,
          pairs: [
            {
              pairId: uuidv4(),
              r1File,
              r2File,
            },
          ],
        });
        r2Files.splice(r2Files.indexOf(r2File), 1);
      }
    });

    return samplesArray;
  }

  getSampleGroups(datasets: Dataset[]): SampleGroups {
    // find files with / without sample data
    const sampleDataExistsPartitions = UtilsService.partitionArray(
      datasets,
      (dataset) => this.getMetadataFile(dataset, DatasetService.SAMPLE_DATA_FILENAME) != null,
    );
    const sampleDataMissing = sampleDataExistsPartitions[1];
    const filesWithSampleData = sampleDataExistsPartitions[0];

    // parse sample data here to do it only once
    const datasetsWithParsedSampleJson = filesWithSampleData.map((dataset) => {
      // get and parse sample.json
      const sampleDataFile = this.getMetadataFile(dataset, DatasetService.SAMPLE_DATA_FILENAME);
      const content = JSON.parse(sampleDataFile.content);
      return [dataset, content];
    });

    // sanity check, separate files with existing / missing
    const sampleIdExistsPartitions = UtilsService.partitionArray(
      datasetsWithParsedSampleJson,
      (datasetAndSampleData) => {
        const sampleData = datasetAndSampleData[1];
        return sampleData.sampleId != null;
      },
    );
    const datasetsAndSampleData = sampleIdExistsPartitions[0];
    const datasetsSampleIdMissing = sampleIdExistsPartitions[1];

    // if sampleId is missing -> consider it as sample data is missing
    datasetsSampleIdMissing.forEach(([dataset, _sampleData]) => {
      log.warn("sampleId missing for", dataset.name);
      sampleDataMissing.push(dataset);
    });

    // partition to single end and paired end samples
    const singleAndPairedPartitions = UtilsService.partitionArray(datasetsAndSampleData, (datasetAndSampleData) => {
      const sampleData = datasetAndSampleData[1];
      return sampleData.pairId == null;
    });
    const singleEndFilesWithSampleData = singleAndPairedPartitions[0];
    const pairedEndFilesWithSampleData = singleAndPairedPartitions[1];

    // create SingleEndSamples to return
    const singleEndSamples: SingleEndSample[] = singleEndFilesWithSampleData.map(([dataset, sampleData]) => ({
      sampleId: sampleData.sampleId,
      sampleName: sampleData.sampleName,
      file: dataset,
    }));

    // create PairedEndSamples
    const pairedSamplesMap: Map<string, PairedEndSample> = this.getPairedSamplesMap(pairedEndFilesWithSampleData);

    // separate those with other file missing

    const noMissingPairsPartitions = UtilsService.partitionArray(
      Array.from(pairedSamplesMap.values()),
      (pairedEndSample) =>
        pairedEndSample.pairs.every((sampleFilePair) => sampleFilePair.r1File != null && sampleFilePair.r2File != null),
    );
    const pairedEndSamples: PairedEndSample[] = noMissingPairsPartitions[0];
    const pairMissingSamples: PairedEndSample[] = noMissingPairsPartitions[1];

    return {
      singleEndSamples,
      pairedEndSamples,
      pairMissingSamples,
      sampleDataMissing,
    };
  }

  private getPairedSamplesMap(pairedEndFilesWithSampleData): Map<string, PairedEndSample> {
    const pairedSamplesMap = new Map<string, PairedEndSample>();
    pairedEndFilesWithSampleData.forEach(([dataset, sampleData]) => {
      // check direction field
      if (sampleData.direction !== DatasetService.R1 && sampleData.direction !== DatasetService.R2) {
        throw new Error("Illegal sample direction value: " + sampleData.value + " for " + dataset.name);
      }

      if (!pairedSamplesMap.has(sampleData.sampleId)) {
        // add new sample
        pairedSamplesMap.set(sampleData.sampleId, {
          sampleId: sampleData.sampleId,
          sampleName: sampleData.sampleName,
          pairs: [
            {
              pairId: sampleData.pairId,
              r1File: sampleData.direction === DatasetService.R1 ? dataset : undefined,
              r2File: sampleData.direction === DatasetService.R2 ? dataset : undefined,
            },
          ],
        });
      } else {
        // sample already exists
        const pairedEndSample = pairedSamplesMap.get(sampleData.sampleId);

        const index = pairedEndSample.pairs.findIndex((filePair) => filePair.pairId === sampleData.pairId);
        if (index >= 0) {
          // pair already exists

          // check that file with the same direction doesn't exist yet
          if (
            (sampleData.direction === DatasetService.R1 && pairedEndSample.pairs[index].r1File != null) ||
            (sampleData.direction === DatasetService.R2 && pairedEndSample.pairs[index].r2File != null)
          ) {
            throw new Error(
              "File with the same direction already exists: " + dataset.name + " " + sampleData.direction,
            );
          }
          // add to the pair
          if (sampleData.direction === DatasetService.R1) {
            pairedEndSample.pairs[index].r1File = dataset;
          } else if (sampleData.direction === DatasetService.R2) {
            pairedEndSample.pairs[index].r2File = dataset;
          } else {
            throw new Error("Unknown direction " + sampleData.direction + " in sample data for " + dataset.name);
          }
        } else {
          // add new pair
          pairedEndSample.pairs.push({
            pairId: sampleData.pairId,
            r1File: sampleData.direction === DatasetService.R1 ? dataset : undefined,
            r2File: sampleData.direction === DatasetService.R2 ? dataset : undefined,
          });
        }
      }
    });

    return pairedSamplesMap;
  }

  /** Filters out nulls in case of missing pair */
  public getPairedDatasets(pairedEndSamples: PairedEndSample[]): Dataset[] {
    const datasets: Dataset[] = pairedEndSamples.reduce((array, pairedSample) => {
      pairedSample.pairs.forEach((sampleFilePair) => {
        array.push(sampleFilePair.r1File, sampleFilePair.r2File);
      });
      return array;
    }, []);
    return datasets.filter((dataset) => dataset != null);
  }

  public getSingleEndDatasets(singleEndSamples: SingleEndSample[]): Dataset[] {
    return singleEndSamples.map((singleEndSample) => singleEndSample.file);
  }
}
