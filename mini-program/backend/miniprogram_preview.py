"""Browser-side compatibility renderer for real mini-program source files."""

from __future__ import annotations

import json
import re
from html import escape
from typing import Mapping


WXML_FILE = "pages/index/index.wxml"
WXSS_FILE = "pages/index/index.wxss"
JS_FILE = "pages/index/index.js"


def _javascript_string(value: str) -> str:
    return json.dumps(value, ensure_ascii=False).replace("</", "<\\/")


def _rewrite_material_paths(wxml: str, material_prefix: str) -> str:
    prefix = material_prefix.rstrip("/") + "/"
    return re.sub(
        r"(?P<quote>['\"])/materials/",
        lambda match: f"{match.group('quote')}{prefix}",
        wxml,
    )


def _normalize_wxml_for_xml(wxml: str) -> str:
    """Make valid WXML boolean attributes acceptable to a strict XML parser."""
    return re.sub(
        r"(\s)(wx:else|checked|disabled|autofocus|multiple|plain)(?=\s|/?>)",
        r'\1\2="true"',
        wxml,
        flags=re.IGNORECASE,
    )


def _convert_wxss(wxss: str) -> str:
    converted = re.sub(
        r"(-?\d+(?:\.\d+)?)rpx\b",
        lambda match: f"{float(match.group(1)) / 2:g}px",
        wxss,
    )
    converted = re.sub(r"(?<![-\w])page(?=\s*[{,])", "#mini-root", converted)
    for tag in (
        "view",
        "text",
        "block",
        "image",
        "scroll-view",
        "navigator",
        "checkbox",
        "radio",
        "swiper",
        "swiper-item",
        "rich-text",
    ):
        converted = re.sub(
            rf"(?<![-\w]){re.escape(tag)}(?=\s*(?:[>+~.#:\[,{{]))",
            f'[data-mini-tag="{tag}"]',
            converted,
        )
    return re.sub(r"</style", r"<\\/style", converted, flags=re.IGNORECASE)


