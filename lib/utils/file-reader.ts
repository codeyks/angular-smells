import { promises as fs } from "fs";
import path from "path";
import { TSXFile } from "../types";
import { isExcludedPath, isSpecFile, isSupportedInputFile } from "./exclude-utils";

const isValidPath = async (inputPath: string): Promise<boolean> => {
  return await fs.stat(inputPath).then(() => true).catch(() => false);
}

type LineRange = { 
  startLine: number, 
  endLine: number
};

export const readFile = async (
  filePath: string,
  range?: LineRange
): Promise<TSXFile> => {
  const content = await fs.readFile(filePath, "utf-8");

  if (range) {
    return { 
      path: filePath, 
      content: content.split("\n").slice(range.startLine - 1, range.endLine).join("\n") 
    };
  }

  return { path: filePath, content };
}

const readDirectory = async (dirPath: string): Promise<TSXFile[]> => {
  const filePaths: string[] = [];
  const directories = [dirPath];

  while (directories.length > 0) {
    const currentDirectory = directories.pop()!;
    const entries = await fs.readdir(currentDirectory, {
      withFileTypes: true,
    });

    for (const entry of entries) {
      const fullPath = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        if (!isExcludedPath(fullPath)) directories.push(fullPath);
      } else if (
        entry.isFile() &&
        isSupportedInputFile(entry.name) &&
        !isSpecFile(entry.name)
      ) {
        filePaths.push(fullPath);
      }
    }
  }

  const files = new Array<TSXFile>(filePaths.length);
  let nextFileIndex = 0;
  const readNextFile = async () => {
    while (nextFileIndex < filePaths.length) {
      const index = nextFileIndex++;
      files[index] = await readFile(filePaths[index]);
    }
  };
  const workerCount = Math.min(16, filePaths.length);

  await Promise.all(
    Array.from({ length: workerCount }, () => readNextFile())
  );
  return files;
};

export async function readFiles(inputPath: string): Promise<TSXFile[]> {
  if (!(await isValidPath(inputPath))) {
    console.log("Please provide a valid directory");
    return [];
  }

  const stats = await fs.stat(inputPath);

  if (stats.isFile() && isSupportedInputFile(inputPath) && !isSpecFile(inputPath)) {
    return [await readFile(inputPath)];
  }

  if (stats.isDirectory()) {
    return readDirectory(inputPath);
  }

  console.log("The provided path is neither a supported file or a directory");
  return [];
}
