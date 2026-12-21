import { analyze, AnalysisOutput } from "./analyzer";

const smellNames = {
  directDomManipulation: "DOM",
  inheritanceInsteadOfComposition: "IIC",
  largeComponent: "LC",
  overusingAnyType: "ANY",
  tooManyInputs: "TMI",
  largeFile: "LF",
  excessiveParentToChild: "EPC",
  inefficientMethodBindingInTemplates: "IMBT",
  coupledServices: "CS",
  propDrilling: "PD",
  duplicatedComponent: "DC",
} as const;

const countSmells = (analysis: AnalysisOutput[]) => {
  const counts = Object.fromEntries(
    Object.values(smellNames).map((name) => [name, 0])
  ) as Record<(typeof smellNames)[keyof typeof smellNames], number>;

  for (const fileAnalysis of analysis) {
    const fileSmells = Object.values(fileAnalysis)[0];

    for (const [detectorName, locations] of Object.entries(fileSmells)) {
      const smellName = smellNames[detectorName as keyof typeof smellNames];

      if (smellName) {
        counts[smellName] += locations.length;
      }
    }
  }

  return counts;
};

const pathToAnalyze = process.argv[2];

if (!pathToAnalyze) {
  console.error("Please provide a directory or file path as an argument.");
  process.exit(1);
}

const run = async () => {
  const counts = countSmells(await analyze(pathToAnalyze));
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);

  console.table({ ...counts, TOTAL: total });
};

run().catch((error: unknown) => {
  console.error("Failed to count smells:", error);
  process.exitCode = 1;
});