def render_miniprogram_preview(
    files: Mapping[str, str],
    *,
    material_prefix: str,
) -> str:
    """Render WXML/WXSS/Page JS without pretending to be the WeChat runtime."""
    wxml = _normalize_wxml_for_xml(
        _rewrite_material_paths(files.get(WXML_FILE, ""), material_prefix),
    )
    wxss = files.get(WXSS_FILE, "")
    app_wxss = files.get("app.wxss", "")
    javascript = files.get(JS_FILE, "")
    try:
        page_config = json.loads(files.get("pages/index/index.json", "{}"))
    except json.JSONDecodeError:
        page_config = {}
    title = str(page_config.get("navigationBarTitleText") or "Kid Vibe 小程序")[:60]

    runtime = r"""
const source = SOURCE_WXML;
const pageSource = SOURCE_JS;
const root = document.getElementById("mini-root");
const errorBox = document.getElementById("runtime-error");
const toast = document.getElementById("wx-toast");
let pageDefinition = null;

const clone = (value) => {
  try { return JSON.parse(JSON.stringify(value)); } catch (_) { return value; }
};
const Page = (definition) => { pageDefinition = definition || {}; };
const App = () => {};
const wx = {
  showToast(options = {}) {
    toast.textContent = String(options.title || "完成");
    toast.classList.add("is-visible");
    window.setTimeout(() => toast.classList.remove("is-visible"), Number(options.duration || 1500));
  },
  showModal(options = {}) {
    const confirmed = window.confirm([options.title, options.content].filter(Boolean).join("\n"));
    if (typeof options.success === "function") options.success({ confirm: confirmed, cancel: !confirmed });
  },
  setStorageSync(key, value) { localStorage.setItem(`kid-vibe:${key}`, JSON.stringify(value)); },
  getStorageSync(key) {
    try { return JSON.parse(localStorage.getItem(`kid-vibe:${key}`) || "null"); } catch (_) { return ""; }
  },
};

function showError(error) {
  errorBox.hidden = false;
  errorBox.textContent = `本地解释预览遇到问题：${error && error.message ? error.message : error}`;
}

function getPath(object, path) {
  return String(path).split(".").reduce((value, key) => value == null ? undefined : value[key], object);
}
function setPath(object, path, value) {
  const keys = String(path).replace(/\[(\d+)\]/g, ".$1").split(".");
  let target = object;
  keys.slice(0, -1).forEach((key) => {
    if (!target[key] || typeof target[key] !== "object") target[key] = {};
    target = target[key];
  });
  target[keys[keys.length - 1]] = value;
}
function evaluate(expression, scope) {
  try {
    return Function("scope", `with(scope){ return (${expression}); }`)(scope);
  } catch (_) {
    return getPath(scope, expression.trim());
  }
}
function interpolate(value, scope) {
  const exact = String(value).match(/^\s*{{([^{{}}]+)}}\s*$/);
  if (exact) return evaluate(exact[1], scope);
  return String(value).replace(/{{([\s\S]+?)}}/g, (_, expression) => {
    const result = evaluate(expression, scope);
    return result == null ? "" : String(result);
  });
}
function truthyAttribute(value, scope) {
  const evaluated = interpolate(value, scope);
  return evaluated === true || evaluated === "true" || evaluated === "checked" || evaluated === "disabled";
}

const tagMap = {
  view: "div", text: "span", block: "div", image: "img", button: "button",
  input: "input", textarea: "textarea", "scroll-view": "div", navigator: "a",
  checkbox: "input", radio: "input", label: "label", form: "form", picker: "button",
  "swiper": "div", "swiper-item": "div", "rich-text": "div",
};

function eventPayload(event, element) {
  return {
    type: event.type,
    currentTarget: { dataset: { ...element.dataset } },
    target: { dataset: { ...element.dataset } },
    detail: { value: event.target && "value" in event.target ? event.target.value : undefined },
    touches: [],
  };
}

function branchCondition(node, name, scope) {
  const value = node.getAttribute(name);
  return Boolean(evaluate(String(value || "").replace(/^\s*{{|}}\s*$/g, ""), scope));
}

function renderChildren(sourceNode, targetNode, scope) {
  let branchOpen = false;
  let branchMatched = false;
  Array.from(sourceNode.childNodes).forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      if (child.hasAttribute("wx:if")) {
        branchOpen = true;
        branchMatched = branchCondition(child, "wx:if", scope);
        if (!branchMatched) return;
      } else if (child.hasAttribute("wx:elif")) {
        if (!branchOpen || branchMatched) return;
        branchMatched = branchCondition(child, "wx:elif", scope);
        if (!branchMatched) return;
      } else if (child.hasAttribute("wx:else")) {
        if (!branchOpen || branchMatched) return;
        branchMatched = true;
      } else {
        branchOpen = false;
        branchMatched = false;
      }
    } else if (child.nodeType !== Node.TEXT_NODE || String(child.nodeValue || "").trim()) {
      branchOpen = false;
      branchMatched = false;
    }
    targetNode.appendChild(renderNode(child, scope));
  });
}

function renderNode(node, scope) {
  if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(interpolate(node.nodeValue || "", scope));
  if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();

  const condition = node.getAttribute("wx:if");
  if (condition !== null && !evaluate(String(condition).replace(/^\s*{{|}}\s*$/g, ""), scope)) {
    return document.createDocumentFragment();
  }
  const forValue = node.getAttribute("wx:for");
  if (forValue !== null) {
    const expression = String(forValue).replace(/^\s*{{|}}\s*$/g, "");
    const collection = evaluate(expression, scope) || [];
    const itemName = node.getAttribute("wx:for-item") || "item";
    const indexName = node.getAttribute("wx:for-index") || "index";
    const fragment = document.createDocumentFragment();
    Array.from(collection).forEach((item, index) => {
      const copy = node.cloneNode(true);
      copy.removeAttribute("wx:for"); copy.removeAttribute("wx:for-item"); copy.removeAttribute("wx:for-index");
      fragment.appendChild(renderNode(copy, { ...scope, [itemName]: item, [indexName]: index }));
    });
    return fragment;
  }

  const miniTag = node.tagName.toLowerCase();
  const element = document.createElement(tagMap[miniTag] || "div");
  element.dataset.miniTag = miniTag;
  if (miniTag === "checkbox" || miniTag === "radio") element.type = miniTag;
  if (miniTag === "image") element.alt = node.getAttribute("alt") || "";
  if (miniTag === "navigator") element.href = "javascript:void(0)";

  Array.from(node.attributes).forEach((attribute) => {
    const name = attribute.name;
    if (name.startsWith("wx:") || name === "open-type" || name === "mode") return;
    const eventMatch = name.match(/^(?:bind|catch):?(tap|input|change|submit|focus|blur)$/);
    if (eventMatch) {
      const browserEvent = eventMatch[1] === "tap" ? "click" : eventMatch[1];
      const handlerName = interpolate(attribute.value, scope);
      element.addEventListener(browserEvent, (event) => {
        if (name.startsWith("catch")) event.stopPropagation();
        const handler = pageDefinition && pageDefinition[handlerName];
        if (typeof handler === "function") {
          try { handler.call(pageDefinition, eventPayload(event, element)); } catch (error) { showError(error); }
        }
      });
      return;
    }
    if (name === "checked" || name === "disabled") {
      element[name] = truthyAttribute(attribute.value, scope);
      return;
    }
    const value = interpolate(attribute.value, scope);
    if (name === "class" || name === "id" || name === "style" || name === "src" || name === "placeholder" || name === "value" || name.startsWith("data-")) {
      element.setAttribute(name, String(value));
    }
  });
  renderChildren(node, element, scope);
  return element;
}

function render() {
  const data = pageDefinition.data || {};
  const wrapped = `<mini-root xmlns:wx="urn:wx">${source}</mini-root>`;
  const xml = new DOMParser().parseFromString(wrapped, "application/xml");
  const parseError = xml.querySelector("parsererror");
  if (parseError) throw new Error(`WXML 无法解析：${parseError.textContent.split("\n")[0]}`);
  root.replaceChildren();
  renderChildren(xml.documentElement, root, data);
}

try {
  Function("Page", "App", "wx", `"use strict";\n${pageSource}`)(Page, App, wx);
  if (!pageDefinition) throw new Error("index.js 需要调用 Page({...})");
  pageDefinition.data = clone(pageDefinition.data || {});
  pageDefinition.setData = function(patch = {}, callback) {
    Object.entries(patch).forEach(([path, value]) => setPath(this.data, path, value));
    render();
    if (typeof callback === "function") callback();
  };
  render();
  if (typeof pageDefinition.onLoad === "function") pageDefinition.onLoad.call(pageDefinition, {});
  if (typeof pageDefinition.onReady === "function") pageDefinition.onReady.call(pageDefinition);
} catch (error) {
  showError(error);
}
"""
    runtime = runtime.replace("SOURCE_WXML", _javascript_string(wxml)).replace(
        "SOURCE_JS",
        _javascript_string(javascript),
    )

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
  <title>{escape(title)}</title>
  <style>
    :root {{ color-scheme: light; }}
    * {{ box-sizing: border-box; }}
    html, body {{ min-height: 100%; margin: 0; }}
    body {{ background: #f5f7fb; }}
    #mini-root {{ min-height: 100vh; }}
    [data-mini-tag="image"] {{ display: block; object-fit: cover; }}
    [data-mini-tag="button"] {{ font: inherit; }}
    #runtime-error {{ position: fixed; inset: 16px; z-index: 20; height: max-content; padding: 14px; border: 1px solid #ffb8a9; border-radius: 12px; background: #fff1ed; color: #8f2d18; white-space: pre-wrap; font: 13px/1.5 ui-monospace, monospace; }}
    #wx-toast {{ position: fixed; left: 50%; bottom: 72px; z-index: 30; max-width: 80%; padding: 10px 14px; border-radius: 10px; background: rgba(15, 23, 42, .88); color: white; opacity: 0; transform: translate(-50%, 8px); transition: .18s ease; pointer-events: none; }}
    #wx-toast.is-visible {{ opacity: 1; transform: translate(-50%, 0); }}
  </style>
  <style id="mini-wxss">{_convert_wxss(app_wxss + chr(10) + wxss)}</style>
</head>
<body>
  <main id="mini-root"></main>
  <pre id="runtime-error" hidden></pre>
  <div id="wx-toast" role="status" aria-live="polite"></div>
  <script>{runtime}</script>
</body>
</html>"""
