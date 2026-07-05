import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const knowledgeRoot = join(projectRoot, "app", "knowledge");
const requiredFiles = ["manifest.ts", "Demo.tsx", "styles.module.css", "README.md"];
const requiredManifestFields = ["id", "title", "subtitle", "subject", "icon", "color", "soft", "keywords"];
const forbiddenPatterns = [
  ["fetch 网络请求", /\bfetch\s*\(/],
  ["axios 网络请求", /\baxios\b/],
  ["WebSocket", /\bWebSocket\b/],
  ["EventSource", /\bEventSource\b/],
  ["环境变量", /\bprocess\.env\b/],
  ["疑似密钥", /\bsk-[A-Za-z0-9_-]{20,}\b/],
];

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return [".ts", ".tsx", ".js", ".jsx"].includes(extname(entry.name)) ? [path] : [];
  }));
  return nested.flat();
}

const entries = await readdir(knowledgeRoot, { withFileTypes: true });
const folders = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith("_")).map((entry) => entry.name).sort();
const seen = new Set();
const errors = [];

for (const folder of folders) {
  const dir = join(knowledgeRoot, folder);
  let manifestSource = "";

  for (const requiredFile of requiredFiles) {
    try {
      const source = await readFile(join(dir, requiredFile), "utf8");
      if (requiredFile === "manifest.ts") manifestSource = source;
    } catch {
      errors.push(folder + " 缺少 " + requiredFile);
    }
  }

  if (manifestSource) {
    const id = manifestSource.match(/\bid\s*:\s*["']([^"']+)["']/)?.[1];
    if (!id) errors.push(folder + " 的 manifest.ts 缺少字符串 id");
    if (id && id !== folder) errors.push(folder + " 的 id 必须与目录名一致");
    if (id && seen.has(id)) errors.push("知识点 id 重复：" + id);
    if (id) seen.add(id);

    for (const field of requiredManifestFields) {
      if (!new RegExp("\\b" + field + "\\s*:").test(manifestSource)) {
        errors.push(folder + " 的 manifest.ts 缺少 " + field);
      }
    }
  }

  for (const file of await sourceFiles(dir)) {
    const source = await readFile(file, "utf8");
    for (const [label, pattern] of forbiddenPatterns) {
      if (pattern.test(source)) errors.push(file.slice(projectRoot.length + 1) + " 包含不允许的 " + label);
    }
  }
}

if (!folders.length) errors.push("没有找到任何知识点目录");

if (errors.length) {
  console.error("知识点校验失败：\n- " + errors.join("\n- "));
  process.exit(1);
}

console.log("知识点校验通过：" + folders.length + " 个模块，四个必需文件完整，id 唯一，无网络请求或密钥。");
