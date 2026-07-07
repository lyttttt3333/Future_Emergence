import type { ComponentType, LazyExoticComponent } from "react";

export type KnowledgeRelations = {
  prerequisites?: string[];
  related?: string[];
  next?: string[];
};

export type KnowledgeManifest = {
  id: string;
  order?: number;
  title: string;
  subtitle: string;
  subject: string;
  icon: string;
  color: string;
  soft: string;
  keywords: string[];
  grade?: string[];
  objectives?: string[];
  relations?: KnowledgeRelations;
};

export type KnowledgeDemoModule = {
  manifest: KnowledgeManifest;
  Component: LazyExoticComponent<ComponentType>;
};
