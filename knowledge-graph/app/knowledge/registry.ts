/// <reference types="vite/client" />

import { lazy, type ComponentType } from "react";
import type { KnowledgeDemoModule, KnowledgeManifest } from "./types";

type ManifestExport = { default: KnowledgeManifest };
type DemoExport = { default: ComponentType };

const manifestFiles = import.meta.glob("./*/manifest.ts", { eager: true }) as Record<string, ManifestExport>;
const demoFiles = import.meta.glob<DemoExport>("./*/Demo.tsx");

function folderFrom(path: string) {
  const match = path.match(/^\.\/([^/]+)\/manifest\.ts$/);
  if (!match) throw new Error(`无法识别知识点目录：${path}`);
  return match[1];
}

function buildRegistry(): KnowledgeDemoModule[] {
  const seen = new Set<string>();

  return Object.entries(manifestFiles)
    .map(([manifestPath, module]) => {
      const folder = folderFrom(manifestPath);
      const manifest = module.default;
      const demoPath = `./${folder}/Demo.tsx`;
      const loadDemo = demoFiles[demoPath];

      if (!manifest) throw new Error(`${manifestPath} 必须 default export 一个 manifest`);
      if (manifest.id !== folder) throw new Error(`${manifestPath} 的 id 必须与目录名 ${folder} 一致`);
      if (seen.has(manifest.id)) throw new Error(`知识点 id 重复：${manifest.id}`);
      if (!loadDemo) throw new Error(`${folder} 缺少 Demo.tsx`);

      seen.add(manifest.id);
      return { manifest, Component: lazy(loadDemo) };
    })
    .sort((a, b) => (a.manifest.order ?? 9999) - (b.manifest.order ?? 9999) || a.manifest.title.localeCompare(b.manifest.title, "zh-CN"));
}

export const knowledgeModules = buildRegistry();
export const knowledgeCatalog = knowledgeModules.map(({ manifest }) => manifest);
export const knowledgeById = new Map(knowledgeModules.map((module) => [module.manifest.id, module]));

export type { KnowledgeManifest } from "./types";
