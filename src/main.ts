import "./styles.css";
import { icon } from "./icons";
import {
  api,
  ipToNetwork,
  isValidIpv4,
  type AppState,
  type HistoryEntry,
  type PlatformInfo,
  type RouteEntry,
} from "./api";

// ============================ 状态 ============================

type Tab = "add" | "routes" | "history" | "settings";

let state: AppState = defaultState();
let platform: PlatformInfo = { os: "other", isAdmin: false, needsElevation: false };
let routes: RouteEntry[] = [];
let routesLoading = false;
let routesError = "";
let activeTab: Tab = "add";
let onlyMine = false;

interface Wizard {
  step: 1 | 2 | 3 | 4;
  domain: string;
  presetName: string;
  ips: string[];
  ip: string;
  network: string;
  gateways: string[];
  gateway: string;
  persistent: boolean;
  preview: string[];
  busy: boolean;
}

const wizard: Wizard = blankWizard();

function blankWizard(): Wizard {
  return {
    step: 1,
    domain: "",
    presetName: "",
    ips: [],
    ip: "",
    network: "",
    gateways: [],
    gateway: "",
    persistent: true,
    preview: [],
    busy: false,
  };
}

function resetWizard() {
  Object.assign(wizard, blankWizard());
  wizard.persistent = state.settings.persistentDefault;
}

function defaultState(): AppState {
  return {
    presets: [
      { id: "preset-atrust", name: "零信任 aTrust", domain: "atrust.ugreensmart.com" },
      { id: "preset-aimodel", name: "AI 大模型", domain: "code.ugreencloud.com" },
    ],
    customDomains: [],
    history: [],
    settings: { persistentDefault: true, theme: "auto", lastGateway: "" },
  };
}

// ============================ 工具 ============================

const app = document.querySelector<HTMLDivElement>("#app")!;

function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
  );
}

function uid(): string {
  return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

function fmtTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

async function persist() {
  try {
    await api.saveState(state);
  } catch (e) {
    toast("warn", "记忆保存失败: " + e);
  }
}

function addHistory(p: Omit<HistoryEntry, "id" | "ts">) {
  state.history.unshift({ id: uid(), ts: Date.now(), ...p });
  state.history = state.history.slice(0, 100);
  void persist();
}

// ---------------- toasts ----------------

const toastWrap = document.createElement("div");
toastWrap.className = "toasts";
document.body.appendChild(toastWrap);

type ToastKind = "ok" | "err" | "warn" | "info";

function toast(kind: ToastKind, msg: string, timeout = 4200) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  const ic = kind === "ok" ? "check" : kind === "err" ? "x" : kind === "warn" ? "alert" : "info";
  el.innerHTML = `<span class="ti">${icon(ic, 18)}</span><span class="tmsg">${esc(msg)}</span>`;
  toastWrap.appendChild(el);
  setTimeout(() => {
    el.style.transition = "opacity .25s, transform .25s";
    el.style.opacity = "0";
    el.style.transform = "translateX(30px)";
    setTimeout(() => el.remove(), 260);
  }, timeout);
}

// ---------------- confirm 模态（Tauri webview 下不依赖 window.confirm） ----------------

function confirmDialog(message: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(2,6,23,.55);z-index:200;display:grid;place-items:center;animation:slideIn .15s;";
    overlay.innerHTML = `
      <div style="background:var(--card);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow);padding:22px;max-width:380px;width:90%;">
        <div style="font-size:14px;font-weight:600;margin-bottom:18px;line-height:1.6;">${esc(message)}</div>
        <div style="display:flex;gap:10px;justify-content:flex-end;">
          <button class="btn" data-c="0">取消</button>
          <button class="btn ${danger ? "danger" : "primary"}" data-c="1">确认</button>
        </div>
      </div>`;
    const done = (v: boolean) => {
      overlay.remove();
      resolve(v);
    };
    overlay.addEventListener("click", (e) => {
      const t = (e.target as HTMLElement).closest("[data-c]") as HTMLElement | null;
      if (t) done(t.dataset.c === "1");
      else if (e.target === overlay) done(false);
    });
    document.body.appendChild(overlay);
  });
}

// ---------------- 主题 ----------------

