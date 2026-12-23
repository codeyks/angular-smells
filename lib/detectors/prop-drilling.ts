import { AnalyzerParams } from "../analyzer";
import { SourceLocation, TSXFile } from "../types";
import { classUsesProperty, ComponentFacts, getComponentFacts } from "../utils/angular-source";
import { filterAnalyzableFiles, isExcludedPath, isSupportedSourceFile, samePath, uniqueLocations } from "../utils/exclude-utils";
import { collectTemplateExpressions, isPureForward, referencesIdentifier, TemplateExpression } from "../utils/template-scan";

interface IndexedProject {
  models: ComponentFacts[];
}

const projectCache = new WeakMap<TSXFile[], IndexedProject>();

const projectIndex = (allFiles: TSXFile[]): IndexedProject => {
  const cached = projectCache.get(allFiles);
  if (cached) return cached;
  const models: ComponentFacts[] = [];
  for (const file of filterAnalyzableFiles(allFiles)) {
    if (!isSupportedSourceFile(file.path)) continue;
    models.push(...getComponentFacts(file, allFiles));
  }
  const index = { models };
  projectCache.set(allFiles, index);
  return index;
};

const tagMatches = (expr: TemplateExpression, model: ComponentFacts): boolean => {
  if (model.selectors.includes(expr.tagName)) return true;
  return model.attributeSelectors.some((attribute) => expr.attributeNames.includes(attribute));
};

const isForwardBinding = (
  expr: TemplateExpression,
  prop: string,
  models: ComponentFacts[]
): boolean => {
  if (expr.kind !== "binding" || !isPureForward(expr.text, prop)) return false;
  return models.some(
    (model) => tagMatches(expr, model) && model.inputs.some((input) => input.publicNames.includes(expr.bindingName))
  );
};

const isDrilled = (model: ComponentFacts, prop: string, models: ComponentFacts[]): boolean => {
  if (classUsesProperty(model.classBody, prop)) return false;
  let forwarded = false;
  for (const expr of collectTemplateExpressions(model.template)) {
    if (!referencesIdentifier(expr.text, prop)) continue;
    if (isForwardBinding(expr, prop, models)) {
      forwarded = true;
      continue;
    }
    return false;
  }
  return forwarded;
};

export const propDrilling = (params: AnalyzerParams, maxDepth = 2): SourceLocation[] => {
  if (isExcludedPath(params.file.path) || !params.allFiles || maxDepth < 1) return [];
  const project = projectIndex(params.allFiles);
  const current = project.models.filter((model) => samePath(model.filePath, params.file.path));
  if (current.length === 0) return [];

  const locations: SourceLocation[] = [];
  for (const model of current) {
    if (model.inputs.length === 0 || !model.template) continue;
    for (const input of model.inputs) {
      if (!isDrilled(model, input.name, project.models)) continue;
      locations.push({ start: input.line, end: input.line, path: params.file.path });
    }
  }
  return uniqueLocations(locations);
};
