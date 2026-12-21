import fs from "fs";
import path from "path";
import { SourceLocation, TSXFile } from "../types";

const EXCLUDED_DIRS = new Set(["node_modules", "dist", "out-tsc"]);

export const isExcludedPath = (filePath: string): boolean => {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  const base = normalized.split("/").pop() ?? normalized;
  if (base.endsWith(".spec.ts") || base.endsWith(".spec.tsx")) return true;
  return normalized.split("/").some((segment) => EXCLUDED_DIRS.has(segment));
};

export const filterAnalyzableFiles = (files: TSXFile[]): TSXFile[] =>
  files.filter((file) => !isExcludedPath(file.path));

export const samePath = (left: string, right: string): boolean => {
  const a = path.resolve(left);
  const b = path.resolve(right);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
};

export const findFileByPath = (files: TSXFile[] | undefined, target: string): TSXFile | undefined =>
  files?.find((file) => samePath(file.path, target));

export const readTextFile = (filePath: string): string | null => {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
};

export const loadRelativeFile = (
  from: TSXFile,
  relativePath: string,
  allFiles?: TSXFile[]
): { path: string; content: string } | null => {
  const absolute = path.resolve(path.dirname(from.path), relativePath);
  const loaded = findFileByPath(allFiles, absolute);
  if (loaded) return { path: loaded.path, content: loaded.content };
  const content = readTextFile(absolute);
  if (content == null) return null;
  return { path: absolute, content };
};

export const uniqueLocations = (locations: SourceLocation[]): SourceLocation[] => {
  const seen = new Set<string>();
  const unique: SourceLocation[] = [];
  for (const location of locations) {
    const key = `${location.path ?? ""}:${location.start ?? ""}:${location.end ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(location);
  }
  return unique;
};
