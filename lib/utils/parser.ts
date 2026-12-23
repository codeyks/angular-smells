import { parse, ParseResult } from "@babel/parser";
import { TSXFile } from "../types";
import { File } from "@babel/types";
import { isSupportedSourceFile } from "./exclude-utils";

export function parseAST(file: TSXFile): ParseResult<File> | null {
  if (!isSupportedSourceFile(file.path)) {
    return null;
  }

  try {
    return parse(file.content, {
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
  } catch {
    return null;
  }
}