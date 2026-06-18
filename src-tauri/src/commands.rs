use crate::route::{OpResult, RouteEntry};
use crate::store::AppState;
use crate::{dns, gateway, privilege, route, store};
use serde::Serialize;
use tauri::{AppHandle, Runtime};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String, // "windows" | "macos" | "other"
    pub is_admin: bool,
    pub needs_elevation: bool, // 仅 Windows 非管理员时为 true
}

#[tauri::command]
pub fn get_platform_info() -> PlatformInfo {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "other"
    };
    let is_admin = privilege::is_admin();
    PlatformInfo {
        os: os.to_string(),
        is_admin,
        needs_elevation: cfg!(target_os = "windows") && !is_admin,
    }
}

#[tauri::command]
pub fn resolve_domain(domain: String) -> Result<Vec<String>, String> {
    dns::resolve(&domain)
}

#[tauri::command]
pub fn ip_to_network(ip: String) -> String {
    dns::ip_to_network(&ip)
}

#[tauri::command]
pub fn detect_gateways() -> Result<Vec<String>, String> {
    let mut gws = gateway::detect_all()?;
    // 私有网段网关优先排序，方便用户选择本地网关
    gws.sort_by_key(|g| !gateway::is_private_ip(g));
    Ok(gws)
}

#[tauri::command]
pub fn preview_route(
    ip: String,
    network: String,
    gateway: String,
    persistent: bool,
) -> Vec<String> {
    route::preview_command(&ip, &network, &gateway, persistent)
}

#[tauri::command]
pub fn add_route(
    ip: String,
    network: String,
    gateway: String,
    persistent: bool,
) -> Result<OpResult, String> {
    if !dns::is_valid_ipv4(&ip) {
        return Err("目标 IP 格式不正确".to_string());
    }
    if !dns::is_valid_ipv4(&gateway) {
        return Err("网关地址格式不正确".to_string());
    }
    if !dns::is_valid_ipv4(&network) {
        return Err("目标网段格式不正确".to_string());
    }
    route::add_route(&ip, &network, &gateway, persistent)
}

#[tauri::command]
pub fn delete_route(network: String) -> Result<OpResult, String> {
    if network.trim().is_empty() {
        return Err("目标网段不能为空".to_string());
    }
    route::delete_route(&network)
}

#[tauri::command]
pub fn list_routes() -> Result<Vec<RouteEntry>, String> {
    route::list_routes()
}

/// Windows: 以管理员身份重启应用（UAC）。接受后退出当前进程。
#[tauri::command]
pub fn elevate_app<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    privilege::elevate()?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn load_state<R: Runtime>(app: AppHandle<R>) -> AppState {
    store::load(&app)
}

#[tauri::command]
pub fn save_state<R: Runtime>(app: AppHandle<R>, state: AppState) -> Result<(), String> {
    store::save(&app, &state)
}