function effectiveTheme(): "light" | "dark" {
  const t = state.settings.theme;
  if (t === "auto") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return t;
}

function applyTheme() {
  document.documentElement.setAttribute("data-theme", effectiveTheme());
}

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (state.settings.theme === "auto") applyTheme();
});

// ============================ 渲染 ============================

function render() {
  app.innerHTML = shell();
}

function shell(): string {
  return `
    ${appbar()}
    ${tabbar()}
    <main>${tabContent()}</main>
  `;
}

function appbar(): string {
  const osLabel = platform.os === "windows" ? "Windows" : platform.os === "macos" ? "macOS" : "未知平台";
  let adminChip = "";
  if (platform.os === "windows") {
    adminChip = platform.isAdmin
      ? `<span class="chip ok"><span class="dot"></span>管理员</span>`
      : `<span class="chip warn"><span class="dot"></span>非管理员</span>
         <button class="btn small" data-action="elevate">${icon("shield", 15)}以管理员身份重启</button>`;
  } else if (platform.os === "macos") {
    adminChip = `<span class="chip"><span class="dot"></span>执行时授权</span>`;
  }
  const themeIcon = effectiveTheme() === "dark" ? "sun" : "moon";
  return `
    <header class="appbar">
      <div class="brand">
        <div class="logo">${icon("route", 22)}</div>
        <div>
          <h1>RouteLink</h1>
          <p>VPN 路由管理工具 · 内网直连分流</p>
        </div>
      </div>
      <div class="appbar-spacer"></div>
      <div class="status-chips">
        <span class="chip">${osLabel}</span>
        ${adminChip}
        <button class="btn small ghost" data-action="theme-toggle" title="切换主题">${icon(themeIcon, 16)}</button>
      </div>
    </header>`;
}

function tabbar(): string {
  const tab = (id: Tab, label: string, ic: string, badge?: number) =>
    `<button class="tab ${activeTab === id ? "active" : ""}" data-action="tab:${id}">
      ${icon(ic, 16)}${label}${badge ? `<span class="badge">${badge}</span>` : ""}
    </button>`;
  return `<nav class="tabs">
    ${tab("add", "快速添加", "zap")}
    ${tab("routes", "路由表", "list", routes.length || undefined)}
    ${tab("history", "记忆记录", "clock", state.history.length || undefined)}
    ${tab("settings", "设置", "settings")}
  </nav>`;
}

function tabContent(): string {
  switch (activeTab) {
    case "add":
      return addTab();
    case "routes":
      return routesTab();
    case "history":
      return historyTab();
    case "settings":
      return settingsTab();
  }
}

// ---------------- 快速添加 ----------------

function privilegeBanner(): string {
  if (platform.os === "windows" && platform.needsElevation) {
    return `<div class="banner warn">${icon("alert", 18)}
      <span class="grow">添加 / 删除路由需要管理员权限。请先以管理员身份重启。</span>
      <button class="btn small" data-action="elevate">${icon("shield", 15)}以管理员身份重启</button>
    </div>`;
  }
  if (platform.os === "macos") {
    return `<div class="banner info">${icon("info", 18)}
      <span class="grow">执行添加 / 删除时会弹出 macOS 系统授权对话框，请输入密码确认。</span>
    </div>`;
  }
  return "";
}

function addTab(): string {
  return `
    ${privilegeBanner()}
    <div class="card">
      <h2>添加路由</h2>
      <p class="sub">解析域名 → 确认目标 IP → 选择本地网关 → 写入静态路由，实现外网走代理、内网走本地。</p>
      ${stepper()}
      ${wizardBody()}
    </div>
    ${presetCard()}
  `;
}

function stepper(): string {
  const labels = ["选择域名", "确认 IP", "选择网关", "确认执行"];
  const items = labels
    .map((l, i) => {
      const n = i + 1;
      const cls = wizard.step === n ? "active" : wizard.step > n ? "done" : "";
      const inner = wizard.step > n ? icon("check", 13) : String(n);
      return `<div class="step ${cls}"><span class="num">${inner}</span>${l}</div>`;
    })
    .join(`<span class="step-arrow">${icon("arrowRight", 14)}</span>`);
  return `<div class="stepper">${items}</div>`;
}

