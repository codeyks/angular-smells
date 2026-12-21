import path from "node:path";
import { analyze, type AnalysisOutput } from "../lib/analyzer";

type DetectorName =
  | "directDomManipulation"
  | "inheritanceInsteadOfComposition"
  | "largeComponent"
  | "overusingAnyType"
  | "tooManyInputs"
  | "largeFile"
  | "excessiveParentToChild"
  | "inefficientMethodBindingInTemplates"
  | "coupledServices"
  | "propDrilling"
  | "duplicatedComponent";

type SmellTest = {
  smell: string;
  folder: string;
  detector: DetectorName;
  cases: string[][];
};

const smellTests: SmellTest[] = [
  {
    smell: "Direct DOM manipulation",
    folder: "direct-dom-manipulation",
    detector: "directDomManipulation",
    cases: [["case-001.ts"], ["case-002.ts"], ["case-003.ts"], ["case-004.ts"]],
  },
  {
    smell: "Inheritance instead of composition",
    folder: "inheritance-instead-of-composition",
    detector: "inheritanceInsteadOfComposition",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Large component",
    folder: "large-component",
    detector: "largeComponent",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Overusing any type",
    folder: "overusing-any-type",
    detector: "overusingAnyType",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Too many inputs",
    folder: "too-many-inputs",
    detector: "tooManyInputs",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Large file",
    folder: "large-file",
    detector: "largeFile",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Excessive parent-to-child communication",
    folder: "excessive-parent-to-child-communication",
    detector: "excessiveParentToChild",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Inefficient method binding in templates",
    folder: "inefficient-method-binding-in-templates",
    detector: "inefficientMethodBindingInTemplates",
    cases: [["case-001.html"]],
  },
  {
    smell: "Coupled services",
    folder: "coupled-services",
    detector: "coupledServices",
    cases: [["case-001.ts"]],
  },
  {
    smell: "Prop drilling",
    folder: "prop-drilling",
    detector: "propDrilling",
    cases: [["case-001.ts", "case-002.ts"]],
  },
  {
    smell: "Duplicated component",
    folder: "duplicated-component",
    detector: "duplicatedComponent",
    cases: [["case-001.ts"], ["case-002.ts", "case-003.ts"]],
  },
];

const hasDetection = (
  fileAnalysis: AnalysisOutput,
  detector: DetectorName
): boolean => {
  const analysis = Object.values(fileAnalysis)[0];
  return analysis[detector].length > 0;
};

const runAccuracyCheck = async () => {
  const rows: Array<Record<string, string | number>> = [];
  let totalInput = 0;
  let totalDetected = 0;

  for (const test of smellTests) {
    const directory = path.join(__dirname, "code-smells", test.folder);
    const results = await analyze(directory);

    if (results.length === 0) {
      throw new Error(`No test cases found for ${test.smell}: ${directory}`);
    }

    const resultByPath = new Map(
      results.map((result) => [
        path.resolve(Object.keys(result)[0]),
        result,
      ])
    );
    const detected = test.cases.filter((expectedFiles) =>
      expectedFiles.every((fileName) => {
        const expectedPath = path.resolve(directory, fileName);
        const result = resultByPath.get(expectedPath);
        if (!result) {
          throw new Error(`Missing expected fixture ${expectedPath}`);
        }
        return hasDetection(result, test.detector);
      })
    ).length;

    rows.push({
      Smell: test.smell,
      "Input tests": test.cases.length,
      "Detected tests": detected,
    });

    totalInput += test.cases.length;
    totalDetected += detected;
  }

  rows.push({
    Smell: "TOTAL",
    "Input tests": totalInput,
    "Detected tests": totalDetected,
  });

  console.table(rows);
};

runAccuracyCheck().catch((error: unknown) => {
  console.error("Accuracy check failed:", error);
  process.exitCode = 1;
});
