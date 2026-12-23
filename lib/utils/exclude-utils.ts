import fs from "fs";
import path from "path";
import { SourceLocation, TSXFile } from "../types";

const EXCLUDED_DIRS = new Set(["node_modules", "dist", "out-tsc", "test", "e2e", "tests", "__tests__", "specs", "__specs__", "fixtures", "__fixtures__", "coverage", ".git", ".svn", ".hg", ".idea", ".vscode", ".cache", ".next", ".nuxt", "build", "public", "cypress", "tmp", "temp", ".temp", ".cache-loader", ".parcel-cache", ".turbo", ".vercel", ".output", ".serverless", ".firebase", ".netlify", ".vercel_build_output", ".vercel_build_cache"]);
const SOURCE_EXTENSIONS = [".js", ".jsx", ".ts", ".tsx"];
const SUPPORTED_EXTENSIONS = [...SOURCE_EXTENSIONS, ".html"];

export const isSupportedSourceFile = (filePath: string): boolean =>
  SOURCE_EXTENSIONS.some((extension) => filePath.toLowerCase().endsWith(extension));

export const isSupportedInputFile = (filePath: string): boolean =>
  SUPPORTED_EXTENSIONS.some((extension) => filePath.toLowerCase().endsWith(extension));

export const isSpecFile = (filePath: string): boolean => {
  const base = filePath.replace(/\\/g, "/").split("/").pop() ?? filePath;
  const normalizedBase = base.toLowerCase();
  return (
    normalizedBase.includes(".test.") ||
    normalizedBase.includes(".spec.") ||
    normalizedBase.endsWith(".e2e-spec.ts")
  );
};

export const isExcludedPath = (filePath: string): boolean => {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  if (isSpecFile(filePath)) return true;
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
