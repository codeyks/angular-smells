import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { analyzeFile } from "./analyzer";
import { readFiles } from "./utils/file-reader";

const isWorker = process.argv[2] === "--worker";
const args = process.argv.slice(2).filter((arg) => arg !== "--resume");
const resume = process.argv.includes("--resume");
const defaultBase =
  "S:\\Fall term\\ELEC 876 - SR\\New project SR\\cloned_repos";
const base = path.resolve(isWorker ? process.argv[3] : args[0] ?? defaultBase);
const output = isWorker
  ? ""
  : path.resolve(args[1] ?? path.join(base, "count-smells-results.csv"));

const smells = [
  ["DOM", "directDomManipulation"],
  ["IIC", "inheritanceInsteadOfComposition"],
  ["LC", "largeComponent"],
  ["ANY", "overusingAnyType"],
  ["TMI", "tooManyInputs"],
  ["LF", "largeFile"],
  ["EPC", "excessiveParentToChild"],
  ["IMBT", "inefficientMethodBindingInTemplates"],
  ["CS", "coupledServices"],
  ["PD", "propDrilling"],
  ["DC", "duplicatedComponent"],
] as const;
const headers = [
  "Repository",
  "Path",
  "AnalyzedFiles",
  "FailedFiles",
  ...smells.map(([name]) => name),
  "TOTAL",
  "Status",
];
type SmellCode = (typeof smells)[number][0];
type FolderResult = {
  analyzedFiles: number;
  failedFiles: number;
  counts: Record<SmellCode, number>;
  status: string;
};

const csvRow = (values: (string | number)[]) =>
  values
    .map((value) => `"${String(value).replace(/"/g, '""')}"`)
    .join(",");

const analyzeFolder = async (target: string): Promise<FolderResult> => {
  const counts = Object.fromEntries(
    smells.map(([name]) => [name, 0])
  ) as Record<SmellCode, number>;
  const files = await readFiles(target);
  let failedFiles = 0;
  let firstFileError = "";

  for (const file of files) {
    try {
      const result = analyzeFile(file, files);
      const fileSmells = Object.values(result)[0];
      for (const [detector, locations] of Object.entries(fileSmells)) {
        const smell = smells.find(([, detectorName]) => detectorName === detector);
        if (smell) counts[smell[0]] += locations.length;
      }
    } catch (error) {
      failedFiles++;
      if (!firstFileError) {
        firstFileError = `${path.basename(file.path)}: ${
          error instanceof Error ? error.message : String(error)
        }`;
      }
    }
  }

  return {
    analyzedFiles: files.length,
    failedFiles,
    counts,
    status:
      failedFiles === 0
        ? "OK"
        : `PARTIAL: ${failedFiles} file(s) failed; first: ${firstFileError}`,
  };
};

const runWorker = async () => {
  const result = await analyzeFolder(base);
  process.stdout.write(JSON.stringify(result));
};

const runBatch = async () => {
  const directories = readdirSync(base, { withFileTypes: true }).filter(
    (entry) => entry.isDirectory()
  );
  const completed = new Set<string>();

  if (resume) {
    if (!existsSync(output)) {
      throw new Error(`Cannot resume; report does not exist: ${output}`);
    }
    const lines = readFileSync(output, "utf8").split(/\r?\n/).filter(Boolean);
    if (lines[0] !== csvRow(headers)) {
      throw new Error(`Cannot resume; CSV header does not match: ${output}`);
    }
    for (const line of lines.slice(1)) {
      const firstCell = /^"((?:[^"]|"")*)"/.exec(line);
      if (firstCell) completed.add(firstCell[1].replace(/""/g, '"'));
    }
  } else {
    writeFileSync(output, `${csvRow(headers)}\r\n`, "utf8");
  }

  let successful = 0;
  let partial = 0;
  let failed = 0;

  for (const [index, directory] of directories.entries()) {
    if (completed.has(directory.name)) {
      console.log(`${index + 1}/${directories.length} ${directory.name} skipped`);
      continue;
    }

    const target = path.join(base, directory.name);
    let result: FolderResult;
    try {
      const child = spawnSync(
        process.execPath,
        [
          "--max-old-space-size=4096",
          "--import",
          "tsx",
          __filename,
          "--worker",
          target,
        ],
        { encoding: "utf8", maxBuffer: 1024 * 1024 }
      );
      if (child.error) throw child.error;
      if (child.status !== 0) {
        const reason =
          child.stderr.trim().split(/\r?\n/).find(Boolean) ??
          `worker exited with code ${child.status}`;
        throw new Error(reason);
      }
      result = JSON.parse(child.stdout) as FolderResult;
      if (result.status === "OK") successful++;
      else partial++;
    } catch (error) {
      failed++;
      result = {
        analyzedFiles: 0,
        failedFiles: 0,
        counts: Object.fromEntries(
          smells.map(([name]) => [name, 0])
        ) as Record<SmellCode, number>,
        status: `ERROR: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    const total = Object.values(result.counts).reduce(
      (sum, count) => sum + count,
      0
    );
    appendFileSync(
      output,
      `${csvRow([
        directory.name,
        target,
        result.analyzedFiles,
        result.failedFiles,
        ...smells.map(([name]) => result.counts[name]),
        total,
        result.status,
      ])}\r\n`,
      "utf8"
    );
    console.log(
      `${index + 1}/${directories.length} ${directory.name} files=${result.analyzedFiles} total=${total} status=${result.status}`
    );
  }

  console.log(
    `Finished: ${successful} successful, ${partial} partial, ${failed} failed. CSV: ${output}`
  );
};

const run = isWorker ? runWorker : runBatch;
run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
