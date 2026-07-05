"use client";

import { Suspense, useMemo, useState } from "react";
import { knowledgeById, knowledgeCatalog, type KnowledgeManifest } from "./knowledge/registry";

function EmptyStage({ onPick }: { onPick: (demo: KnowledgeManifest) => void }) {
  return (
    <div className="empty-stage">
      <div className="empty-constellation" aria-hidden="true">
        <i /><i /><i /><i /><span>＋</span>
      </div>
      <span className="eyebrow">KNOWLEDGE DEMO WORKSPACE</span>
      <h2>选择一个知识点，打开它的专属演示</h2>
      <p>每个知识点都使用最适合它的表达方式：实验、参数图、词源树或组合棋盘。</p>
      <div className="empty-shortcuts">
        {knowledgeCatalog.map((demo) => (
          <button key={demo.id} onClick={() => onPick(demo)}>
            <span style={{ background: demo.soft, color: demo.color }}>{demo.icon}</span>
            <strong>{demo.title}</strong>
            <small>{demo.subject}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selectedModule = selectedId ? knowledgeById.get(selectedId) ?? null : null;
  const selected = selectedModule?.manifest ?? null;
  const SelectedDemo = selectedModule?.Component ?? null;
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return knowledgeCatalog;
    return knowledgeCatalog.filter((demo) =>
      [demo.title, demo.subtitle, demo.subject, ...demo.keywords].some((value) => value.toLowerCase().includes(needle)),
    );
  }, [query]);

  function pickDemo(demo: KnowledgeManifest) {
    setSelectedId(demo.id);
    setQuery(demo.title);
    setMenuOpen(false);
  }

  function resetWorkspace() {
    setSelectedId(null);
    setQuery("");
    setMenuOpen(false);
  }

  return (
    <main className="lab-app">
      <header className="lab-topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span><strong>KID VIBE</strong><small>知识演示工作台</small></span>
        </div>
        <div className="topbar-note"><i /> STATIC LAB · 无 Agent / 无 API</div>
      </header>

      <section className="finder-section">
        <div className="finder-copy">
          <span className="eyebrow">FIND A KNOWLEDGE POINT</span>
          <h1>今天想把哪个知识点“动起来”？</h1>
          <p>搜索或从下拉列表里选择，下面的工作台会变成它最合适的样子。</p>
        </div>

        <div className="finder-wrap">
          <div className={`search-box ${menuOpen ? "open" : ""}`}>
            <span className="search-icon">⌕</span>
            <input
              value={query}
              onChange={(event) => { setQuery(event.target.value); setMenuOpen(true); }}
              onFocus={() => setMenuOpen(true)}
              onKeyDown={(event) => { if (event.key === "Escape") setMenuOpen(false); }}
              placeholder="搜索：浮力、三角函数、词根、遗传……"
              aria-label="搜索知识演示"
              role="combobox"
              aria-expanded={menuOpen}
              aria-controls="demo-search-menu"
            />
            {query ? <button className="clear-query" onClick={resetWorkspace} aria-label="清空搜索">×</button> : null}
            <button className="dropdown-toggle" onClick={() => setMenuOpen((open) => !open)} aria-label="打开知识点列表">⌄</button>
          </div>

          {menuOpen ? (
            <div className="search-menu" id="demo-search-menu" role="listbox">
              <div className="menu-label"><span>可用知识演示</span><b>{filtered.length}</b></div>
              {filtered.length ? filtered.map((demo) => (
                <button key={demo.id} onClick={() => pickDemo(demo)} role="option" aria-selected={selectedId === demo.id}>
                  <span className="menu-demo-icon" style={{ background: demo.soft, color: demo.color }}>{demo.icon}</span>
                  <span><strong>{demo.title}</strong><small>{demo.subtitle}</small></span>
                  <em>{demo.subject}</em>
                </button>
              )) : <p className="no-results">暂时没有匹配项，试试“浮力”或“英语”。</p>}
            </div>
          ) : null}
        </div>

        <div className="quick-picks">
          <span>快速选择</span>
          {knowledgeCatalog.map((demo) => <button key={demo.id} onClick={() => pickDemo(demo)}>{demo.icon} {demo.title}</button>)}
        </div>
      </section>

      <section className={`operation-stage ${selected ? "has-demo" : ""}`}>
        <div className="stage-bar">
          <span><i className={selected ? "ready" : ""} /> 操作面板</span>
          <strong>{selected ? `${selected.subject} / ${selected.title}` : "等待选择知识点"}</strong>
          {selected ? <button onClick={resetWorkspace}>关闭演示 ×</button> : <small>SELECT TO START</small>}
        </div>
        <div className="stage-content">
          {!selected ? <EmptyStage onPick={pickDemo} /> : null}
          {SelectedDemo ? (
            <Suspense fallback={<div className="empty-stage"><p>正在加载知识演示…</p></div>}>
              <SelectedDemo />
            </Suspense>
          ) : null}
        </div>
      </section>
    </main>
  );
}
