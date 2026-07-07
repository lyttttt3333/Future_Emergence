import { access, mkdir, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function option(name) {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hasFlag(name) {
  return process.argv.includes("--" + name);
}

function printHelp() {
  console.log([
    "创建一个可被平台自动发现的知识点目录：",
    "",
    "npm run knowledge:new -- --id lever --title 杠杆实验室 --subject 物理",
    "",
    "可选参数：",
    "  --icon ⚖",
    "  --keywords 杠杆,力臂,平衡",
    "  --dry-run",
  ].join("\n"));
}

if (hasFlag("help")) {
  printHelp();
  process.exit(0);
}

const id = option("id");
const title = option("title");
const subject = option("subject");
const icon = option("icon") || "✦";
const keywords = (option("keywords") || title || "").split(",").map((value) => value.trim()).filter(Boolean);
const dryRun = hasFlag("dry-run");

if (!id || !title || !subject) {
  printHelp();
  throw new Error("必须提供 --id、--title 和 --subject");
}

if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) {
  throw new Error("id 必须使用小写 kebab-case，例如 lever-balance");
}

const componentName = id.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join("") + "Demo";
const targetDir = join(projectRoot, "app", "knowledge", id);
const files = new Map([
  ["manifest.ts", [
    'import type { KnowledgeManifest } from "../types";',
    "",
    "export default {",
    "  id: " + JSON.stringify(id) + ",",
    "  title: " + JSON.stringify(title) + ",",
    "  subtitle: " + JSON.stringify("用最适合这个知识点的互动方式解释核心概念") + ",",
    "  subject: " + JSON.stringify(subject) + ",",
    "  icon: " + JSON.stringify(icon) + ",",
    '  color: "#4f6f9f",',
    '  soft: "#edf2fa",',
    "  keywords: " + JSON.stringify(keywords) + ",",
    "  grade: [],",
    "  objectives: [],",
    "  relations: { prerequisites: [], related: [], next: [] },",
    "} satisfies KnowledgeManifest;",
    "",
  ].join("\n")],
  ["Demo.tsx", [
    '"use client";',
    "",
    'import styles from "./styles.module.css";',
    "",
    "export default function " + componentName + "() {",
    "  return (",
    '    <section className={styles.demo}>',
    '      <span className={styles.subject}>{' + JSON.stringify(subject) + "}</span>",
    "      <h2>{" + JSON.stringify(title) + "}</h2>",
    "      <p>把这里改造成最适合这个知识点的互动演示，不要只复制通用卡片。</p>",
    '      <div className={styles.workspace}>在这里实现操作、反馈和知识解释。</div>',
    "    </section>",
    "  );",
    "}",
    "",
  ].join("\n")],
  ["styles.module.css", [
    ".demo {",
    "  padding: clamp(20px, 4vw, 48px);",
    "}",
    "",
    ".subject {",
    "  color: #4f6f9f;",
    "  font-size: 12px;",
    "  font-weight: 900;",
    "  letter-spacing: .12em;",
    "}",
    "",
    ".workspace {",
    "  min-height: 320px;",
    "  margin-top: 24px;",
    "  padding: 24px;",
    "  border: 1px solid #d9e1ec;",
    "  border-radius: 18px;",
    "  background: #f7f9fc;",
    "}",
    "",
  ].join("\n")],
  ["README.md", [
    "# " + title,
    "",
    "- ID: " + id,
    "- 学科: " + subject,
    "- 状态: 待完善",
    "",
    "## 贡献说明",
    "",
    "请在本目录内完成交互、计算逻辑、局部样式和知识关系。正常情况下不要修改主页面或其他知识点。",
    "",
  ].join("\n")],
]);

try {
  await access(targetDir, constants.F_OK);
  throw new Error("目录已经存在：" + targetDir);
} catch (error) {
  if (error && error.code !== "ENOENT") throw error;
}

if (dryRun) {
  console.log("将创建 " + targetDir);
  for (const name of files.keys()) console.log("  - " + name);
  process.exit(0);
}

await mkdir(targetDir, { recursive: false });
for (const [name, content] of files) {
  await writeFile(join(targetDir, name), content, "utf8");
}

console.log("已创建知识点目录：" + targetDir);
console.log("下一步：完善 Demo.tsx 和 manifest.ts，然后运行 npm run knowledge:check");
