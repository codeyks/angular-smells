export type TemplateExpressionKind = "interpolation" | "binding" | "structural" | "event" | "control";

export interface TemplateExpression {
  index: number;
  text: string;
  kind: TemplateExpressionKind;
  tagName: string;
  bindingName: string;
  attributeNames: string[];
}

interface AttributePiece {
  kind: TemplateExpressionKind | "plain" | "ignore";
  bindingName: string;
  attributeName: string;
  value: { text: string; index: number } | null;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const maskStrings = (expr: string): string =>
  expr.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, (match) =>
    " ".repeat(match.length)
  );

export const stripComments = (code: string): string => {
  let out = "";
  let quote: string | null = null;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    const next = code[i + 1];
    if (quote) {
      out += c;
      if (c === "\\") {
        out += next ?? "";
        i++;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      out += c;
      continue;
    }
    if (c === "/" && next === "/") {
      out += "  ";
      i += 2;
      while (i < code.length && code[i] !== "\n") {
        out += " ";
        i++;
      }
      i--;
      continue;
    }
    if (c === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < code.length && !(code[i] === "*" && code[i + 1] === "/")) {
        out += code[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < code.length) {
        out += "  ";
        i++;
      }
      continue;
    }
    out += c;
  }
  return out;
};

const splitTopLevelPipes = (expr: string): string[] => {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
    else if (c === "|" && depth === 0) {
      parts.push(expr.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(expr.slice(start));
  return parts;
};

export const hasMethodCall = (expr: string, allowList: Set<string>): boolean => {
  const parts = splitTopLevelPipes(expr);
  for (let index = 0; index < parts.length; index++) {
    let segment = parts[index];
    if (index > 0) segment = segment.replace(/^\s*[A-Za-z_$][\w$]*/, "");
    const masked = maskStrings(segment);
    const call = /[A-Za-z_$][\w$]*\s*\(/g;
    let match: RegExpExecArray | null;
    while ((match = call.exec(masked)) !== null) {
      const name = match[0].replace(/\s*\($/, "");
      if (name === "$any" || allowList.has(name)) continue;
      return true;
    }
  }
  return false;
};

export const referencesIdentifier = (expr: string, name: string): boolean =>
  new RegExp(`\\b${escapeRegExp(name)}\\b`).test(maskStrings(expr));

export const isPureForward = (expr: string, name: string): boolean =>
  new RegExp(`^\\s*(?:this\\.)?${escapeRegExp(name)}\\s*(?:\\(\\s*\\))?\\s*$`).test(expr);

const readBalanced = (
  content: string,
  openIndex: number,
  open: string,
  close: string
): { value: string; end: number } | null => {
  if (content[openIndex] !== open) return null;
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < content.length; i++) {
    const c = content[i];
    if (quote) {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      continue;
    }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return { value: content.slice(openIndex + 1, i), end: i + 1 };
    }
  }
  return null;
};

const readQuoted = (
  content: string,
  start: number
): { text: string; index: number; end: number } | null => {
  let i = start;
  while (i < content.length && /\s/.test(content[i])) i++;
  if (content[i] !== "=") return null;
  i++;
  while (i < content.length && /\s/.test(content[i])) i++;
  const quote = content[i];
  if (quote !== '"' && quote !== "'") return null;
  const valueStart = i + 1;
  let j = valueStart;
  while (j < content.length && content[j] !== quote) {
    if (content[j] === "\\") j += 2;
    else j++;
  }
  return { text: content.slice(valueStart, j), index: valueStart, end: Math.min(content.length, j + 1) };
};

const readAttributeName = (content: string, start: number): { raw: string; end: number } | null => {
  if (content.startsWith("[(", start)) {
    const end = content.indexOf(")]", start + 2);
    if (end === -1) return null;
    return { raw: content.slice(start, end + 2), end: end + 2 };
  }
  const opener = content[start];
  if (opener === "[" || opener === "(") {
    const closer = opener === "[" ? "]" : ")";
    const end = content.indexOf(closer, start + 1);
    if (end === -1) return null;
    return { raw: content.slice(start, end + 1), end: end + 1 };
  }
  if (opener === "*" || /[A-Za-z_#]/.test(opener)) {
    let j = start + 1;
    while (j < content.length && /[\w:.-]/.test(content[j])) j++;
    return { raw: content.slice(start, j), end: j };
  }
  return null;
};

const classifyAttribute = (
  raw: string
): { kind: AttributePiece["kind"]; bindingName: string; attributeName: string } => {
  if (raw.startsWith("#")) return { kind: "ignore", bindingName: "", attributeName: raw.slice(1).toLowerCase() };
  if (raw.startsWith("[(") && raw.endsWith(")]")) {
    const bindingName = raw.slice(2, -2).trim();
    return { kind: "binding", bindingName, attributeName: bindingName.toLowerCase() };
  }
  if (raw.startsWith("(") && raw.endsWith(")")) {
    const bindingName = raw.slice(1, -1).trim();
    return { kind: "event", bindingName, attributeName: bindingName.toLowerCase() };
  }
  if (raw.startsWith("[") && raw.endsWith("]")) {
    const bindingName = raw.slice(1, -1).trim();
    return { kind: "binding", bindingName, attributeName: bindingName.toLowerCase() };
  }
  if (raw.startsWith("*")) {
    return { kind: "structural", bindingName: raw.slice(1), attributeName: raw.slice(1).toLowerCase() };
  }
  if (raw.startsWith("on-")) {
    const bindingName = raw.slice(3);
    return { kind: "event", bindingName, attributeName: bindingName.toLowerCase() };
  }
  if (raw.startsWith("bind-")) {
    const bindingName = raw.slice(5);
    return { kind: "binding", bindingName, attributeName: bindingName.toLowerCase() };
  }
  return { kind: "plain", bindingName: raw, attributeName: raw.toLowerCase() };
};

const interpolationSpans = (value: string, valueIndex: number): Array<{ index: number; text: string }> => {
  const spans: Array<{ index: number; text: string }> = [];
  let i = 0;
  while (i < value.length) {
    const start = value.indexOf("{{", i);
    if (start === -1) break;
    const expr = readBalanced(value, start + 1, "{", "}");
    if (!expr) break;
    const text = expr.value.startsWith("{") ? expr.value.slice(1) : expr.value;
    spans.push({ index: valueIndex + start, text });
    i = expr.end;
  }
  return spans;
};

export const collectTemplateExpressions = (content: string): TemplateExpression[] => {
  const expressions: TemplateExpression[] = [];
  const len = content.length;
  let i = 0;

  const pushExpr = (
    index: number,
    text: string,
    kind: TemplateExpressionKind,
    tagName: string,
    bindingName: string,
    attributeNames: string[]
  ) => {
    expressions.push({ index, text, kind, tagName, bindingName, attributeNames });
  };

  while (i < len) {
    if (content.startsWith("<!--", i)) {
      const end = content.indexOf("-->", i + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    if (content.startsWith("{{", i)) {
      const expr = readBalanced(content, i + 1, "{", "}");
      if (!expr) {
        i += 2;
        continue;
      }
      const text = expr.value.startsWith("{") ? expr.value.slice(1) : expr.value;
      pushExpr(i, text, "interpolation", "", "", []);
      i = expr.end;
      continue;
    }

    if (content[i] === "@") {
      const keyword = /^(?:if|else\s+if|for|switch|case)\b/.exec(content.slice(i));
      if (keyword) {
        let j = i + keyword[0].length;
        while (j < len && /\s/.test(content[j])) j++;
        if (content[j] === "(") {
          const expr = readBalanced(content, j, "(", ")");
          if (expr) {
            pushExpr(i, expr.value, "control", "", "", []);
            i = expr.end;
            continue;
          }
        }
      }
    }

    if (content[i] === "<") {
      const next = content[i + 1] ?? "";
      if (next === "!" || next === "/" || !/[A-Za-z]/.test(next)) {
        i++;
        continue;
      }
      i = scanTag(content, i, pushExpr);
      continue;
    }

    i++;
  }

  return expressions;
};

const scanTag = (
  content: string,
  start: number,
  pushExpr: (
    index: number,
    text: string,
    kind: TemplateExpressionKind,
    tagName: string,
    bindingName: string,
    attributeNames: string[]
  ) => void
): number => {
  let i = start + 1;
  const nameStart = i;
  while (i < content.length && /[\w:-]/.test(content[i])) i++;
  const tagName = content.slice(nameStart, i).toLowerCase();
  const attributes: AttributePiece[] = [];

  while (i < content.length) {
    while (i < content.length && /\s/.test(content[i])) i++;
    if (i >= content.length) break;
    if (content[i] === ">") {
      i++;
      break;
    }
    if (content[i] === "/" && content[i + 1] === ">") {
      i += 2;
      break;
    }

    const rawName = readAttributeName(content, i);
    if (!rawName) {
      i++;
      continue;
    }
    const classified = classifyAttribute(rawName.raw);
    const value = readQuoted(content, rawName.end);
    attributes.push({
      kind: classified.kind,
      bindingName: classified.bindingName,
      attributeName: classified.attributeName,
      value: value ? { text: value.text, index: value.index } : null,
    });
    const next = value ? value.end : rawName.end;
    i = next > i ? next : i + 1;
  }

  const attributeNames = attributes
    .map((attribute) => attribute.attributeName)
    .filter((name) => name.length > 0);

  for (const attribute of attributes) {
    if (!attribute.value) continue;
    if (attribute.kind === "binding" || attribute.kind === "structural" || attribute.kind === "event") {
      pushExpr(attribute.value.index, attribute.value.text, attribute.kind, tagName, attribute.bindingName, attributeNames);
      continue;
    }
    if (attribute.kind === "plain") {
      for (const span of interpolationSpans(attribute.value.text, attribute.value.index)) {
        pushExpr(span.index, span.text, "interpolation", tagName, "", attributeNames);
      }
    }
  }

  return i;
};

export const lineAt = (content: string, index: number, baseLine: number): number =>
  baseLine + content.slice(0, Math.max(0, index)).split("\n").length - 1;
