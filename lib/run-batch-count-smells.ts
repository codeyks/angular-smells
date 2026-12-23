import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { analyzeFile } from "./analyzer";
import { readFiles } from "./utils/file-reader";

const isWorker = process.argv[2] === "--worker";
const rawArgs = process.argv.slice(2);
const args = rawArgs.filter((arg) => arg !== "--resume");
const resume = rawArgs.includes("--resume");
const outputFlagIndex = isWorker ? -1 : args.indexOf("--output");
const outputFlagPath =
  outputFlagIndex >= 0 ? args[outputFlagIndex + 1] : undefined;
const positionalArgs = args.filter(
  (arg, index) =>
    arg !== "--output" &&
    !(outputFlagIndex >= 0 && index === outputFlagIndex + 1)
);
const legacyOutput =
  !isWorker &&
  outputFlagIndex < 0 &&
  positionalArgs.length === 2 &&
  (!existsSync(positionalArgs[1]) || !statSync(positionalArgs[1]).isDirectory())
    ? positionalArgs.pop()
    : undefined;
const defaultRoots = [
  "S:\\Fall term\\ELEC 876 - SR\\New project SR\\angular repos SRC",
  "S:\\Fall term\\ELEC 876 - SR\\New project SR\\cloned_repos",
];
const roots = isWorker
  ? []
  : (positionalArgs.length > 0
      ? positionalArgs
      : defaultRoots
    ).map((root) => path.resolve(root));
const base = path.resolve(isWorker ? process.argv[3] : roots[0] ?? process.cwd());
const output = isWorker
  ? ""
  : path.resolve(
      outputFlagPath ??
        legacyOutput ??
        path.join(process.cwd(), "angular-smell-counts.csv")
    );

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
const timeoutMs = 2 * 60 * 1000;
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

const parseCsvRow = (line: string) => {
  const values: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      value += '"';
      index++;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += character;
    }
  }
  values.push(value);
  return values;
};

const isAngularProject = (target: string): boolean => {
  if (existsSync(path.join(target, "angular.json"))) return true;
  const packageJsonPath = path.join(target, "package.json");
  if (!existsSync(packageJsonPath)) return false;

  try {
    const manifest = JSON.parse(
      readFileSync(packageJsonPath, "utf8").replace(/^\uFEFF/, "")
    );
    const dependencies = {
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.peerDependencies,
    };
    return Boolean(dependencies["@angular/core"] || dependencies["@angular/cli"]);
  } catch {
    return false;
  }
};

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

const analyzeInWorker = (target: string): Promise<FolderResult> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--max-old-space-size=4096",
        "--import",
        "tsx",
        __filename,
        "--worker",
        target,
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (timedOut) {
        reject(new Error("LONG_TASK"));
      } else if (code !== 0) {
        reject(
          new Error(
            stderr.trim().split(/\r?\n/).find(Boolean) ??
              `worker exited with code ${code}`
          )
        );
      } else {
        try {
          resolve(JSON.parse(stdout) as FolderResult);
        } catch (error) {
          reject(error);
        }
      }
    });
  });

const runWorker = async () => {
  const result = await analyzeFolder(base);
  process.stdout.write(JSON.stringify(result));
};

const runBatch = async () => {
  const directories = roots.flatMap((root) =>
    readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({
        name: entry.name,
        target: path.join(root, entry.name),
      }))
      .filter(({ target }) => isAngularProject(target))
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
      const row = parseCsvRow(line);
      if (row[1]) completed.add(row[1]);
    }
  } else {
    writeFileSync(output, `${csvRow(headers)}\r\n`, "utf8");
  }

  let successful = 0;
  let partial = 0;
  let failed = 0;

  const pending = directories
    .map((directory, index) => ({ directory, index }))
    .filter(({ directory }) => !completed.has(directory.target));
  let nextPending = 0;
  const processNext = async () => {
    while (nextPending < pending.length) {
      const { directory, index } = pending[nextPending++];
      const { target } = directory;
      let result: FolderResult;
      try {
        result = await analyzeInWorker(target);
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
          status:
            error instanceof Error && error.message === "LONG_TASK"
              ? "LONG_RUNNING"
              : `ERROR: ${error instanceof Error ? error.message : String(error)}`,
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
  };
  await Promise.all(
    Array.from({ length: Math.min(3, pending.length) }, () => processNext())
  );

  console.log(
    `Finished: ${successful} successful, ${partial} partial, ${failed} failed. CSV: ${output}`
  );
};

const run = isWorker ? runWorker : runBatch;
run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
