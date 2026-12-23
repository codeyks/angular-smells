import { parse, ParseResult } from "@babel/parser";
import traverse from "@babel/traverse";
import * as t from "@babel/types";
import { File } from "@babel/types";
import { isSupportedSourceFile } from "./exclude-utils";
import { TSXFile } from "../types";
import { loadRelativeFile } from "./exclude-utils";
import { maskStrings, stripComments } from "./template-scan";

const AST_CACHE_LIMIT = 32;
const astCache = new Map<TSXFile, ParseResult<File> | null>();
const factsCache = new WeakMap<TSXFile, ComponentFacts[]>();

const cacheAST = (
  file: TSXFile,
  ast: ParseResult<File> | null
): ParseResult<File> | null => {
  astCache.delete(file);
  astCache.set(file, ast);
  if (astCache.size > AST_CACHE_LIMIT) {
    const oldestFile = astCache.keys().next().value;
    if (oldestFile) astCache.delete(oldestFile);
  }
  return ast;
};

export interface InputProp {
  name: string;
  publicNames: string[];
  line: number;
}

export interface ComponentFacts {
  filePath: string;
  className: string;
  startLine: number;
  endLine: number;
  selectors: string[];
  attributeSelectors: string[];
  inputs: InputProp[];
  template: string;
  templateStartLine: number;
  templatePath: string;
  classBody: string;
  similaritySource: string;
  methodBodies: string[];
}

export const astFor = (file: TSXFile, provided?: ParseResult<File> | null): ParseResult<File> | null => {
  if (provided) {
    return cacheAST(file, provided);
  }
  if (astCache.has(file)) {
    const cached = astCache.get(file) ?? null;
    return cacheAST(file, cached);
  }
  if (!isSupportedSourceFile(file.path)) {
    return cacheAST(file, null);
  }
  try {
    const ast = parse(file.content, {
      sourceType: "module",
      sourceFilename: file.path,
      plugins: [
        "typescript",
        "jsx",
        "decorators-legacy",
        "classProperties",
        "objectRestSpread",
      ],
    });
    return cacheAST(file, ast);
  } catch {
    return cacheAST(file, null);
  }
};

const decoratorName = (decorator: t.Decorator): string | null => {
  const expr = decorator.expression;
  if (t.isCallExpression(expr) && t.isIdentifier(expr.callee)) return expr.callee.name;
  if (t.isIdentifier(expr)) return expr.name;
  return null;
};

const decoratorsOf = (node: t.Node): t.Decorator[] => {
  if (!("decorators" in node)) return [];
  const decorators = node.decorators;
  return Array.isArray(decorators) ? decorators.filter((item): item is t.Decorator => t.isDecorator(item)) : [];
};

export const hasDecorator = (node: t.Node, name: string): boolean =>
  decoratorsOf(node).some((decorator) => decoratorName(decorator) === name);

const staticString = (node: t.Node | null | undefined): string | null => {
  if (!node) return null;
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && node.expressions.length === 0) {
    return node.quasis.map((quasi) => quasi.value.cooked ?? "").join("");
  }
  return null;
};

const objectProperties = (obj: t.ObjectExpression): t.ObjectProperty[] =>
  obj.properties.filter((prop): prop is t.ObjectProperty => t.isObjectProperty(prop) && !prop.computed);

const propertyName = (prop: t.ObjectProperty): string | null => {
  if (t.isIdentifier(prop.key)) return prop.key.name;
  if (t.isStringLiteral(prop.key)) return prop.key.value;
  return null;
};

const propertyValue = (obj: t.ObjectExpression, name: string): t.Node | null => {
  for (const prop of objectProperties(obj)) {
    if (propertyName(prop) === name) return prop.value;
  }
  return null;
};

const componentObject = (cls: t.ClassDeclaration): t.ObjectExpression | null => {
  for (const decorator of decoratorsOf(cls)) {
    if (decoratorName(decorator) !== "Component" || !t.isCallExpression(decorator.expression)) continue;
    const arg = decorator.expression.arguments[0];
    if (t.isObjectExpression(arg)) return arg;
  }
  return null;
};

