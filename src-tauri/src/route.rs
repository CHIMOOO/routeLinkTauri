use serde::Serialize;
use std::process::Command;

#[cfg(target_os = "windows")]
use crate::gateway::decode_system_output;

/// 路由表中的一条记录（跨平台统一结构）
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RouteEntry {
    pub destination: String,
    pub netmask: String,
    pub gateway: String,
    pub interface: String,
    pub metric: String,
    pub persistent: bool,
}

/// 增删路由的结果
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    pub ok: bool,
    pub already_existed: bool,
    pub message: String,
}

impl OpResult {
    fn done(msg: &str) -> Self {
        OpResult { ok: true, already_existed: false, message: msg.to_string() }
    }
    fn existed(msg: &str) -> Self {
        OpResult { ok: true, already_existed: true, message: msg.to_string() }
    }
}

// ======================== Windows ========================

#[cfg(target_os = "windows")]
fn looks_like_ip(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    parts.len() == 4 && parts.iter().all(|p| p.parse::<u8>().is_ok())
}

#[cfg(target_os = "windows")]
fn is_elevation_error(text: &str) -> bool {
    let t = text.to_lowercase();
    t.contains("requires elevation")
        || t.contains("access is denied")
        || text.contains("需要提升")
        || text.contains("请求的操作需要提升")
        || text.contains("拒绝访问")
}

#[cfg(target_os = "windows")]
pub fn add_route(_ip: &str, network: &str, gateway: &str, persistent: bool) -> Result<OpResult, String> {
    let mut args: Vec<&str> = vec!["add", network, "mask", "255.255.255.0", gateway];
    if persistent {
        args.push("-p");
    }
    let output = Command::new("route")
        .args(&args)
        .output()
        .map_err(|e| format!("执行 route add 失败: {}", e))?;

    let combined = format!(
        "{} {}",
        decode_system_output(&output.stdout),
        decode_system_output(&output.stderr)
    );

    if output.status.success() {
        Ok(OpResult::done("路由添加成功"))
    } else if combined.contains("already exists") || combined.contains("对象已存在") {
        Ok(OpResult::existed("该路由已存在，无需重复添加"))
    } else if is_elevation_error(&combined) {
        Err("需要管理员权限，请点击右上角“以管理员身份重启”".to_string())
    } else {
        Err(format!("路由添加失败: {}", combined.trim()))
    }
}

#[cfg(target_os = "windows")]
pub fn delete_route(network: &str) -> Result<OpResult, String> {
    let output = Command::new("route")
        .args(["delete", network])
        .output()
        .map_err(|e| format!("执行 route delete 失败: {}", e))?;

    let combined = format!(
        "{} {}",
        decode_system_output(&output.stdout),
        decode_system_output(&output.stderr)
    );

    if output.status.success() {
        Ok(OpResult::done("路由删除成功"))
    } else if is_elevation_error(&combined) {
        Err("需要管理员权限，请点击右上角“以管理员身份重启”".to_string())
    } else if combined.to_lowercase().contains("not found")
        || combined.contains("找不到")
        || combined.contains("元素没有找到")
    {
        Ok(OpResult::done("未找到该路由（可能已删除）"))
    } else {
        Err(format!("删除失败: {}", combined.trim()))
    }
}

#[cfg(target_os = "windows")]
pub fn list_routes() -> Result<Vec<RouteEntry>, String> {
    let output = Command::new("route")
        .args(["print", "-4"])
        .output()
        .map_err(|e| format!("执行 route print 失败: {}", e))?;
    let text = decode_system_output(&output.stdout);
    Ok(parse_windows_routes(&text))
}

#[cfg(target_os = "windows")]
fn parse_windows_routes(text: &str) -> Vec<RouteEntry> {
    use std::collections::HashSet;
    let mut active: Vec<RouteEntry> = Vec::new();
    let mut persistent_set: HashSet<(String, String)> = HashSet::new();
    let mut section = 0u8; // 0=无 1=活动路由 2=永久路由

    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with("Active Routes") || line.contains("活动路由") {
            section = 1;
            continue;
        }
        if line.starts_with("Persistent Routes") || line.contains("永久路由") {
            section = 2;
            continue;
        }
        if line.starts_with("Network Destination")
            || line.starts_with("Network Address")
            || line.contains("网络目标")
            || line.contains("网络地址")
            || line.starts_with('=')
        {
            continue; // 表头 / 分隔线
        }

        let parts: Vec<&str> = line.split_whitespace().collect();
        match section {
            1 => {
                if parts.len() == 5 && looks_like_ip(parts[0]) {
                    active.push(RouteEntry {
                        destination: parts[0].to_string(),
                        netmask: parts[1].to_string(),
                        gateway: parts[2].to_string(),
                        interface: parts[3].to_string(),
                        metric: parts[4].to_string(),
                        persistent: false,
                    });
                }
            }
            2 => {
                if parts.len() == 4 && looks_like_ip(parts[0]) {
                    persistent_set.insert((parts[0].to_string(), parts[1].to_string()));
                }
            }
            _ => {}
        }
    }

    for e in active.iter_mut() {
        if persistent_set.contains(&(e.destination.clone(), e.netmask.clone())) {
            e.persistent = true;
        }
    }
    active
}

