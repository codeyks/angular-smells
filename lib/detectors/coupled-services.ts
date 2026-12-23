import traverse from "@babel/traverse";
import * as t from "@babel/types";
import { AnalyzerParams } from "../analyzer";
import { SourceLocation, TSXFile } from "../types";
import { astFor, hasDecorator } from "../utils/angular-source";
import { filterAnalyzableFiles, isExcludedPath, isSupportedSourceFile, loadRelativeFile } from "../utils/exclude-utils";

interface ImportBinding {
  imported: string;
  source: string;
}

type UsageIndex = Map<string, Map<string, Set<string>>>;

const usageCache = new WeakMap<TSXFile[], UsageIndex>();

const isMember = (node: t.Node): node is t.MemberExpression | t.OptionalMemberExpression =>
  t.isMemberExpression(node) || t.isOptionalMemberExpression(node);

const typeReferenceName = (node: t.Node | null | undefined): string | null => {
  if (!node || !t.isTSTypeAnnotation(node)) return null;
  const ref = node.typeAnnotation;
  if (t.isTSTypeReference(ref) && t.isIdentifier(ref.typeName)) return ref.typeName.name;
  return null;
};

const injectToken = (node: t.Node | null | undefined): string | null => {
  if (!node || !t.isCallExpression(node) || !t.isIdentifier(node.callee, { name: "inject" })) return null;
  const token = node.arguments[0];
  return token && t.isIdentifier(token) ? token.name : null;
};

const serviceCall = (
  node: t.CallExpression | t.OptionalCallExpression
): { field: string; method: string } | null => {
  const callee = node.callee;
  if (!isMember(callee) || callee.computed || !t.isIdentifier(callee.property)) return null;
  const object = callee.object;
  if (!isMember(object) || object.computed || !t.isThisExpression(object.object) || !t.isIdentifier(object.property)) {
    return null;
  }
  return { field: object.property.name, method: callee.property.name };
};

const collectImports = (ast: t.File): Map<string, ImportBinding> => {
  const imports = new Map<string, ImportBinding>();
  for (const stmt of ast.program.body) {
    if (!t.isImportDeclaration(stmt)) continue;
    for (const spec of stmt.specifiers) {
      if (t.isImportSpecifier(spec)) {
        const imported = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
        imports.set(spec.local.name, { imported, source: stmt.source.value });
      } else if (t.isImportDefaultSpecifier(spec)) {
        imports.set(spec.local.name, { imported: spec.local.name, source: stmt.source.value });
      }
    }
  }
  return imports;
};

const serviceIdFor = (
  localName: string,
  file: TSXFile,
  imports: Map<string, ImportBinding>,
  allFiles: TSXFile[] | undefined
): string => {
  const binding = imports.get(localName);
  const imported = binding?.imported ?? localName;
  if (binding?.source.startsWith(".")) {
    const resolved = loadRelativeFile(file, binding.source, allFiles)
      ?? loadRelativeFile(file, `${binding.source}.ts`, allFiles)
      ?? loadRelativeFile(file, `${binding.source}.tsx`, allFiles)
      ?? loadRelativeFile(file, `${binding.source}.js`, allFiles)
      ?? loadRelativeFile(file, `${binding.source}.jsx`, allFiles);
    if (resolved) return `file:${resolved.path.replace(/\\/g, "/").toLowerCase()}`;
  }
  return `name:${imported}`;
};

const collectFields = (
  cls: t.ClassDeclaration,
  resolve: (localName: string) => string,
  imports: Map<string, ImportBinding>
): Map<string, string> => {
  const fields = new Map<string, string>();
  const assignField = (name: string, localType: string | null) => {
    if (localType) fields.set(name, resolve(localType));
  };

  for (const member of cls.body.body) {
    if (t.isClassProperty(member) && t.isIdentifier(member.key)) {
      const injected = injectToken(member.value);
      if (injected) {
        assignField(member.key.name, injected);
        continue;
      }
      const typeName = typeReferenceName(member.typeAnnotation);
      if (typeName && (typeName.endsWith("Service") || imports.has(typeName))) {
        assignField(member.key.name, typeName);
      }
    }
    if (!t.isClassMethod(member) || member.kind !== "constructor") continue;
    for (const param of member.params) {
      const ident = t.isTSParameterProperty(param) ? param.parameter : param;
      if (!t.isIdentifier(ident)) continue;
      assignField(ident.name, typeReferenceName(ident.typeAnnotation));
    }
    for (const stmt of member.body.body) {
      if (!t.isExpressionStatement(stmt) || !t.isAssignmentExpression(stmt.expression)) continue;
      const { left, right } = stmt.expression;
      if (!t.isMemberExpression(left) || !t.isThisExpression(left.object) || !t.isIdentifier(left.property)) continue;
      assignField(left.property.name, injectToken(right));
    }
  }
  return fields;
};

