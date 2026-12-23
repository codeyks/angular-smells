import { AnalyzerParams } from "../analyzer";
import { SourceLocation, TSXFile } from "../types";
import { ComponentFacts, getComponentFacts } from "../utils/angular-source";
import { filterAnalyzableFiles, isExcludedPath, isSupportedSourceFile, samePath, uniqueLocations } from "../utils/exclude-utils";

interface ComponentSig {
  filePath: string;
  startLine: number;
  endLine: number;
  classShingles: Set<string>;
  templateShingles: Set<string>;
  classTokenCount: number;
  templateTokenCount: number;
  methodBodies: string[][];
}

const sigCache = new WeakMap<TSXFile, ComponentSig[]>();

const tokenize = (code: string): string[] =>
  code
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, " _STR_ ")
    .match(/[A-Za-z_$][\w$]*|\{\{|\}\}|[^\s]/g) ?? [];

const nGrams = (tokens: string[], n: number): Set<string> => {
  const grams = new Set<string>();
  if (tokens.length === 0) return grams;
  if (tokens.length < n) {
    grams.add(tokens.join(" "));
    return grams;
  }
  for (let i = 0; i <= tokens.length - n; i++) grams.add(tokens.slice(i, i + n).join(" "));
  return grams;
};

const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of small) if (large.has(token)) inter++;
  return inter / (a.size + b.size - inter);
};

const sigFromFacts = (facts: ComponentFacts): ComponentSig => {
  const classTokens = tokenize(facts.similaritySource);
  const templateTokens = tokenize(facts.template);
  return {
    filePath: facts.filePath,
    startLine: facts.startLine,
    endLine: facts.endLine,
    classShingles: nGrams(classTokens, 4),
    templateShingles: nGrams(templateTokens, 3),
    classTokenCount: classTokens.length,
    templateTokenCount: templateTokens.length,
    methodBodies: facts.methodBodies.map((body) => tokenize(body)),
  };
};

const signatures = (file: TSXFile, allFiles?: TSXFile[], ast?: AnalyzerParams["ast"]): ComponentSig[] => {
  if (sigCache.has(file)) return sigCache.get(file) ?? [];
  if (isExcludedPath(file.path) || !isSupportedSourceFile(file.path)) {
    sigCache.set(file, []);
    return [];
  }
  const sigs = getComponentFacts(file, allFiles, ast).map(sigFromFacts);
  sigCache.set(file, sigs);
  return sigs;
};

const eligible = (sig: ComponentSig): boolean =>
  sig.classTokenCount >= 20 || (sig.classTokenCount >= 12 && sig.templateTokenCount >= 8);

const similarity = (left: ComponentSig, right: ComponentSig): number => {
  const classScore = jaccard(left.classShingles, right.classShingles);
  const leftTemplate = left.templateShingles.size > 0;
  const rightTemplate = right.templateShingles.size > 0;
  if (leftTemplate && rightTemplate) {
    return 0.5 * classScore + 0.5 * jaccard(left.templateShingles, right.templateShingles);
  }
  if (!leftTemplate && !rightTemplate) return classScore;
  return classScore * 0.5;
};

const hasDuplicateMethods = (sig: ComponentSig, threshold: number): boolean => {
  const bodies = sig.methodBodies.filter((tokens) => tokens.length >= 8);
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      if (jaccard(nGrams(bodies[i], 4), nGrams(bodies[j], 4)) >= threshold) return true;
    }
  }
  return false;
};

export const duplicatedComponent = (params: AnalyzerParams, threshold = 0.75): SourceLocation[] => {
  if (isExcludedPath(params.file.path)) return [];
  const current = signatures(params.file, params.allFiles, params.ast);
  if (current.length === 0) return [];

  const locations: SourceLocation[] = [];
  const push = (sig: ComponentSig) => {
    locations.push({ start: sig.startLine, end: sig.endLine, path: params.file.path });
  };

  for (const sig of current) {
    if (hasDuplicateMethods(sig, threshold)) push(sig);
  }

  if (!params.allFiles) return uniqueLocations(locations);

  for (const otherFile of filterAnalyzableFiles(params.allFiles)) {
    if (samePath(otherFile.path, params.file.path)) continue;
    for (const other of signatures(otherFile, params.allFiles)) {
      if (!eligible(other)) continue;
      for (const sig of current) {
        if (!eligible(sig)) continue;
        if (similarity(sig, other) >= threshold) push(sig);
      }
    }
  }

  return uniqueLocations(locations);
};
