import { invoke } from "@tauri-apps/api/core";

export type OsKind = "windows" | "macos" | "other";

export interface PlatformInfo {
  os: OsKind;
  isAdmin: boolean;
  needsElevation: boolean;
}

export interface OpResult {
  ok: boolean;
  alreadyExisted: boolean;
  message: string;
}

export interface RouteEntry {
  destination: string;
  netmask: string;
  gateway: string;
  interface: string;
  metric: string;
  persistent: boolean;
}

export interface Preset {
  id: string;
  name: string;
  domain: string;
}

export type RouteAction = "add" | "delete";

export interface HistoryEntry {
  id: string;
  ts: number;
  action: RouteAction;
  domain: string;
  ip: string;
  network: string;
  gateway: string;
  ok: boolean;
  message: string;
}

export interface Settings {
  persistentDefault: boolean;
  theme: "auto" | "light" | "dark";
  lastGateway: string;
}

export interface AppState {
  presets: Preset[];
  customDomains: string[];
  history: HistoryEntry[];
  settings: Settings;
}

export const api = {
  getPlatformInfo: () => invoke<PlatformInfo>("get_platform_info"),
  resolveDomain: (domain: string) => invoke<string[]>("resolve_domain", { domain }),
  detectGateways: () => invoke<string[]>("detect_gateways"),
  previewRoute: (ip: string, network: string, gateway: string, persistent: boolean) =>
    invoke<string[]>("preview_route", { ip, network, gateway, persistent }),
  addRoute: (ip: string, network: string, gateway: string, persistent: boolean) =>
    invoke<OpResult>("add_route", { ip, network, gateway, persistent }),
  deleteRoute: (network: string) => invoke<OpResult>("delete_route", { network }),
  listRoutes: () => invoke<RouteEntry[]>("list_routes"),
  elevateApp: () => invoke<void>("elevate_app"),
  loadState: () => invoke<AppState>("load_state"),
  saveState: (state: AppState) => invoke<void>("save_state", { state }),
};

/** 将 IPv4 转为 /24 网段（前端即时计算，避免往返） */
export function ipToNetwork(ip: string): string {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  return m ? `${m[1]}.${m[2]}.${m[3]}.0` : ip;
}

export function isValidIpv4(s: string): boolean {
  const m = s.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  return m.slice(1).every((p) => Number(p) <= 255);
}