#[cfg(target_os = "windows")]
pub fn preview_command(_ip: &str, network: &str, gateway: &str, persistent: bool) -> Vec<String> {
    vec![format!(
        "route add {} mask 255.255.255.0 {}{}",
        network,
        gateway,
        if persistent { " -p" } else { "" }
    )]
}

// ======================== macOS ========================

/// 通过 osascript 以管理员权限执行 shell 命令（弹出系统原生授权对话框）
#[cfg(target_os = "macos")]
fn run_privileged(script: &str) -> Result<String, String> {
    let escaped = script.replace('\\', "\\\\").replace('"', "\\\"");
    let apple = format!(
        "do shell script \"{}\" with administrator privileges",
        escaped
    );
    let output = Command::new("osascript")
        .args(["-e", &apple])
        .output()
        .map_err(|e| format!("执行 osascript 失败: {}", e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

#[cfg(target_os = "macos")]
fn is_user_cancel(e: &str) -> bool {
    e.contains("User canceled") || e.contains("用户已取消") || e.contains("(-128)")
}

#[cfg(target_os = "macos")]
pub fn add_route(_ip: &str, network: &str, gateway: &str, _persistent: bool) -> Result<OpResult, String> {
    // 只添加 /24 网段路由：它已覆盖目标主机 IP，主机路由是冗余的，
    // 且会导致与 delete_route 不对称（删除时会残留 /32 主机路由）。
    // 单条命令也避免了 ";" 拼接时 do shell script 只取最后一条退出码、
    // 从而掩盖前一条命令失败的问题。
    let net_cidr = format!("{}/24", network);
    let script = format!("route -n add -net {} {}", net_cidr, gateway);
    match run_privileged(&script) {
        Ok(_) => Ok(OpResult::done("路由添加成功")),
        Err(e) => {
            if e.contains("File exists") {
                Ok(OpResult::existed("该路由已存在，无需重复添加"))
            } else if is_user_cancel(&e) {
                Err("已取消授权".to_string())
            } else {
                Err(format!("路由添加失败: {}", e))
            }
        }
    }
}

#[cfg(target_os = "macos")]
pub fn delete_route(network: &str) -> Result<OpResult, String> {
    let net_cidr = format!("{}/24", network);
    let script = format!("route -n delete -net {}", net_cidr);
    match run_privileged(&script) {
        Ok(_) => Ok(OpResult::done("路由删除成功")),
        Err(e) => {
            if e.contains("not in table") {
                Ok(OpResult::done("未找到该路由（可能已删除）"))
            } else if is_user_cancel(&e) {
                Err("已取消授权".to_string())
            } else {
                Err(format!("删除失败: {}", e))
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn looks_like_netif(s: &str) -> bool {
    // en0 / lo0 / utun3 / gif0 等
    let bytes = s.as_bytes();
    !s.is_empty()
        && bytes[0].is_ascii_alphabetic()
        && bytes.iter().last().map(|b| b.is_ascii_digit()).unwrap_or(false)
        && !s.contains('.')
}

#[cfg(target_os = "macos")]
pub fn list_routes() -> Result<Vec<RouteEntry>, String> {
    let output = Command::new("netstat")
        .args(["-rn", "-f", "inet"])
        .output()
        .map_err(|e| format!("执行 netstat 失败: {}", e))?;
    let text = String::from_utf8_lossy(&output.stdout);

    let mut routes = Vec::new();
    let mut started = false;
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.is_empty() {
            continue;
        }
        if parts[0] == "Destination" {
            started = true;
            continue;
        }
        if !started || parts.len() < 4 {
            continue;
        }
        // 列：Destination Gateway Flags [Refs Use] Netif [Expire]
        let netif = parts
            .iter()
            .skip(2)
            .find(|p| looks_like_netif(p))
            .map(|s| s.to_string())
            .unwrap_or_default();
        routes.push(RouteEntry {
            destination: parts[0].to_string(),
            netmask: String::new(),
            gateway: parts[1].to_string(),
            interface: netif,
            metric: parts[2].to_string(), // Flags 放在 metric 列展示
            persistent: false,
        });
    }
    Ok(routes)
}

#[cfg(target_os = "macos")]
pub fn preview_command(_ip: &str, network: &str, gateway: &str, _persistent: bool) -> Vec<String> {
    vec![format!("sudo route -n add -net {}/24 {}", network, gateway)]
}

// ======================== 不支持的平台 ========================

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn add_route(_ip: &str, _network: &str, _gateway: &str, _persistent: bool) -> Result<OpResult, String> {
    Err("当前操作系统不支持路由操作".to_string())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn delete_route(_network: &str) -> Result<OpResult, String> {
    Err("当前操作系统不支持路由操作".to_string())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn list_routes() -> Result<Vec<RouteEntry>, String> {
    Err("当前操作系统不支持路由操作".to_string())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn preview_command(_ip: &str, _network: &str, _gateway: &str, _persistent: bool) -> Vec<String> {
    vec!["不支持的操作系统".to_string()]
}
