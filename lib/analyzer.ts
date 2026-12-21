import { ParseResult } from "@babel/parser";
import { File } from "@babel/types";
import { readFiles } from "./utils/file-reader";
import { parseAST } from "./utils/parser";
import { SourceLocation, TSXFile } from "./types";

import { directDomManipulation } from "./detectors/direct-dom-manipulation";
import { 
  inheritanceInsteadOfComposition
} from "./detectors/inheritance-instead-of-composition";
import { largeComponent } from "./detectors/large-component";
import { overusingAnyType } from "./detectors/overusing-any-type";
import { tooManyInputs } from "./detectors/too-many-inputs";
import { largeFile } from "./detectors/large-file";
import { excessiveParentToChild } from "./detectors/excessive-parent-to-child-communication";
import { inefficientMethodBindingInTemplates } from "./detectors/inefficient-method-binding-in-templates";
import { coupledServices } from "./detectors/coupled-services";
import { propDrilling } from "./detectors/prop-drilling";
import { duplicatedComponent } from "./detectors/duplicated-component";

export type AnalysisOutput = {
  [key: string]: {
    [K in keyof Analyzers]: ReturnType<Analyzers[K]>;
  }
}

export type AnalyzerParams = {
  ast: ParseResult<File> | null;
  file: TSXFile;
  allFiles?: TSXFile[];
};

export type AnalyzerFunction<T> = (params: AnalyzerParams) => T;

type Analyzers = {
  [key: string]: AnalyzerFunction<SourceLocation[]>;
}

export const analyzeFile = (file: TSXFile, allFiles?: TSXFile[]): AnalysisOutput => {
  const ast = parseAST(file);

  const params: AnalyzerParams = {
    ast,
    file,
    allFiles,
  };

  const analyzers: Analyzers = {
    directDomManipulation,
    inheritanceInsteadOfComposition,
    largeComponent,
    overusingAnyType,
    tooManyInputs,
    largeFile,
    excessiveParentToChild,
    inefficientMethodBindingInTemplates,
    coupledServices,
    propDrilling,
    duplicatedComponent
  };

  return {
    [file.path]: Object.fromEntries(
      Object.entries(analyzers).map(([key, analyzer]) => [
        key,
        analyzer(params)
      ])
    )
  };
};

export const analyze = async (path: string) => {
  const analysis: AnalysisOutput[] = [];
  const files = await readFiles(path);

  for (const file of files) {
    analysis.push(analyzeFile(file, files));
  }

  return analysis;
}