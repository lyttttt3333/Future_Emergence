"use client";

import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useRef, useState } from "react";

type RootKey = "spect" | "port" | "dict";
type WordForm = { word: string; type: string; definition: string; parts: string[]; meanings: string[]; sentence: string };
type FamilyWord = { word: string; parts: string[]; meanings: string[]; definition: string; sentence: string; forms: WordForm[] };
type RootFamily = { root: string; meaning: string; origin: string; memory: string; words: FamilyWord[] };

const rootFamilies: Record<RootKey, RootFamily> = {
  spect: {
    root: "spect", meaning: "看", origin: "来自拉丁语 specere：to look", memory: "spectacles 是眼镜——戴上它，才能“看”清。",
    words: [
      { word: "inspect", parts: ["in-", "spect"], meanings: ["向内", "看"], definition: "检查；仔细查看", sentence: "The mechanic inspected the bike.", forms: [
        { word: "inspection", type: "名词", definition: "检查；检验", parts: ["in-", "spect", "-ion"], meanings: ["向内", "看", "行为/结果"], sentence: "The bridge passed its safety inspection." },
        { word: "inspector", type: "人物名词", definition: "检查员；巡视员", parts: ["in-", "spect", "-or"], meanings: ["向内", "看", "做事的人"], sentence: "The inspector checked every room." },
        { word: "inspectable", type: "形容词", definition: "可检查的", parts: ["in-", "spect", "-able"], meanings: ["向内", "看", "能够"], sentence: "Each part is easily inspectable." },
        { word: "reinspect", type: "动词", definition: "重新检查", parts: ["re-", "in-", "spect"], meanings: ["再次", "向内", "看"], sentence: "Engineers will reinspect the machine." },
        { word: "inspected", type: "过去分词", definition: "被检查过的", parts: ["in-", "spect", "-ed"], meanings: ["向内", "看", "已经"], sentence: "The inspected bags were marked." },
      ] },
      { word: "respect", parts: ["re-", "spect"], meanings: ["回头、再次", "看"], definition: "尊重；重视", sentence: "We respect people by seeing their value.", forms: [
        { word: "respectful", type: "形容词", definition: "尊重人的；有礼貌的", parts: ["re-", "spect", "-ful"], meanings: ["再次", "看", "充满"], sentence: "Use a respectful tone in class." },
        { word: "respectfully", type: "副词", definition: "尊重地；礼貌地", parts: ["respect", "-ful", "-ly"], meanings: ["尊重", "充满", "以……方式"], sentence: "She listened respectfully." },
        { word: "respectable", type: "形容词", definition: "值得尊敬的；体面的", parts: ["re-", "spect", "-able"], meanings: ["再次", "看", "值得"], sentence: "He earned a respectable score." },
        { word: "disrespect", type: "名词/动词", definition: "不尊重；无礼", parts: ["dis-", "respect"], meanings: ["否定", "尊重"], sentence: "Interrupting can show disrespect." },
      ] },
      { word: "spectator", parts: ["spect", "-ator"], meanings: ["看", "做……的人"], definition: "观众；观看者", sentence: "The spectators cheered for the runners.", forms: [
        { word: "spectacle", type: "名词", definition: "壮观景象；表演", parts: ["spect", "-acle"], meanings: ["看", "事物"], sentence: "The fireworks were a spectacle." },
        { word: "spectacular", type: "形容词", definition: "壮观的；精彩的", parts: ["spect", "-acular"], meanings: ["看", "具有……特点"], sentence: "We saw a spectacular sunset." },
        { word: "spectacularly", type: "副词", definition: "壮观地；惊人地", parts: ["spectacular", "-ly"], meanings: ["壮观", "以……方式"], sentence: "The experiment worked spectacularly." },
        { word: "spectatorship", type: "名词", definition: "观看者身份；观众群", parts: ["spectator", "-ship"], meanings: ["观众", "身份/状态"], sentence: "Online spectatorship grew quickly." },
      ] },
      { word: "prospect", parts: ["pro-", "spect"], meanings: ["向前", "看"], definition: "前景；展望", sentence: "The prospect of a trip made her smile.", forms: [
        { word: "prospective", type: "形容词", definition: "未来的；预期的", parts: ["pro-", "spect", "-ive"], meanings: ["向前", "看", "具有……性质"], sentence: "Prospective students visited the school." },
        { word: "prospector", type: "人物名词", definition: "勘探者；探矿者", parts: ["pro-", "spect", "-or"], meanings: ["向前", "看", "做事的人"], sentence: "The prospector searched for gold." },
        { word: "prospecting", type: "名词", definition: "勘探；寻找机会", parts: ["prospect", "-ing"], meanings: ["勘探", "过程"], sentence: "Data prospecting can reveal patterns." },
        { word: "prospectus", type: "名词", definition: "计划书；招生简章", parts: ["pro-", "spect", "-us"], meanings: ["向前", "看", "事物"], sentence: "Read the course prospectus first." },
      ] },
    ],
  },
  port: {
    root: "port", meaning: "搬运、携带", origin: "来自拉丁语 portare：to carry", memory: "港口 port 是货物被搬进搬出的地方。",
    words: [
      { word: "transport", parts: ["trans-", "port"], meanings: ["穿过", "搬运"], definition: "运输；运送", sentence: "Trains transport people between cities.", forms: [
        { word: "transportation", type: "名词", definition: "交通；运输", parts: ["trans-", "port", "-ation"], meanings: ["穿过", "搬运", "行为"], sentence: "Public transportation saves energy." },
        { word: "transporter", type: "人物/工具名词", definition: "运输者；运输设备", parts: ["transport", "-er"], meanings: ["运输", "做事者"], sentence: "A transporter moved the spacecraft." },
        { word: "transportable", type: "形容词", definition: "可运输的", parts: ["transport", "-able"], meanings: ["运输", "能够"], sentence: "The shelter is transportable." },
        { word: "transported", type: "过去分词", definition: "被运送的", parts: ["transport", "-ed"], meanings: ["运输", "已经"], sentence: "The goods were transported by rail." },
      ] },
      { word: "import", parts: ["im-", "port"], meanings: ["向内", "搬运"], definition: "进口；输入", sentence: "The country imports coffee beans.", forms: [
        { word: "importer", type: "人物名词", definition: "进口商", parts: ["import", "-er"], meanings: ["进口", "做事者"], sentence: "The importer checks each shipment." },
        { word: "importation", type: "名词", definition: "进口；引入", parts: ["im-", "port", "-ation"], meanings: ["向内", "搬运", "行为"], sentence: "Importation requires documents." },
        { word: "imported", type: "形容词", definition: "进口的", parts: ["import", "-ed"], meanings: ["进口", "已经"], sentence: "These are imported oranges." },
        { word: "reimport", type: "动词", definition: "重新进口", parts: ["re-", "im-", "port"], meanings: ["再次", "向内", "搬运"], sentence: "The gallery may reimport the painting." },
      ] },
      { word: "export", parts: ["ex-", "port"], meanings: ["向外", "搬运"], definition: "出口；输出", sentence: "The farm exports fruit overseas.", forms: [
        { word: "exporter", type: "人物名词", definition: "出口商", parts: ["export", "-er"], meanings: ["出口", "做事者"], sentence: "The exporter packed the tea." },
        { word: "exportation", type: "名词", definition: "出口；输出", parts: ["ex-", "port", "-ation"], meanings: ["向外", "搬运", "行为"], sentence: "Exportation supports local farms." },
        { word: "exportable", type: "形容词", definition: "可出口的", parts: ["export", "-able"], meanings: ["出口", "能够"], sentence: "Only certified goods are exportable." },
        { word: "re-export", type: "动词", definition: "转口；再出口", parts: ["re-", "ex-", "port"], meanings: ["再次", "向外", "搬运"], sentence: "The hub can re-export the cargo." },
      ] },
      { word: "portable", parts: ["port", "-able"], meanings: ["携带", "能够"], definition: "便携的", sentence: "This portable speaker fits in a bag.", forms: [
        { word: "portability", type: "名词", definition: "便携性", parts: ["port", "-able", "-ity"], meanings: ["携带", "能够", "性质"], sentence: "Portability matters for laptops." },
        { word: "portably", type: "副词", definition: "以便携方式", parts: ["portable", "-ly"], meanings: ["便携", "以……方式"], sentence: "The kit is designed portably." },
        { word: "nonportable", type: "形容词", definition: "不可便携的", parts: ["non-", "port", "-able"], meanings: ["否定", "携带", "能够"], sentence: "The machine is nonportable." },
        { word: "deportable", type: "形容词", definition: "可被驱逐出境的", parts: ["de-", "port", "-able"], meanings: ["离开", "搬运", "能够"], sentence: "The term appears in legal writing." },
      ] },
    ],
  },
  dict: {
    root: "dict", meaning: "说、宣布", origin: "来自拉丁语 dicere：to say", memory: "dictation 是听写——老师“说”，你来写。",
    words: [
      { word: "predict", parts: ["pre-", "dict"], meanings: ["预先", "说"], definition: "预测；预言", sentence: "Can you predict tomorrow's weather?", forms: [
        { word: "prediction", type: "名词", definition: "预测；预言", parts: ["pre-", "dict", "-ion"], meanings: ["预先", "说", "结果"], sentence: "Her prediction was correct." },
        { word: "predictor", type: "人物/工具名词", definition: "预测者；预测因子", parts: ["predict", "-or"], meanings: ["预测", "做事者"], sentence: "Rainfall is a useful predictor." },
        { word: "predictable", type: "形容词", definition: "可预测的", parts: ["predict", "-able"], meanings: ["预测", "能够"], sentence: "The pattern is predictable." },
        { word: "unpredictable", type: "形容词", definition: "不可预测的", parts: ["un-", "predict", "-able"], meanings: ["否定", "预测", "能够"], sentence: "Mountain weather is unpredictable." },
      ] },
      { word: "dictate", parts: ["dict", "-ate"], meanings: ["说", "使、做"], definition: "口述；命令", sentence: "She dictated a note to the assistant.", forms: [
        { word: "dictation", type: "名词", definition: "听写；口述", parts: ["dict", "-ation"], meanings: ["说", "行为"], sentence: "We have English dictation today." },
        { word: "dictator", type: "人物名词", definition: "独裁者；发号施令者", parts: ["dict", "-ator"], meanings: ["说令", "做事者"], sentence: "A dictator holds unchecked power." },
        { word: "dictatorial", type: "形容词", definition: "专横的；独裁的", parts: ["dictator", "-ial"], meanings: ["独裁者", "具有……性质"], sentence: "The manager sounded dictatorial." },
        { word: "dictated", type: "过去分词", definition: "被口述或决定的", parts: ["dictate", "-ed"], meanings: ["口述", "已经"], sentence: "The route was dictated by weather." },
      ] },
      { word: "contradict", parts: ["contra-", "dict"], meanings: ["相反", "说"], definition: "反驳；与……矛盾", sentence: "The two reports contradict each other.", forms: [
        { word: "contradiction", type: "名词", definition: "矛盾；反驳", parts: ["contra-", "dict", "-ion"], meanings: ["相反", "说", "结果"], sentence: "There is a contradiction in the story." },
        { word: "contradictory", type: "形容词", definition: "相互矛盾的", parts: ["contradict", "-ory"], meanings: ["反驳", "具有……性质"], sentence: "The clues are contradictory." },
        { word: "self-contradictory", type: "形容词", definition: "自相矛盾的", parts: ["self-", "contra-", "dict"], meanings: ["自己", "相反", "说"], sentence: "The claim is self-contradictory." },
        { word: "contradicted", type: "过去分词", definition: "被反驳的", parts: ["contradict", "-ed"], meanings: ["反驳", "已经"], sentence: "The rumor was contradicted by evidence." },
      ] },
      { word: "verdict", parts: ["ver-", "dict"], meanings: ["真实", "说"], definition: "裁决；结论", sentence: "The jury returned a verdict.", forms: [
        { word: "verdicts", type: "复数名词", definition: "多项裁决", parts: ["verdict", "-s"], meanings: ["裁决", "复数"], sentence: "The two verdicts were different." },
        { word: "verdictive", type: "形容词", definition: "裁断性的", parts: ["ver-", "dict", "-ive"], meanings: ["真实", "说", "具有……性质"], sentence: "The passage has a verdictive tone." },
        { word: "verdict-based", type: "形容词", definition: "基于裁决的", parts: ["verdict", "based"], meanings: ["裁决", "基于"], sentence: "It is a verdict-based decision." },
        { word: "final verdict", type: "名词短语", definition: "最终结论", parts: ["final", "verdict"], meanings: ["最终", "裁决"], sentence: "The final verdict came on Friday." },
      ] },
    ],
  },
};

