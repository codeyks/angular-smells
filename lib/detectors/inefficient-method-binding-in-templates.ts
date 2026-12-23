import { AnalyzerParams } from "../analyzer";
import { SourceLocation } from "../types";
import { astFor, getComponentFacts } from "../utils/angular-source";
import { findFileByPath, isExcludedPath, isSupportedSourceFile, uniqueLocations } from "../utils/exclude-utils";
import { collectTemplateExpressions, hasMethodCall, lineAt } from "../utils/template-scan";

const bindingKinds = new Set(["interpolation", "binding", "structural", "control"]);

const scanTemplate = (
  content: string,
  filePath: string,
  baseLine: number,
  allowList: Set<string>
): SourceLocation[] => {
  const locations: SourceLocation[] = [];
  const seen = new Set<number>();
  for (const expr of collectTemplateExpressions(content)) {
    if (!bindingKinds.has(expr.kind)) continue;
    if (!hasMethodCall(expr.text, allowList)) continue;
    const line = lineAt(content, expr.index, baseLine);
    if (seen.has(line)) continue;
    seen.add(line);
    locations.push({ start: line, end: line, path: filePath });
  }
  return locations;
};

export const inefficientMethodBindingInTemplates = (
  params: AnalyzerParams,
  allowList: string[] = []
): SourceLocation[] => {
  const { file } = params;
  if (isExcludedPath(file.path)) return [];
  const allow = new Set(allowList);

  if (file.path.toLowerCase().endsWith(".html")) return scanTemplate(file.content, file.path, 1, allow);
  if (!isSupportedSourceFile(file.path)) return [];

  astFor(file, params.ast);
  const locations: SourceLocation[] = [];
  for (const component of getComponentFacts(file, params.allFiles, params.ast)) {
    if (!component.template) continue;
    const external = component.templatePath !== file.path;
    if (external && findFileByPath(params.allFiles, component.templatePath)) continue;
    locations.push(
      ...scanTemplate(component.template, file.path, component.templateStartLine, allow)
    );
  }
  return uniqueLocations(locations);
};