function wizardBody(): string {
  if (wizard.busy && wizard.step === 2 && wizard.ips.length === 0) {
    return loadingBlock("正在解析域名并检测网关…");
  }
  switch (wizard.step) {
    case 1:
      return stepDomain();
    case 2:
      return stepIp();
    case 3:
      return stepGateway();
    case 4:
      return stepConfirm();
  }
}

function loadingBlock(text: string): string {
  return `<div class="empty"><div class="big">${icon("loader", 30, "spin")}</div>${esc(text)}</div>`;
}

function stepDomain(): string {
  return `
    <div class="field">
      <label class="lbl">输入域名</label>
      <div class="row">
        <input id="wiz-domain" class="grow mono" type="text" placeholder="例如 atrust.ugreensmart.com"
          value="${esc(wizard.domain)}" autocomplete="off" spellcheck="false" />
        <button class="btn primary" data-action="wiz-resolve">${icon("globe", 16)}解析域名</button>
      </div>
      <div class="hint">也可以直接点击下方预设，或在「记忆记录」里复用历史域名。</div>
    </div>`;
}

function stepIp(): string {
  const opts = wizard.ips
    .map((ip) => {
      const sel = ip === wizard.ip ? "selected" : "";
      return `<div class="opt ${sel}" data-action="wiz-pick-ip:${esc(ip)}">
        <span class="radio"></span><span>${esc(ip)}</span>
        <span style="flex:1"></span>
        <span class="tag muted">→ ${esc(ipToNetwork(ip))}/24</span>
      </div>`;
    })
    .join("");
  return `
    <div class="section-title">域名 ${esc(wizard.domain)} 解析到 ${wizard.ips.length} 个 IP</div>
    <div class="opt-list">${opts}</div>
    <div class="row">
      <span class="hint grow">目标网段：<b class="mono">${esc(wizard.network)}/24</b>（将路由整段指向本地网关）</span>
      <button class="btn ghost" data-action="wiz-reset">重新开始</button>
      <button class="btn primary" data-action="wiz-to-gateway">下一步${icon("arrowRight", 15)}</button>
    </div>`;
}

function stepGateway(): string {
  let opts = "";
  if (wizard.gateways.length) {
    opts = wizard.gateways
      .map((gw) => {
        const sel = gw === wizard.gateway ? "selected" : "";
        const priv = /^(192\.168\.|10\.|172\.)/.test(gw);
        return `<div class="opt ${sel}" data-action="wiz-pick-gw:${esc(gw)}">
          <span class="radio"></span><span>${esc(gw)}</span>
          <span style="flex:1"></span>
          ${priv ? '<span class="tag">本地网关</span>' : '<span class="tag muted">其他</span>'}
        </div>`;
      })
      .join("");
  } else {
    opts = `<div class="hint">未自动检测到网关，请手动输入本地网关地址。</div>`;
  }
  return `
    <div class="section-title">选择本地网关（通常是 192.168.x.x / 10.x.x.x）</div>
    <div class="opt-list">${opts}</div>
    <div class="field">
      <label class="lbl">或手动输入网关</label>
      <input id="wiz-gw-manual" class="mono" type="text" placeholder="例如 192.168.1.1"
        value="${esc(wizard.gateways.includes(wizard.gateway) ? "" : wizard.gateway)}"
        autocomplete="off" spellcheck="false" />
    </div>
    <div class="divider"></div>
    <div class="row">
      <span class="grow"></span>
      <button class="btn ghost" data-action="wiz-back">上一步</button>
      <button class="btn primary" data-action="wiz-to-preview">预览命令${icon("arrowRight", 15)}</button>
    </div>`;
}

