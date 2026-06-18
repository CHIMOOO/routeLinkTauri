# RouteLink (Tauri 2 可视化版)

VPN 路由管理工具 —— 解决 **VPN 全局代理** 与 **内网服务**（零信任 aTrust、AI 大模型等）的路由冲突。

这是 [`routeLink`](../routeLink) 命令行工具的 Tauri 2 重构版：在保留原有跨平台路由内核的同时，提供 **可视化操作** 与 **配置记忆** 能力，兼容 **Windows** 与 **macOS**。

## 原理

开启全局 VPN 后，所有流量都走代理通道，导致内网服务不可达。RouteLink 通过添加静态路由，把特定内网 IP 段的流量指向本地网关，实现 **外网走代理、内网走本地** 的分流。

```
route add 58.250.119.0 mask 255.255.255.0 192.168.1.1 -p   # Windows
sudo route -n add -net 58.250.119.0/24 192.168.1.1         # macOS
```

## 功能

- **可视化向导**：解析域名 → 选择目标 IP → 选择本地网关 → 预览命令 → 一键写入，四步完成。
- **预设域名**：内置零信任 aTrust、AI 大模型，可在「设置」中自由增删。
- **一键批量**：为所有预设域名自动添加路由。
- **实时路由表**：解析系统 IPv4 路由表，高亮 RouteLink 添加的条目，支持逐条删除。
- **配置记忆**：自定义域名、操作历史、偏好设置（主题 / 永久路由 / 默认网关）持久化到本机，重启后保留。可在历史里一键「重新添加」。
- **自动检测**：DNS 解析、默认网关自动检测并按本地网段优先排序。
- **权限处理**：
  - Windows —— 检测管理员状态，一键「以管理员身份重启」（UAC）。
  - macOS —— 执行路由命令时通过系统授权对话框（`osascript ... with administrator privileges`）。
- **明暗主题**：跟随系统 / 浅色 / 深色。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 框架 | Tauri 2 |
| 后端 | Rust（复用 routeLink 的 dns / gateway / route / privilege 内核）|
| 前端 | Vite + 原生 TypeScript（零运行时框架，构建快、体积小）|
| 记忆 | `app_config_dir/state.json`（serde_json）|

## 开发

```bash
# 安装依赖
pnpm install

# 启动开发（热重载）
pnpm tauri:dev

# 仅构建前端
pnpm build
```

## 构建发布版

```bash
pnpm tauri:build
```

构建产物：

- **Windows**：`src-tauri/target/release/RouteLink.exe`，安装包位于 `src-tauri/target/release/bundle/`（MSI / NSIS）。
- **macOS**：`src-tauri/target/release/bundle/macos/RouteLink.app` 与 `dmg/`。

> macOS 需在 macOS 上构建（生成 `.app` / `.dmg`）。Windows 上无法交叉编译 macOS。

## 使用

1. 打开应用。
   - Windows：若顶部显示「非管理员」，点击 **以管理员身份重启**。
   - macOS：直接使用，执行时会弹出系统授权框。
2. 在 **快速添加** 点击预设卡片，或输入自定义域名，按向导完成添加。
3. 在 **路由表** 查看 / 删除当前路由。
4. 在 **记忆记录** 复用历史域名或重新添加。
5. 在 **设置** 管理预设与偏好。

## 与命令行版的对应关系

| 命令行 (`routeLink`) | 可视化版 (`routeLinkTauri`) |
| --- | --- |
| `dialoguer` 交互菜单 | 图形向导 + 标签页 |
| `dns.rs` | `src-tauri/src/dns.rs`（复用）|
| `gateway.rs` | `src-tauri/src/gateway.rs`（复用 + 私网优先）|
| `route.rs`（println 输出）| `src-tauri/src/route.rs`（返回结构化数据 + 路由表解析）|
| `privilege.rs`（启动即提权）| `privilege.rs` + UI 按需提权 / macOS osascript |
| 无记忆 | `store.rs` 持久化记忆 |

## 配置文件位置

- Windows：`%APPDATA%\com.fizzlycode.routelink\state.json`
- macOS：`~/Library/Application Support/com.fizzlycode.routelink/state.json`