const decodeTemplate = (node: t.Node): { text: string; startLine: number } | null => {
  if (t.isStringLiteral(node)) return { text: node.value, startLine: node.loc?.start.line ?? 1 };
  if (t.isTemplateLiteral(node)) {
    let text = "";
    node.quasis.forEach((quasi, index) => {
      text += quasi.value.cooked ?? "";
      if (index < node.expressions.length) text += " ";
    });
    return { text, startLine: node.loc?.start.line ?? 1 };
  }
  return null;
};

const parseSelectors = (raw: string): { elements: string[]; attributes: string[] } => {
  const elements: string[] = [];
  const attributes: string[] = [];
  for (const part of raw.split(",")) {
    const selector = part.trim();
    if (!selector) continue;
    const attr = /\[[A-Za-z][\w-]*\]/g;
    let match: RegExpExecArray | null;
    while ((match = attr.exec(selector)) !== null) {
      attributes.push(match[0].slice(1, -1).toLowerCase());
    }
    const element = selector.replace(/\[[^\]]*\]/g, "").replace(/\.[^\s#.]+/g, "").trim().toLowerCase();
    if (element) elements.push(element);
  }
  return { elements, attributes };
};

const aliasFromObject = (obj: t.ObjectExpression): string | null => {
  const alias = propertyValue(obj, "alias");
  return staticString(alias);
};

const aliasFromDecorator = (node: t.Node): string | null => {
  for (const decorator of decoratorsOf(node)) {
    if (decoratorName(decorator) !== "Input" || !t.isCallExpression(decorator.expression)) continue;
    const arg = decorator.expression.arguments[0];
    if (t.isStringLiteral(arg)) return arg.value;
    if (t.isObjectExpression(arg)) return aliasFromObject(arg);
  }
  return null;
};

const isSignalInputCall = (node: t.Node | null | undefined): node is t.CallExpression => {
  if (!node || !t.isCallExpression(node)) return false;
  const callee = node.callee;
  if (t.isIdentifier(callee)) return callee.name === "input" || callee.name === "model";
  if (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.object) &&
    (callee.object.name === "input" || callee.object.name === "model") &&
    t.isIdentifier(callee.property) &&
    callee.property.name === "required"
  ) {
    return true;
  }
  return false;
};

const signalAlias = (call: t.CallExpression): string | null => {
  for (const arg of call.arguments) {
    if (t.isObjectExpression(arg)) {
      const alias = aliasFromObject(arg);
      if (alias) return alias;
    }
  }
  return null;
};

const typeReferenceName = (node: t.Node | null | undefined): string | null => {
  if (!node || !t.isTSTypeAnnotation(node)) return null;
  const ref = node.typeAnnotation;
  if (t.isTSTypeReference(ref) && t.isIdentifier(ref.typeName)) return ref.typeName.name;
  return null;
};

const blankRanges = (source: string, ranges: Array<[number, number]>): string => {
  if (ranges.length === 0) return source;
  const chars = source.split("");
  for (const [start, end] of ranges) {
    for (let i = Math.max(0, start); i < end && i < chars.length; i++) {
      if (chars[i] !== "\n") chars[i] = " ";
    }
  }
  return chars.join("");
};

const similaritySource = (file: TSXFile, cls: t.ClassDeclaration, options: t.ObjectExpression | null): string => {
  const decoratorStarts = decoratorsOf(cls).map((decorator) => decorator.start ?? cls.start ?? 0);
  const start = Math.min(cls.start ?? 0, ...decoratorStarts);
  const end = cls.end ?? file.content.length;
  const ranges: Array<[number, number]> = [];
  if (options) {
    for (const prop of objectProperties(options)) {
      const name = propertyName(prop);
      if (!name || !["template", "templateUrl", "styles", "styleUrls", "styleUrl"].includes(name)) continue;
      if (prop.start == null || prop.end == null) continue;
      ranges.push([prop.start - start, prop.end - start]);
    }
  }
  let snippet = blankRanges(file.content.slice(start, end), ranges);
  if (cls.id) snippet = snippet.replace(new RegExp(`\\b${cls.id.name}\\b`, "g"), "_C_");
  return snippet;
};