function stepConfirm(): string {
  const cmds = wizard.preview
    .map((c) => `<div><span class="prompt">$</span> ${esc(c)}</div>`)
    .join("");
  const persistRow =
    platform.os === "windows"
      ? `<label class="switch" style="margin:14px 0;">
          <input type="checkbox" id="wiz-persist" ${wizard.persistent ? "checked" : ""} />
          <span class="track"></span>
          <span>永久路由（-p，重启后保留）</span>
        </label>`
      : `<div class="hint" style="margin:12px 0;">macOS 路由重启后失效，重启后需重新添加。</div>`;
  return `
    <div class="section-title">确认信息</div>
    <div class="row" style="gap:24px;margin-bottom:8px;flex-wrap:wrap;">
      <div><div class="hint">域名</div><b class="mono">${esc(wizard.domain || "—")}</b></div>
      <div><div class="hint">目标 IP</div><b class="mono">${esc(wizard.ip)}</b></div>
      <div><div class="hint">网段</div><b class="mono">${esc(wizard.network)}/24</b></div>
      <div><div class="hint">本地网关</div><b class="mono">${esc(wizard.gateway)}</b></div>
    </div>
    ${persistRow}
    <div class="section-title">将执行</div>
    <div class="cmd-box">${cmds}</div>
    <div class="divider"></div>
    <div class="row">
      <span class="grow"></span>
      <button class="btn ghost" data-action="wiz-back" ${wizard.busy ? "disabled" : ""}>上一步</button>
      <button class="btn primary" data-action="wiz-execute" ${wizard.busy ? "disabled" : ""}>
        ${wizard.busy ? icon("loader", 16, "spin") : icon("check", 16)}${wizard.busy ? "执行中…" : "执行添加"}
      </button>
    </div>`;
}

function presetCard(): string {
  const cards = state.presets.length
    ? state.presets
        .map(
          (p) => `
        <button class="preset" data-action="preset:${esc(p.id)}">
          <span class="pname"><span class="picon">${icon(p.domain.includes("code") ? "cpu" : "shield", 15)}</span>${esc(p.name)}</span>
          <span class="pdomain">${esc(p.domain)}</span>
        </button>`
        )
        .join("")
    : `<div class="hint">暂无预设，可在「设置」中添加。</div>`;
  return `
    <div class="card">
      <div class="row" style="margin-bottom:12px;">
        <div class="grow">
          <h2 style="margin:0;">预设域名</h2>
          <p class="sub" style="margin:2px 0 0;">点击卡片快速开始，或一键添加全部预设。</p>
        </div>
        <button class="btn primary" data-action="oneclick">${icon("zap", 16)}一键添加全部</button>
      </div>
      <div class="preset-grid">${cards}</div>
    </div>`;
}

// ---------------- 路由表 ----------------

function managedNetworks(): Set<string> {
  return new Set(state.history.filter((h) => h.action === "add" && h.ok && h.network).map((h) => h.network));
}

function canDelete(r: RouteEntry): boolean {
  const d = r.destination;
  if (!d || d === "0.0.0.0") return false;
  if (d.startsWith("127.") || d.startsWith("224.") || d.startsWith("255.")) return false;
  if (d === "default") return false;
  return true;
}

