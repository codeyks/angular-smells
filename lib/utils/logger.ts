import { AnalysisOutput } from "../analyzer";
import path from "path";

type SmellAbbreviation =
  | "DOM"
  | "IIC"
  | "LC"
  | "ANY"
  | "TMI"
  | "LF"
  | "EPC"
  | "IMBT"
  | "CS"
  | "PD"
  | "DC";

const smellsMap: Record<string, SmellAbbreviation> = {
  overusingAnyType: "ANY",
  inheritanceInsteadOfComposition: "IIC",
  largeComponent: "LC",
  directDomManipulation: "DOM",
  tooManyInputs: "TMI",
  largeFile: "LF",
  excessiveParentToChild: "EPC",
  inefficientMethodBindingInTemplates: "IMBT",
  coupledServices: "CS",
  propDrilling: "PD",
  duplicatedComponent: "DC",
}

type SmellAnalysis = {
  [key in SmellAbbreviation]?: number | string;
}

type LoggerOutput = {
  file: string;
  total: number;
} & SmellAnalysis;

const smellCodes: SmellAbbreviation[] = [
  "DOM",
  "IIC",
  "LC",
  "ANY",
  "TMI",
  "LF",
  "EPC",
  "IMBT",
  "CS",
  "PD",
  "DC",
];

export const logger = (analyzeOutput: AnalysisOutput[]) => {
  const smellsOutput: LoggerOutput[] = [];

  analyzeOutput.forEach((output) => {
    const pathToFile = Object.keys(output)[0];
    const smells = output[pathToFile];

    const analysisData: SmellAnalysis = Object.fromEntries(
      Object.entries(smells).map(([key, value]) => [
        smellsMap[key],
        (Array.isArray(value) && value.length > 0 ? 1 : 0),
      ])
    );

    const outputEntry: LoggerOutput = {
      file: path.relative(process.cwd(), pathToFile),
      ...analysisData,
      total: smellCodes.reduce(
        (count, code) => count + (analysisData[code] === 1 ? 1 : 0),
        0
      ),
    };

    if (outputEntry.total > 0) {
      smellsOutput.push(outputEntry);
    }
  });

  const columnTotals = smellCodes.reduce<Record<string, number>>(
    (totals, code) => {
      totals[code] = smellsOutput.reduce(
        (count, row) => count + (row[code] === 1 ? 1 : 0),
        0
      );
      return totals;
    },
    {}
  );

  return [
    ...smellsOutput,
    {
      file: "TOTAL",
      ...columnTotals,
      total: smellsOutput.reduce((count, row) => count + row.total, 0),
    },
  ];
};