const methodBodies = (file: TSXFile, cls: t.ClassDeclaration): string[] => {
  const bodies: string[] = [];
  for (const member of cls.body.body) {
    if (!t.isClassMethod(member) || member.kind === "constructor") continue;
    if (member.body.start == null || member.body.end == null) continue;
    bodies.push(file.content.slice(member.body.start, member.body.end));
  }
  return bodies;
};

const inputProps = (cls: t.ClassDeclaration): InputProp[] => {
  const inputs: InputProp[] = [];
  const push = (name: string, alias: string | null, line: number) => {
    inputs.push({ name, publicNames: [alias && alias.length > 0 ? alias : name], line });
  };

  for (const member of cls.body.body) {
    if (t.isClassProperty(member) && t.isIdentifier(member.key)) {
      const line = member.loc?.start.line ?? member.key.loc?.start.line ?? 1;
      if (hasDecorator(member, "Input")) {
        push(member.key.name, aliasFromDecorator(member), line);
        continue;
      }
      if (isSignalInputCall(member.value)) {
        push(member.key.name, signalAlias(member.value), line);
      }
      continue;
    }

    if (t.isClassMethod(member) && t.isIdentifier(member.key) && hasDecorator(member, "Input")) {
      push(member.key.name, aliasFromDecorator(member), member.loc?.start.line ?? 1);
    }
  }

  for (const member of cls.body.body) {
    if (!t.isClassMethod(member) || member.kind !== "constructor") continue;
    for (const param of member.params) {
      if (!t.isTSParameterProperty(param) || !hasDecorator(param, "Input")) continue;
      const ident = param.parameter;
      if (!t.isIdentifier(ident)) continue;
      push(ident.name, aliasFromDecorator(param), param.loc?.start.line ?? ident.loc?.start.line ?? 1);
    }
  }

  return inputs;
};

const factsForClass = (file: TSXFile, cls: t.ClassDeclaration, allFiles?: TSXFile[]): ComponentFacts | null => {
  if (!cls.id || !hasDecorator(cls, "Component")) return null;
  const options = componentObject(cls);
  const selectorRaw = options ? staticString(propertyValue(options, "selector")) : null;
  const selectors = selectorRaw ? parseSelectors(selectorRaw) : { elements: [], attributes: [] };

  let template = "";
  let templateStartLine = 1;
  let templatePath = file.path;
  if (options) {
    const inline = propertyValue(options, "template");
    const decoded = inline ? decodeTemplate(inline) : null;
    if (decoded) {
      template = decoded.text;
      templateStartLine = decoded.startLine;
    } else {
      const rel = staticString(propertyValue(options, "templateUrl"));
      if (rel) {
        const loaded = loadRelativeFile(file, rel, allFiles);
        if (loaded) {
          template = loaded.content;
          templatePath = loaded.path;
          templateStartLine = 1;
        }
      }
    }
  }

  const bodyStart = cls.body.start ?? 0;
  const bodyEnd = cls.body.end ?? file.content.length;
  const classBody = maskStrings(stripComments(file.content.slice(bodyStart, bodyEnd)));

  return {
    filePath: file.path,
    className: cls.id.name,
    startLine: cls.loc?.start.line ?? 1,
    endLine: cls.loc?.end.line ?? 1,
    selectors: selectors.elements,
    attributeSelectors: selectors.attributes,
    inputs: inputProps(cls),
    template,
    templateStartLine,
    templatePath,
    classBody,
    similaritySource: similaritySource(file, cls, options),
    methodBodies: methodBodies(file, cls),
  };
};

export const getComponentFacts = (
  file: TSXFile,
  allFiles?: TSXFile[],
  providedAst?: ParseResult<File> | null
): ComponentFacts[] => {
  if (factsCache.has(file)) return factsCache.get(file) ?? [];
  const ast = astFor(file, providedAst);
  if (!ast) {
    factsCache.set(file, []);
    return [];
  }
  const facts: ComponentFacts[] = [];
  traverse(ast, {
    ClassDeclaration(p) {
      const fact = factsForClass(file, p.node, allFiles);
      if (fact) facts.push(fact);
    },
  });
  factsCache.set(file, facts);
  return facts;
};

export const classUsesProperty = (classBody: string, name: string): boolean =>
  new RegExp(`\\bthis\\.${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(classBody);