function routesTab(): string {
  const mine = managedNetworks();
  let body: string;
  if (routesLoading) {
    body = loadingBlock("正在读取路由表…");
  } else if (routesError) {
    body = `<div class="banner warn">${icon("alert", 18)}<span class="grow">${esc(routesError)}</span></div>`;
  } else {
    let list = routes;
    if (onlyMine) list = routes.filter((r) => mine.has(r.destination));
    if (!list.length) {
      body = `<div class="empty"><div class="big">${icon("server", 30)}</div>${
        onlyMine ? "还没有由 RouteLink 添加的路由" : "暂无路由数据"
      }</div>`;
    } else {
      const rows = list
        .map((r) => {
          const isMine = mine.has(r.destination);
          const badges = [
            r.persistent ? '<span class="badge-pill persist">永久</span>' : "",
            isMine ? '<span class="badge-pill mine">RouteLink</span>' : "",
          ]
            .filter(Boolean)
            .join(" ");
          const del = canDelete(r)
            ? `<button class="btn small danger" data-action="route-del:${esc(r.destination)}">${icon("trash", 14)}</button>`
            : "";
          return `<tr class="${isMine ? "managed" : ""}">
            <td class="mono">${esc(r.destination)}</td>
            <td class="mono">${esc(r.netmask || "—")}</td>
            <td class="mono">${esc(r.gateway)}</td>
            <td class="mono">${esc(r.interface || "—")}</td>
            <td class="mono">${esc(r.metric || "—")}</td>
            <td>${badges || "—"}</td>
            <td style="text-align:right;">${del}</td>
          </tr>`;
        })
        .join("");
      body = `<div class="table-wrap"><table>
        <thead><tr>
          <th>目标网段</th><th>子网掩码</th><th>网关</th><th>接口</th><th>${
            platform.os === "macos" ? "标志" : "跃点"
          }</th><th>标记</th><th></th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
    }
  }
  return `
    <div class="card">
      <div class="row" style="margin-bottom:14px;">
        <div class="grow"><h2 style="margin:0;">当前路由表</h2>
          <p class="sub" style="margin:2px 0 0;">实时读取系统 IPv4 路由，RouteLink 添加的条目会高亮标记。</p></div>
        <label class="switch"><input type="checkbox" id="only-mine" ${onlyMine ? "checked" : ""} />
          <span class="track"></span><span>只看我添加的</span></label>
        <button class="btn small" data-action="routes-refresh">${icon("refresh", 15)}刷新</button>
      </div>
      ${body}
    </div>`;
}

// ---------------- 记忆记录 ----------------

function historyTab(): string {
  const domainChips = state.customDomains.length
    ? `<div class="card">
        <h2>记忆的自定义域名</h2>
        <p class="sub">点击即可复用，开始新的添加流程。</p>
        <div class="chips">${state.customDomains
          .map(
            (d) => `<span class="dchip" data-action="hist-usedomain:${esc(d)}">
              ${esc(d)}<span class="x" data-action="domain-del:${esc(d)}" title="删除记忆">${icon("x", 12)}</span></span>`
          )
          .join("")}</div>
      </div>`
    : "";

  let histBody: string;
  if (!state.history.length) {
    histBody = `<div class="empty"><div class="big">${icon("clock", 30)}</div>还没有操作记录</div>`;
  } else {
    histBody = `<div class="hist">${state.history
      .map((h) => {
        const icoCls = !h.ok ? "fail" : h.action === "add" ? "add" : "del";
        const icoName = !h.ok ? "alert" : h.action === "add" ? "plus" : "trash";
        const title =
          h.action === "add"
            ? `添加 ${esc(h.domain || h.network)}`
            : `删除 ${esc(h.network)}`;
        const sub =
          h.action === "add"
            ? `${esc(h.ip)} → ${esc(h.network)}/24 via ${esc(h.gateway)} · ${esc(h.message)}`
            : `${esc(h.network)} · ${esc(h.message)}`;
        const readd =
          h.action === "add" && h.domain
            ? `<button class="btn small" data-action="hist-readd:${esc(h.id)}">${icon("refresh", 13)}重新添加</button>`
            : "";
        return `<div class="hist-item">
          <div class="ico ${icoCls}">${icon(icoName, 16)}</div>
          <div class="hist-main">
            <div class="h1">${title}</div>
            <div class="h2">${sub}</div>
          </div>
          <span class="hint">${fmtTime(h.ts)}</span>
          ${readd}
        </div>`;
      })
      .join("")}</div>`;
  }

  return `
    ${domainChips}
    <div class="card">
      <div class="row" style="margin-bottom:14px;">
        <div class="grow"><h2 style="margin:0;">操作记录</h2>
          <p class="sub" style="margin:2px 0 0;">所有添加 / 删除都会被记忆，重启应用后仍然保留。</p></div>
        ${state.history.length ? `<button class="btn small danger" data-action="hist-clear">${icon("trash", 14)}清空</button>` : ""}
      </div>
      ${histBody}
    </div>`;
}

// ---------------- 设置 ----------------

function settingsTab(): string {
  const presetRows = state.presets
    .map(
      (p) => `<div class="opt" style="cursor:default;font-family:inherit;">
        <span class="picon" style="width:28px;height:28px;">${icon(p.domain.includes("code") ? "cpu" : "shield", 15)}</span>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:600;">${esc(p.name)}</div>
          <div class="pdomain">${esc(p.domain)}</div>
        </div>
        <button class="btn small danger" data-action="preset-del:${esc(p.id)}">${icon("trash", 14)}</button>
      </div>`
    )
    .join("");

  return `
    <div class="card">
      <h2>常规</h2>
      <p class="sub">偏好设置会被记忆并自动应用。</p>
      <div class="field" style="margin-bottom:16px;">
        <label class="lbl">主题</label>
        <select id="set-theme" style="max-width:220px;">
          <option value="auto" ${state.settings.theme === "auto" ? "selected" : ""}>跟随系统</option>
          <option value="light" ${state.settings.theme === "light" ? "selected" : ""}>浅色</option>
          <option value="dark" ${state.settings.theme === "dark" ? "selected" : ""}>深色</option>
        </select>
      </div>
      <label class="switch" style="margin-bottom:16px;">
        <input type="checkbox" id="set-persist" ${state.settings.persistentDefault ? "checked" : ""} />
        <span class="track"></span><span>默认添加永久路由（Windows -p）</span>
      </label>
      <div class="field">
        <label class="lbl">默认 / 记忆网关</label>
        <input id="set-gateway" class="mono" type="text" style="max-width:280px;"
          placeholder="例如 192.168.1.1" value="${esc(state.settings.lastGateway)}"
          autocomplete="off" spellcheck="false" />
        <div class="hint">添加路由时会优先选用该网关。</div>
      </div>
    </div>

    <div class="card">
      <div class="row" style="margin-bottom:12px;">
        <h2 style="margin:0;" class="grow">预设域名</h2>
      </div>
      <div class="opt-list">${presetRows || '<div class="hint">暂无预设</div>'}</div>
      <div class="divider"></div>
      <div class="section-title">新增预设</div>
      <div class="row">
        <input id="np-name" type="text" placeholder="名称，如 内网 OA" style="max-width:200px;" autocomplete="off" />
        <input id="np-domain" class="mono grow" type="text" placeholder="域名，如 oa.example.com" autocomplete="off" spellcheck="false" />
        <button class="btn primary" data-action="preset-add">${icon("plus", 16)}添加</button>
      </div>
    </div>

    <div class="card">
      <h2>数据</h2>
      <p class="sub">RouteLink 仅在本机记忆配置，不上传任何信息。</p>
      <button class="btn danger small" data-action="settings-reset">${icon("alert", 14)}恢复默认设置（清空记忆）</button>
    </div>`;
}

// ============================ 行为 ============================

async function doResolve(domain: string, presetName = "") {
  domain = domain.trim();
  if (!domain) {
    toast("warn", "请输入域名");
    return;
  }
  wizard.domain = domain;
  wizard.presetName = presetName;
  wizard.busy = true;
  wizard.step = 2;
  wizard.ips = [];
  render();
  try {
    const ips = await api.resolveDomain(domain);
    wizard.ips = ips;
    wizard.ip = ips[0];
    wizard.network = ipToNetwork(ips[0]);
    // 记忆自定义域名（非预设）
    if (!state.presets.some((p) => p.domain === domain) && !state.customDomains.includes(domain)) {
      state.customDomains.unshift(domain);
      state.customDomains = state.customDomains.slice(0, 12);
      void persist();
    }
    // 同时检测网关
    try {
      const gws = await api.detectGateways();
      wizard.gateways = gws;
      wizard.gateway =
        state.settings.lastGateway && gws.includes(state.settings.lastGateway)
          ? state.settings.lastGateway
          : gws[0] || "";
    } catch {
      wizard.gateways = [];
      wizard.gateway = state.settings.lastGateway || "";
    }
  } catch (e) {
    toast("err", String(e));
    wizard.step = 1;
  } finally {
    wizard.busy = false;
    render();
  }
}

async function gotoPreview(manualGw: string) {
  if (manualGw.trim()) wizard.gateway = manualGw.trim();
  if (!isValidIpv4(wizard.gateway)) {
    toast("warn", "请选择或输入有效的网关地址");
    return;
  }
  try {
    wizard.preview = await api.previewRoute(wizard.ip, wizard.network, wizard.gateway, wizard.persistent);
  } catch (e) {
    toast("err", String(e));
    return;
  }
  wizard.step = 4;
  render();
}

async function execAdd() {
  wizard.busy = true;
  render();
  try {
    const r = await api.addRoute(wizard.ip, wizard.network, wizard.gateway, wizard.persistent);
    addHistory({
      action: "add",
      domain: wizard.domain,
      ip: wizard.ip,
      network: wizard.network,
      gateway: wizard.gateway,
      ok: true,
      message: r.message,
    });
    state.settings.lastGateway = wizard.gateway;
    void persist();
    toast(r.alreadyExisted ? "warn" : "ok", r.message);
    resetWizard();
    activeTab = "routes";
    render();
    void refreshRoutes();
  } catch (e) {
    addHistory({
      action: "add",
      domain: wizard.domain,
      ip: wizard.ip,
      network: wizard.network,
      gateway: wizard.gateway,
      ok: false,
      message: String(e),
    });
    toast("err", String(e));
    wizard.busy = false;
    render();
  }
}

async function oneClickAll() {
  if (!state.presets.length) {
    toast("warn", "没有预设域名");
    return;
  }
  if (platform.os === "windows" && platform.needsElevation) {
    toast("warn", "需要管理员权限，请先以管理员身份重启");
    return;
  }
  toast("info", "开始批量添加预设路由…");
  let gw = state.settings.lastGateway;
  try {
    const gws = await api.detectGateways();
    if (!gw || !gws.includes(gw)) gw = gws[0] || gw;
  } catch {
    if (!gw) {
      toast("err", "网关检测失败，请到「快速添加」手动选择网关");
      return;
    }
  }
  if (!isValidIpv4(gw)) {
    toast("err", "无可用网关地址");
    return;
  }
  for (const p of state.presets) {
    try {
      const ips = await api.resolveDomain(p.domain);
      const ip = ips[0];
      const net = ipToNetwork(ip);
      const r = await api.addRoute(ip, net, gw, state.settings.persistentDefault);
      addHistory({ action: "add", domain: p.domain, ip, network: net, gateway: gw, ok: true, message: r.message });
      toast(r.alreadyExisted ? "warn" : "ok", `${p.name}：${r.message}`);
    } catch (e) {
      addHistory({ action: "add", domain: p.domain, ip: "", network: "", gateway: gw, ok: false, message: String(e) });
      toast("err", `${p.name}：${e}`);
    }
  }
  state.settings.lastGateway = gw;
  void persist();
  void refreshRoutes();
}

async function refreshRoutes() {
  routesLoading = true;
  routesError = "";
  if (activeTab === "routes") render();
  try {
    routes = await api.listRoutes();
  } catch (e) {
    routesError = String(e);
    routes = [];
  } finally {
    routesLoading = false;
    render();
  }
}

async function delRoute(dest: string) {
  const ok = await confirmDialog(`确认删除目标网段 ${dest} 的路由？`, true);
  if (!ok) return;
  try {
    const r = await api.deleteRoute(dest);
    addHistory({ action: "delete", domain: "", ip: "", network: dest, gateway: "", ok: true, message: r.message });
    toast("ok", r.message);
    void refreshRoutes();
  } catch (e) {
    addHistory({ action: "delete", domain: "", ip: "", network: dest, gateway: "", ok: false, message: String(e) });
    toast("err", String(e));
  }
}

function reAdd(id: string) {
  const h = state.history.find((x) => x.id === id);
  if (!h) return;
  activeTab = "add";
  void doResolve(h.domain);
}

// ============================ 事件委托 ============================

function val(id: string): string {
  const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
  return el ? el.value : "";
}

app.addEventListener("click", async (e) => {
  const target = (e.target as HTMLElement).closest("[data-action]") as HTMLElement | null;
  if (!target) return;
  const action = target.dataset.action!;
  const [cmd, arg] = splitAction(action);

  switch (cmd) {
    case "tab":
      activeTab = arg as Tab;
      render();
      if (arg === "routes" && !routes.length && !routesError) void refreshRoutes();
      break;
    case "theme-toggle": {
      state.settings.theme = effectiveTheme() === "dark" ? "light" : "dark";
      applyTheme();
      void persist();
      render();
      break;
    }
    case "elevate":
      try {
        await api.elevateApp();
      } catch (err) {
        toast("warn", String(err));
      }
      break;
    case "preset": {
      const p = state.presets.find((x) => x.id === arg);
      if (p) {
        activeTab = "add";
        void doResolve(p.domain, p.name);
      }
      break;
    }
    case "wiz-resolve":
      void doResolve(val("wiz-domain"));
      break;
    case "wiz-pick-ip":
      wizard.ip = arg;
      wizard.network = ipToNetwork(arg);
      render();
      break;
    case "wiz-to-gateway":
      wizard.step = 3;
      render();
      break;
    case "wiz-pick-gw":
      wizard.gateway = arg;
      render();
      break;
    case "wiz-to-preview":
      void gotoPreview(val("wiz-gw-manual"));
      break;
    case "wiz-back":
      wizard.step = (Math.max(1, wizard.step - 1) as Wizard["step"]);
      render();
      break;
    case "wiz-execute":
      void execAdd();
      break;
    case "wiz-reset":
      resetWizard();
      render();
      break;
    case "oneclick":
      void oneClickAll();
      break;
    case "routes-refresh":
      void refreshRoutes();
      break;
    case "route-del":
      void delRoute(arg);
      break;
    case "hist-readd":
      reAdd(arg);
      break;
    case "hist-clear": {
      if (await confirmDialog("确认清空所有操作记录？", true)) {
        state.history = [];
        void persist();
        render();
      }
      break;
    }
    case "hist-usedomain":
      activeTab = "add";
      void doResolve(arg);
      break;
    case "domain-del":
      e.stopPropagation();
      state.customDomains = state.customDomains.filter((d) => d !== arg);
      void persist();
      render();
      break;
    case "preset-add": {
      const name = val("np-name").trim();
      const domain = val("np-domain").trim();
      if (!name || !domain) {
        toast("warn", "请填写名称和域名");
        break;
      }
      if (state.presets.some((p) => p.domain === domain)) {
        toast("warn", "该域名已存在");
        break;
      }
      state.presets.push({ id: "p-" + uid(), name, domain });
      void persist();
      toast("ok", "已添加预设");
      render();
      break;
    }
    case "preset-del":
      state.presets = state.presets.filter((p) => p.id !== arg);
      void persist();
      render();
      break;
    case "settings-reset": {
      if (await confirmDialog("确认恢复默认设置？这会清空记忆的域名、历史和预设。", true)) {
        state = defaultState();
        applyTheme();
        await persist();
        toast("ok", "已恢复默认设置");
        render();
      }
      break;
    }
  }
});

app.addEventListener("change", (e) => {
  const el = e.target as HTMLElement;
  const id = el.id;
  if (id === "wiz-persist") {
    wizard.persistent = (el as HTMLInputElement).checked;
    if (wizard.step === 4) void gotoPreview("");
  } else if (id === "only-mine") {
    onlyMine = (el as HTMLInputElement).checked;
    render();
  } else if (id === "set-theme") {
    state.settings.theme = (el as HTMLSelectElement).value as AppState["settings"]["theme"];
    applyTheme();
    void persist();
    render();
  } else if (id === "set-persist") {
    state.settings.persistentDefault = (el as HTMLInputElement).checked;
    void persist();
  } else if (id === "set-gateway") {
    state.settings.lastGateway = (el as HTMLInputElement).value.trim();
    void persist();
  }
});

app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const id = (e.target as HTMLElement).id;
  if (id === "wiz-domain") {
    e.preventDefault();
    void doResolve(val("wiz-domain"));
  } else if (id === "wiz-gw-manual") {
    e.preventDefault();
    void gotoPreview(val("wiz-gw-manual"));
  } else if (id === "np-domain" || id === "np-name") {
    e.preventDefault();
    (document.querySelector('[data-action="preset-add"]') as HTMLElement | null)?.click();
  }
});

function splitAction(action: string): [string, string] {
  const i = action.indexOf(":");
  if (i === -1) return [action, ""];
  return [action.slice(0, i), action.slice(i + 1)];
}

// ============================ 启动 ============================

async function boot() {
  try {
    platform = await api.getPlatformInfo();
  } catch {
    /* 保持默认 */
  }
  try {
    state = await api.loadState();
  } catch {
    state = defaultState();
  }
  wizard.persistent = state.settings.persistentDefault;
  applyTheme();
  render();
  void refreshRoutes();
}

void boot();