const CANVAS_WIDTH = 1180;
const CANVAS_HEIGHT = 690;
const rootPosition = { x: 590, y: 565 };
const wordPositions = [{ x: 165, y: 335 }, { x: 390, y: 150 }, { x: 790, y: 150 }, { x: 1015, y: 335 }];
const formPositionSets = [
  [{ x: 70, y: 110 }, { x: 70, y: 205 }, { x: 70, y: 465 }, { x: 190, y: 545 }, { x: 310, y: 430 }],
  [{ x: 135, y: 55 }, { x: 295, y: 48 }, { x: 475, y: 48 }, { x: 570, y: 155 }, { x: 260, y: 265 }],
  [{ x: 610, y: 55 }, { x: 790, y: 44 }, { x: 970, y: 55 }, { x: 1080, y: 160 }, { x: 920, y: 265 }],
  [{ x: 1075, y: 110 }, { x: 1110, y: 225 }, { x: 1100, y: 465 }, { x: 980, y: 550 }, { x: 855, y: 430 }],
];

export default function WordRootsDemo() {
  const [rootKey, setRootKey] = useState<RootKey>("spect");
  const [wordIndex, setWordIndex] = useState(0);
  const [formIndex, setFormIndex] = useState<number | null>(0);
  const [pan, setPan] = useState({ x: 10, y: -45 });
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef({ clientX: 0, clientY: 0, x: 0, y: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const family = rootFamilies[rootKey];
  const selectedWord = family.words[wordIndex] ?? family.words[0];
  const selectedForm = formIndex === null ? null : selectedWord.forms[formIndex] ?? null;
  const detail = selectedForm ?? selectedWord;
  const selectedPosition = wordPositions[wordIndex];
  const formPositions = formPositionSets[wordIndex].slice(0, selectedWord.forms.length);

  function chooseRoot(key: RootKey) {
    setRootKey(key);
    setWordIndex(0);
    setFormIndex(0);
    setPan({ x: 10, y: -45 });
  }

  function chooseWord(index: number) {
    setWordIndex(index);
    setFormIndex(0);
  }

  function startPan(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    panStartRef.current = { clientX: event.clientX, clientY: event.clientY, x: pan.x, y: pan.y };
    setPanning(true);
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>) {
    if (!panning) return;
    const viewport = viewportRef.current?.getBoundingClientRect();
    const minimumX = (viewport?.width ?? 700) - CANVAS_WIDTH - 80;
    const minimumY = (viewport?.height ?? 520) - CANVAS_HEIGHT - 80;
    setPan({
      x: Math.min(80, Math.max(minimumX, panStartRef.current.x + event.clientX - panStartRef.current.clientX)),
      y: Math.min(70, Math.max(minimumY, panStartRef.current.y + event.clientY - panStartRef.current.clientY)),
    });
  }

  function endPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (!panning) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setPanning(false);
  }

  return (
    <section className="demo roots-demo expanded-roots-demo">
      <div className="roots-header">
        <div><span className="eyebrow roots-eyebrow">ENGLISH · MORPHOLOGY MAP</span><h2>英语词根生长图</h2><p>拖动画布探索；点击家族词后，会继续长出名词、形容词、副词和人物词。</p></div>
        <div className="root-tabs" aria-label="选择词根">{(Object.keys(rootFamilies) as RootKey[]).map((key) => <button className={key === rootKey ? "active" : ""} key={key} onClick={() => chooseRoot(key)}><strong>{rootFamilies[key].root}</strong><small>{rootFamilies[key].meaning}</small></button>)}</div>
      </div>

      <div className="expanded-roots-layout">
        <div className="root-canvas-shell">
          <div className="canvas-toolbar"><span><i /> 拖住空白处移动画布</span><strong>{family.root} 家族 · {family.words.length + family.words.reduce((sum, word) => sum + word.forms.length, 0)} 个节点</strong><button onClick={() => setPan({ x: 10, y: -45 })}>回到起点 ↺</button></div>
          <div className={`root-canvas-viewport ${panning ? "is-panning" : ""}`} ref={viewportRef} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}>
            <div className="root-canvas" style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0)` }}>
              <div className="canvas-canopy" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
              <svg className="root-edges" width={CANVAS_WIDTH} height={CANVAS_HEIGHT} aria-hidden="true">
                {wordPositions.map((point, index) => <path className={index === wordIndex ? "active" : ""} d={`M ${rootPosition.x} ${rootPosition.y} Q ${(rootPosition.x + point.x) / 2} ${Math.min(rootPosition.y, point.y) + 70} ${point.x} ${point.y}`} key={`root-${index}`} />)}
                {formPositions.map((point, index) => <path className="form-edge" d={`M ${selectedPosition.x} ${selectedPosition.y} Q ${(selectedPosition.x + point.x) / 2} ${(selectedPosition.y + point.y) / 2 - 28} ${point.x} ${point.y}`} key={`form-${index}`} />)}
              </svg>
              <button className="canvas-root-node" style={{ left: rootPosition.x, top: rootPosition.y } as CSSProperties}><small>LATIN ROOT</small><strong>{family.root}</strong><span>{family.meaning}</span></button>
              {family.words.map((word, index) => <button className={`canvas-word-node ${index === wordIndex ? "active" : ""}`} style={{ left: wordPositions[index].x, top: wordPositions[index].y } as CSSProperties} key={word.word} onClick={() => chooseWord(index)}><span>0{index + 1}</span><strong>{word.word}</strong><small>{word.definition}</small><i>{word.forms.length} 个词形 ↗</i></button>)}
              {selectedWord.forms.map((form, index) => <button className={`canvas-form-node ${index === formIndex ? "active" : ""}`} style={{ left: formPositions[index].x, top: formPositions[index].y } as CSSProperties} key={form.word} onClick={() => setFormIndex(index)}><small>{form.type}</small><strong>{form.word}</strong><span>{form.definition}</span></button>)}
              <div className="canvas-soil"><span>{family.origin}</span></div>
            </div>
          </div>
        </div>

        <aside className="word-inspector expanded-word-inspector">
          <span className="inspector-kicker">WORD ANATOMY · {selectedForm ? selectedForm.type : "核心单词"}</span><h3>{detail.word}</h3><p className="word-path">{family.root} → {selectedWord.word}{selectedForm ? ` → ${selectedForm.word}` : ""}</p>
          <div className="word-parts">{detail.parts.map((part, index) => <div key={`${part}-${index}`} className={index === detail.parts.length - 1 && part.startsWith("-") ? "suffix-part" : index === 0 && part.endsWith("-") ? "prefix-part" : "root-part"}><strong>{part}</strong><small>{detail.meanings[index]}</small></div>)}</div>
          <div className="meaning-equation">{detail.meanings.map((meaning, index) => <span key={`${meaning}-${index}`}>{index ? "+ " : ""}{meaning}</span>)}<i>=</i><strong>{detail.definition}</strong></div>
          <div className="sentence-card"><small>放进一句话</small><p>{detail.sentence}</p></div>
          <div className="family-form-list"><span>{selectedWord.word} 的外层分支</span>{selectedWord.forms.map((form, index) => <button className={index === formIndex ? "active" : ""} key={form.word} onClick={() => setFormIndex(index)}><strong>{form.word}</strong><small>{form.type}</small></button>)}</div>
          <div className="root-memory"><span>🌱</span><p><strong>把根记牢</strong><small>{family.memory}</small></p></div>
        </aside>
      </div>
    </section>
  );
}