const recordFile = (file: TSXFile, allFiles: TSXFile[] | undefined, index: UsageIndex): void => {
  const ast = astFor(file);
  if (!ast) return;
  const imports = collectImports(ast);
  const resolve = (localName: string) => serviceIdFor(localName, file, imports, allFiles);
  const fieldsByClass = new WeakMap<t.ClassDeclaration, Map<string, string>>();

  traverse(ast, {
    enter(p) {
      if (p.isClassDeclaration()) {
        if (!hasDecorator(p.node, "Component")) return;
        fieldsByClass.set(p.node, collectFields(p.node, resolve, imports));
        return;
      }
      if (!p.isCallExpression() && p.node.type !== "OptionalCallExpression") return;
      const call = serviceCall(p.node as t.CallExpression | t.OptionalCallExpression);
      if (!call) return;
      const classPath = p.findParent((parent) => parent.isClassDeclaration());
      if (!classPath || !classPath.isClassDeclaration()) return;
      const fields = fieldsByClass.get(classPath.node);
      const serviceId = fields?.get(call.field);
      if (!serviceId || !classPath.node.id) return;
      const componentKey = `${file.path}::${classPath.node.id.name}`;
      const components = index.get(serviceId) ?? new Map<string, Set<string>>();
      const methods = components.get(componentKey) ?? new Set<string>();
      methods.add(call.method);
      components.set(componentKey, methods);
      index.set(serviceId, components);
    },
  });
};

const usageIndex = (allFiles: TSXFile[]): UsageIndex => {
  const cached = usageCache.get(allFiles);
  if (cached) return cached;
  const index: UsageIndex = new Map();
  for (const file of filterAnalyzableFiles(allFiles)) {
    if (!isSupportedSourceFile(file.path)) continue;
    recordFile(file, allFiles, index);
  }
  usageCache.set(allFiles, index);
  return index;
};

const disjoint = (left: Set<string>, right: Set<string>): boolean => {
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  for (const method of small) if (large.has(method)) return false;
  return true;
};

const usagesFor = (index: UsageIndex, filePath: string, className: string): Map<string, Set<string>> => {
  const merged = new Map<string, Set<string>>();
  const keys = [`file:${filePath.replace(/\\/g, "/").toLowerCase()}`, `name:${className}`];
  for (const key of keys) {
    const components = index.get(key);
    if (!components) continue;
    for (const [component, methods] of components) {
      const existing = merged.get(component) ?? new Set<string>();
      methods.forEach((method) => existing.add(method));
      merged.set(component, existing);
    }
  }
  return merged;
};

export const coupledServices = (
  params: AnalyzerParams,
  minDisjointComponents: number = 2
): SourceLocation[] => {
  if (isExcludedPath(params.file.path) || !params.ast || !params.allFiles) return [];

  const index = usageIndex(params.allFiles);
  const locations: SourceLocation[] = [];

  traverse(params.ast, {
    ClassDeclaration(p) {
      const node = p.node;
      if (!hasDecorator(node, "Injectable") || !node.id) return;
      const components = [...usagesFor(index, params.file.path, node.id.name).values()];
      if (components.length < minDisjointComponents) return;
      for (let i = 0; i < components.length; i++) {
        for (let j = i + 1; j < components.length; j++) {
          if (disjoint(components[i], components[j])) {
            locations.push({
              start: node.loc?.start.line,
              end: node.loc?.end.line,
              path: params.file.path,
            });
            return;
          }
        }
      }
    },
  });

  return locations;
};
