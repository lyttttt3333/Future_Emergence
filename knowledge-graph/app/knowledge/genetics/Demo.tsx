"use client";

import type { CSSProperties } from "react";
import { useState } from "react";

type Genotype = "AA" | "Aa" | "aa";

const genotypeOptions: { value: Genotype; label: string; trait: string }[] = [
  { value: "AA", label: "AA", trait: "显性纯合" },
  { value: "Aa", label: "Aa", trait: "显性杂合" },
  { value: "aa", label: "aa", trait: "隐性纯合" },
];

function gametes(genotype: Genotype): [string, string] {
  return [genotype[0], genotype[1]];
}

function childGenotype(first: string, second: string): Genotype {
  if (first === "A" && second === "A") return "AA";
  if (first === "a" && second === "a") return "aa";
  return "Aa";
}

export default function GeneticsDemo() {
  const [parentOne, setParentOne] = useState<Genotype>("Aa");
  const [parentTwo, setParentTwo] = useState<Genotype>("Aa");
  const firstGametes = gametes(parentOne);
  const secondGametes = gametes(parentTwo);
  const children = firstGametes.flatMap((first) => secondGametes.map((second) => childGenotype(first, second)));
  const counts = children.reduce<Record<Genotype, number>>((result, value) => {
    result[value] += 1;
    return result;
  }, { AA: 0, Aa: 0, aa: 0 });
  const dominant = children.filter((value) => value.includes("A")).length;

  return (
    <section className="demo genetics-demo">
      <div className="demo-title-row genetics-title">
        <div><span className="eyebrow genetics-eyebrow">BIOLOGY · MENDELIAN GENETICS</span><h2>遗传组合棋盘</h2><p>选择父母的基因型，用孟德尔方格推演四种后代组合。</p></div>
        <div className="trait-legend"><span><i className="dominant-dot" />A 显性：紫花</span><span><i />a 隐性：白花</span></div>
      </div>

      <div className="genetics-layout">
        <div className="parent-lab">
          <div className="parent-selector">
            <div className="parent-avatar"><span>♀</span><i className={parentOne.includes("A") ? "purple-flower" : "white-flower"}>✿</i></div>
            <p><small>PARENT 01</small><strong>亲本一</strong></p>
            <div className="genotype-buttons">{genotypeOptions.map((option) => <button className={option.value === parentOne ? "active" : ""} key={option.value} onClick={() => setParentOne(option.value)}><strong>{option.label}</strong><small>{option.trait}</small></button>)}</div>
          </div>
          <div className="cross-symbol">×</div>
          <div className="parent-selector">
            <div className="parent-avatar"><span>♂</span><i className={parentTwo.includes("A") ? "purple-flower" : "white-flower"}>✿</i></div>
            <p><small>PARENT 02</small><strong>亲本二</strong></p>
            <div className="genotype-buttons">{genotypeOptions.map((option) => <button className={option.value === parentTwo ? "active" : ""} key={option.value} onClick={() => setParentTwo(option.value)}><strong>{option.label}</strong><small>{option.trait}</small></button>)}</div>
          </div>
        </div>

        <div className="punnett-card">
          <div className="punnett-heading"><span>PUNNETT SQUARE</span><strong>{parentOne} × {parentTwo}</strong></div>
          <div className="punnett-grid">
            <div className="punnett-corner"><span>♀</span><b>♂</b></div>
            {secondGametes.map((gene, index) => <div className="gamete-label top" key={`top-${index}`}>{gene}</div>)}
            {firstGametes.map((first, row) => (
              <div className="punnett-row" key={`row-${row}`}>
                <div className="gamete-label side">{first}</div>
                {secondGametes.map((second, column) => {
                  const result = childGenotype(first, second);
                  return <div className={`offspring-cell ${result.includes("A") ? "dominant" : "recessive"}`} key={`${row}-${column}`}><span>{result.includes("A") ? "✿" : "❀"}</span><strong>{result}</strong><small>{result.includes("A") ? "紫花" : "白花"}</small></div>;
                })}
              </div>
            ))}
          </div>
        </div>

        <aside className="genetics-results">
          <span className="result-kicker">OFFSPRING · 后代概率</span>
          <div className="phenotype-ring" style={{ "--dominant-percent": `${dominant * 25}%` } as CSSProperties}><div><strong>{dominant * 25}%</strong><small>显性性状</small></div></div>
          <div className="genotype-result-list">{(Object.keys(counts) as Genotype[]).map((genotype) => <div key={genotype}><span>{genotype}</span><i><b style={{ width: `${counts[genotype] * 25}%` }} /></i><strong>{counts[genotype] * 25}%</strong></div>)}</div>
          <div className="genetics-note"><span>🧬</span><p><strong>这是概率，不是保证</strong><small>每一个后代都是一次独立组合；4 格表示所有等可能组合，并不表示一定出生 4 个后代。</small></p></div>
        </aside>
      </div>
    </section>
  );
}
