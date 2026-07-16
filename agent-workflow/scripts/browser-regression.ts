import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { chromium, type Page } from "playwright-core";
import { sameKnowledgeConcept } from "../app/workflow/knowledge-network";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:3300";
const chromePath = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const artifactsDir = process.env.TEST_ARTIFACTS_DIR ?? "/tmp";

async function healthy() {
  try {
    const response = await fetch(baseUrl);
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForServer(processRef: ChildProcess | null) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await healthy()) return;
    if (processRef?.exitCode !== null) throw new Error("开发服务器提前退出，代码：" + processRef?.exitCode);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("等待本地服务超时：" + baseUrl);
}

async function ensureServer() {
  if (await healthy()) return null;
  const child = spawn("npm", ["run", "dev", "--", "--port", "3300", "--host", "127.0.0.1"], {
    cwd: process.cwd(),
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout?.on("data", (chunk) => { output += String(chunk); });
  child.stderr?.on("data", (chunk) => { output += String(chunk); });
  try {
    await waitForServer(child);
  } catch (error) {
    child.kill("SIGTERM");
    throw new Error(String(error) + "\n" + output);
  }
  return child;
}

async function waitForRun(page: Page) {
  await Promise.race([
    page.getByTestId("notice").filter({ hasText: "运行完成" }).waitFor({ state: "visible", timeout: 120_000 }),
    page.getByTestId("notice").filter({ hasText: "执行失败" }).waitFor({ state: "visible", timeout: 120_000 }).then(async () => {
      throw new Error((await page.getByTestId("notice").textContent()) ?? "Agent 执行失败");
    }),
  ]);
  await page.getByTestId("result-synthesis").waitFor({ state: "visible", timeout: 15_000 });
}

async function addAgent(page: Page, kind: string) {
  await page.getByTestId("add-" + kind).click();
  const node = page.locator('.flow-node[data-node-kind="' + kind + '"]');
  assert.equal(await node.count(), 1, kind + " 节点应添加成功");
  const testId = await node.getAttribute("data-testid");
  assert.ok(testId);
  return testId.replace("node-", "");
}

async function connect(page: Page, sourceId: string, targetId: string) {
  await page.getByTestId("port-out-" + sourceId).click();
  await page.getByTestId("port-in-" + targetId).click();
}

function assertReducedDag(edges: Array<{ source: string; target: string }>) {
  const reaches = (source: string, target: string, omitted = -1) => {
    const seen = new Set<string>();
    const queue = [source];
    while (queue.length) {
      const current = queue.shift()!;
      if (current === target) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      edges.forEach((edge, index) => {
        if (index !== omitted && edge.source === current && !seen.has(edge.target)) queue.push(edge.target);
      });
    }
    return false;
  };
  edges.forEach((edge, index) => {
    assert.equal(reaches(edge.target, edge.source), false, "知识图谱不应形成环");
    assert.equal(reaches(edge.source, edge.target, index), false, "知识图谱不应保留可被中间路径替代的跨级连线");
  });
}

async function runTopic(page: Page, topic: string) {
  await page.getByTestId("topic-input").fill(topic);
  await page.getByTestId("run-workflow").click();
  assert.equal(await page.getByTestId("run-workflow").isDisabled(), true, topic + " 运行时按钮应锁定");
  await page.locator(".flow-node .node-topline i.running").waitFor({ state: "visible", timeout: 5_000 });
  await waitForRun(page);
  assert.equal(await page.getByTestId("run-workflow").isEnabled(), true, topic + " 完成后按钮应恢复");
  assert.equal(await page.locator(".flow-node .node-topline i.running").count(), 0);
  assert.equal(await page.locator(".flow-node .node-topline i.done").count(), 7, "七个接入节点应全部完成");

  const graphText = await page.getByTestId("knowledge-graph").textContent();
  assert.ok(graphText?.includes(topic), topic + " 的知识图谱起点缺失");
  const graphNodes = page.getByTestId("knowledge-network-node");
  const graphEdges = page.getByTestId("knowledge-network-edge");
  const initialNodeCount = await graphNodes.count();
  const initialNodeIds = await graphNodes.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-node-id") ?? ""));
  const initialEdgeCount = await graphEdges.count();
  const initialLinks = await graphEdges.evaluateAll((elements) => elements.map((element) => ({
    source: element.getAttribute("data-source") ?? "",
    target: element.getAttribute("data-target") ?? "",
    relation: element.getAttribute("data-relation") ?? "",
  })));
  assert.ok(initialNodeCount >= 5, topic + " 应生成初始知识网络");
  assert.equal(await page.locator(".knowledge-network-node.root").count(), 1, "图谱只能有一个起点");
  const rootNode = page.locator(".knowledge-network-node.root");
  const rootBox = await rootNode.boundingBox();
  assert.ok(rootBox && Math.abs(rootBox.width - rootBox.height) <= 2, "知识节点必须是圆形");
  const rootRadius = await rootNode.evaluate((element) => getComputedStyle(element).borderRadius);
  assert.match(rootRadius, /50%|48px/);
  await rootNode.hover();
  assert.equal(await rootNode.getByTestId("knowledge-card-hover-preview").isVisible(), true, "悬停节点应预览知识卡");
  const nextNode = page.locator(".knowledge-network-node:not(.root)").first();
  const nextNodeId = (await nextNode.getAttribute("data-node-id")) ?? "";
  const nextConcept = (await nextNode.locator("strong").textContent())?.trim() ?? "";
  await nextNode.click();
  await page.locator(".knowledge-network-node.card-ready").filter({ hasText: nextConcept }).waitFor({ state: "visible", timeout: 60_000 });
  await page.getByTestId("knowledge-card-modal").waitFor({ state: "visible" });
  assert.ok(((await page.getByTestId("knowledge-card-modal").textContent()) ?? "").includes(nextConcept), "点击节点应弹出对应知识卡");
  assert.ok((await graphNodes.count()) > initialNodeCount, "点击节点后应在原图上追加新节点");
  assert.ok((await graphEdges.count()) > initialEdgeCount, "点击节点后应在原图上追加新关系");
  const graphLinks = await graphEdges.evaluateAll((elements) => elements.map((element) => ({
    source: element.getAttribute("data-source") ?? "",
    target: element.getAttribute("data-target") ?? "",
    relation: element.getAttribute("data-relation") ?? "",
  })));
  assertReducedDag(graphLinks);
  const newNodeIds = (await graphNodes.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-node-id") ?? ""))).filter((id) => !initialNodeIds.includes(id));
  assert.ok(newNodeIds.length >= 2, "首次点击未展开节点时应生成新的外围知识点");
  newNodeIds.forEach((id) => assert.ok(graphLinks.some((edge) => edge.source === id || edge.target === id), "新知识点必须通过关系边接入原图"));
  assert.ok(graphLinks.filter((edge) => edge.target === nextNodeId).length > initialLinks.filter((edge) => edge.target === nextNodeId).length, "点击节点后应增加新的上游知识点");
  assert.ok(graphLinks.filter((edge) => edge.source === nextNodeId).length > initialLinks.filter((edge) => edge.source === nextNodeId).length, "点击节点后应增加新的下游知识点");
  initialLinks.forEach((locked) => {
    const preserved = graphLinks.find((edge) => edge.source === locked.source && edge.target === locked.target);
    assert.deepEqual(preserved, locked, "扩图后原有节点关系的方向和说明必须保持不变");
  });
  const graphLabels = await graphNodes.evaluateAll((elements) => elements.map((element) => element.querySelector("strong")?.textContent?.trim() ?? "").filter(Boolean));
  graphLabels.forEach((label, index) => {
    graphLabels.slice(index + 1).forEach((candidate) => assert.equal(sameKnowledgeConcept(label, candidate), false, "同义概念不应生成重复节点：" + label + " / " + candidate));
  });
  assert.equal(await page.locator(".knowledge-network-node.root").count(), 1, "扩展后原始起点必须保留");
  assert.ok(((await page.locator(".knowledge-network-node.root").textContent()) ?? "").includes(topic));
  assert.ok((await page.locator(".knowledge-card-questions details").count()) >= 2, "新知识卡应包含练习题");
  await page.getByTestId("knowledge-card-fullscreen").click();
  await page.locator(".knowledge-card-modal.fullscreen").waitFor({ state: "visible" });
  const fullCardBox = await page.locator(".knowledge-card-modal.fullscreen").boundingBox();
  assert.ok(fullCardBox && fullCardBox.width >= 1380 && fullCardBox.height >= 860, "知识卡应支持全屏打开");
  await page.screenshot({ path: artifactsDir + "/knowledge-card-fullscreen.png", fullPage: false, caret: "initial" });
  await page.keyboard.press("Escape");
  assert.equal(await page.getByTestId("knowledge-card-modal").count(), 0, "Esc 应关闭知识卡");
  const movedNode = page.locator('.knowledge-network-node[data-node-id]').filter({ hasText: nextConcept }).first();
  await movedNode.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center" }));
  await page.waitForTimeout(100);
  const beforeMove = await movedNode.boundingBox();
  assert.ok(beforeMove);
  await page.mouse.move(beforeMove.x + beforeMove.width / 2, beforeMove.y + beforeMove.height / 2);
  await page.mouse.down();
  await page.mouse.move(beforeMove.x + beforeMove.width / 2 + 64, beforeMove.y + beforeMove.height / 2 + 36, { steps: 5 });
  await page.mouse.up();
  const afterMove = await movedNode.boundingBox();
  assert.ok(afterMove && Math.abs(afterMove.x - beforeMove.x) >= 40, "知识节点应支持手动拖动且位置保持");
  await page.getByTestId("knowledge-zoom-in").click();
  assert.equal(await page.getByTestId("knowledge-zoom-value").textContent(), "90%", "知识画布应支持缩放");
}

async function main() {
  const server = await ensureServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: chromePath,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    const allowed = ["127.0.0.1", "localhost"].includes(url.hostname) || ["data:", "blob:"].includes(url.protocol);
    if (!allowed) externalRequests.push(request.url());
  });

  try {
    console.log("ROUND 1: 空白工作台与固定端点");
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByTestId("workflow-studio").waitFor({ state: "visible", timeout: 15_000 });
    await page.getByTestId("agent-service-state").filter({ hasText: "DeepSeek API" }).waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.localStorage.clear());
    assert.equal(await page.locator(".flow-node[data-testid]").count(), 2, "默认只保留输入和知识图谱");
    assert.equal(await page.locator(".edge-layer path").count(), 0, "默认不预设任何路线");
    assert.equal(await page.getByTestId("topic-input").inputValue(), "", "默认不预填知识点");
    assert.equal(await page.getByTestId("add-synthesis").count(), 0, "知识图谱应是唯一固定出口");
    assert.equal(await page.getByTestId("run-workflow").isEnabled(), true);
    assert.equal(await page.getByTestId("live-service-card").isVisible(), true, "应明确显示真实 Agent 已接入");
    await page.screenshot({ path: artifactsDir + "/agent-workflow-baseline.png", fullPage: true, caret: "initial" });
    await page.getByTestId("run-workflow").click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /请先输入/);
    await page.getByTestId("topic-input").fill("光合作用");
    await page.getByTestId("run-workflow").click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /连接到“知识图谱”/);
    await page.getByTestId("apply-default-workflow").click();
    assert.equal(await page.locator(".flow-node[data-testid]").count(), 7, "默认流程应写入五个 Agent 和两个固定端点");
    assert.equal(await page.locator(".edge-layer path").count(), 10, "默认流程应写入完整汇总关系");
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /已应用默认学习流程/);
    await page.getByTestId("apply-default-workflow").click();
    assert.equal(await page.locator(".flow-node[data-testid]").count(), 7, "重复点击不应复制节点");
    assert.equal(await page.locator(".edge-layer path").count(), 10, "重复点击不应复制连线");
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /已有流程.*重置/);
    await page.getByTestId("reset-workflow").click();
    assert.equal(await page.locator(".flow-node[data-testid]").count(), 2, "重置后应回到空白工作台");
    assert.equal(await page.locator(".edge-layer path").count(), 0);
    console.log("PASS ROUND 1");

    console.log("ROUND 2: 手动搭建、汇总校验与完整执行");
    const definitionId = await addAgent(page, "definition");
    await connect(page, "input-1", definitionId);
    await connect(page, definitionId, "synthesis-1");

    const contextId = await addAgent(page, "context");
    await connect(page, "input-1", contextId);
    await page.getByTestId("topic-input").fill("光合作用");
    await page.getByTestId("run-workflow").click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /知识脉络.*汇总到知识图谱/);
    console.log("  PASS 未汇总路线被阻止");

    const graphId = await addAgent(page, "graph");
    await connect(page, contextId, graphId);
    await connect(page, graphId, "synthesis-1");
    const quizId = await addAgent(page, "quiz");
    await connect(page, "input-1", quizId);
    await connect(page, quizId, "synthesis-1");
    const searchId = await addAgent(page, "search");
    await connect(page, "input-1", searchId);
    await connect(page, searchId, "synthesis-1");
    assert.equal(await page.locator(".flow-node[data-testid]").count(), 7);
    assert.equal(await page.locator(".edge-layer path").count(), 9);

    await runTopic(page, "光合作用");
    await page.getByTestId("result-tab-" + searchId).click();
    assert.match((await page.getByTestId("execution-proof").textContent()) ?? "", /真实联网.*DeepSeek API.*deepseek-v4-flash/s);
    assert.ok(await page.getByTestId("sources").locator("a").count() >= 2, "检索结果应显示来源卡片");
    assert.doesNotMatch((await page.getByTestId("result-search").textContent()) ?? "", /未访问互联网|检索计划/);
    await page.getByTestId("toggle-result-preview").click();
    await page.screenshot({ path: artifactsDir + "/agent-workflow-search-real.png", fullPage: false, caret: "initial" });
    await page.getByTestId("toggle-result-preview").click();
    await page.getByTestId("result-tab-" + graphId).click();
    assert.ok(await page.locator(".knowledge-network-node.card-ready").count() >= 2, "切换结果标签后已生成的知识卡和图形应保留");
    await page.getByTestId("toggle-result-preview").click();
    await page.screenshot({ path: artifactsDir + "/agent-workflow-growing-network.png", fullPage: false, caret: "initial" });
    await page.getByTestId("toggle-result-preview").click();
    await page.getByTestId("result-tab-synthesis-1").click();
    console.log("  PASS 完整知识图谱执行");
    await page.screenshot({ path: artifactsDir + "/agent-workflow-results.png", fullPage: true, caret: "initial" });
    console.log("PASS ROUND 2");

    console.log("ROUND 3: 大画布、缩放与画布全屏");
    assert.equal(await page.getByTestId("zoom-value").textContent(), "80%");
    for (let index = 0; index < 4; index += 1) await page.getByTestId("zoom-out").click();
    assert.equal(await page.getByTestId("zoom-value").textContent(), "45%", "缩放下限应扩展到 45%");
    await page.getByTestId("zoom-in").click();
    assert.equal(await page.getByTestId("zoom-value").textContent(), "55%");
    await page.getByTestId("fit-canvas").click();
    const fittedZoom = Number.parseInt((await page.getByTestId("zoom-value").textContent()) ?? "0", 10);
    assert.ok(fittedZoom >= 45 && fittedZoom <= 120, "适应内容应使用可用缩放范围");

    await page.getByTestId("toggle-canvas").click();
    await page.locator(".flow-stage.expanded").waitFor({ state: "visible" });
    const expandedCanvasBox = await page.locator(".flow-stage.expanded").boundingBox();
    assert.ok(expandedCanvasBox && expandedCanvasBox.width >= 1400 && expandedCanvasBox.height >= 880, "展开画布应覆盖视口");
    await page.screenshot({ path: artifactsDir + "/agent-workflow-canvas-expanded.png", fullPage: false, caret: "initial" });
    await page.getByTestId("toggle-canvas").click();
    assert.equal(await page.locator(".flow-stage.expanded").count(), 0, "应能返回工作台");

    await page.getByTestId("port-out-input-1").click();
    await page.getByTestId("port-in-" + definitionId).click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /已经连接/);
    assert.equal(await page.locator(".edge-layer path").count(), 9, "重复连线不应增加边");
    await page.getByTestId("port-out-" + graphId).click();
    await page.getByTestId("port-in-" + contextId).click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /循环/);
    assert.equal(await page.locator(".edge-layer path").count(), 9, "循环连线不应增加边");
    console.log("PASS ROUND 3");

    console.log("ROUND 4: 结果全屏往返与草稿恢复");
    await page.getByTestId("toggle-result-preview").click();
    await page.locator(".result-preview.expanded").waitFor({ state: "visible" });
    const expandedPreviewBox = await page.locator(".result-preview.expanded").boundingBox();
    assert.ok(expandedPreviewBox && expandedPreviewBox.width >= 1400 && expandedPreviewBox.height >= 880, "全屏预览应覆盖视口");
    assert.equal(await page.getByTestId("result-synthesis").isVisible(), true, "全屏应保留知识图谱内容");
    await page.screenshot({ path: artifactsDir + "/agent-workflow-preview-expanded.png", fullPage: false, caret: "initial" });
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".result-preview.expanded").count(), 0, "Esc 应返回工作流");
    await page.getByTestId("toggle-result-preview").click();
    await page.getByTestId("toggle-result-preview").click();
    assert.equal(await page.locator(".result-preview.expanded").count(), 0, "按钮应支持往返");

    await page.getByTestId("node-" + graphId).click();
    await page.getByTestId("node-title-input").fill("我的知识图谱");
    await page.getByTestId("save-draft").click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /草稿已保存/);
    await page.getByTestId("delete-node").click();
    assert.equal(await page.locator('.flow-node[data-node-kind="graph"]').count(), 0);
    await page.getByTestId("load-draft").click();
    assert.equal(await page.locator('.flow-node[data-node-kind="graph"]').count(), 1);
    assert.match((await page.locator('.flow-node[data-node-kind="graph"]').textContent()) ?? "", /我的知识图谱/);

    await page.evaluate((key) => window.localStorage.setItem(key, "{broken-json"), "kid-vibe-agent-workflow-draft");
    await page.getByTestId("load-draft").click();
    assert.match((await page.getByTestId("notice").textContent()) ?? "", /格式不正确/);
    assert.equal(await page.locator('.flow-node[data-node-kind="graph"]').count(), 1, "损坏草稿不应覆盖当前状态");
    console.log("PASS ROUND 4");

    console.log("ROUND 5: 窄屏全屏预览与网络隔离");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.getByTestId("add-definition").isVisible(), true);
    assert.equal(await page.getByTestId("run-workflow").isVisible(), true);
    await page.getByTestId("toggle-result-preview").click();
    const mobilePreviewBox = await page.locator(".result-preview.expanded").boundingBox();
    assert.ok(mobilePreviewBox && mobilePreviewBox.width >= 380 && mobilePreviewBox.height >= 830, "手机端全屏预览应覆盖视口");
    await page.screenshot({ path: artifactsDir + "/agent-workflow-mobile.png", fullPage: true, caret: "initial" });
    await page.getByTestId("toggle-result-preview").click();
    assert.deepEqual(externalRequests, [], "页面不应请求本地服务以外的地址");
    assert.deepEqual(pageErrors, [], "页面不应出现未捕获异常");
    assert.deepEqual(consoleErrors, [], "浏览器控制台不应出现错误");
    console.log("PASS ROUND 5");
  } catch (error) {
    await page.screenshot({ path: artifactsDir + "/agent-workflow-failure.png", fullPage: true, caret: "initial", timeout: 5_000 }).catch(() => undefined);
    throw error;
  } finally {
    await Promise.race([
      browser.close(),
      new Promise<void>((resolve) => setTimeout(resolve, 5_000)),
    ]);
    if (server) {
      server.kill("SIGTERM");
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  console.log("BROWSER REGRESSION: 5/5 rounds passed");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
