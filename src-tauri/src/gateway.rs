use std::process::Command;

/// Windows 下将命令输出的字节（GBK/CP936 编码）解码为 UTF-8 字符串
#[cfg(target_os = "windows")]
pub fn decode_system_output(bytes: &[u8]) -> String {
    let (cow, _, _) = encoding_rs::GBK.decode(bytes);
    cow.into_owned()
}

/// 非 Windows 平台直接按 UTF-8 解码
#[cfg(not(target_os = "windows"))]
pub fn decode_system_output(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// 判断是否为私有网段 IP（自动选网关时优先）
pub fn is_private_ip(ip: &str) -> bool {
    ip.starts_with("192.168.") || ip.starts_with("10.") || ip.starts_with("172.")
}

/// 检查字符串是否为合法的 IPv4 单播地址（排除广播地址 .255 与 .0）
fn is_valid_gateway_ip(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    for (i, part) in parts.iter().enumerate() {
        match part.parse::<u16>() {
            Ok(n) if n <= 255 => {
                if i == 3 && (n == 255 || n == 0) {
                    return false;
                }
            }
            _ => return false,
        }
    }
    true
}

/// 检测所有默认网关，返回去重后的网关 IP 列表
#[cfg(target_os = "windows")]
pub fn detect_all() -> Result<Vec<String>, String> {
    let output = Command::new("route")
        .args(["print", "0.0.0.0"])
        .output()
        .map_err(|e| format!("执行 route print 失败: {}", e))?;

    let text = decode_system_output(&output.stdout);
    let mut gateways: Vec<String> = Vec::new();

    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        // 格式: Network Destination | Netmask | Gateway | Interface | Metric
        if parts.len() >= 5 && parts[0] == "0.0.0.0" && parts[1] == "0.0.0.0" {
            let gw = parts[2].to_string();
            if gw != "0.0.0.0" && is_valid_gateway_ip(&gw) && !gateways.contains(&gw) {
                gateways.push(gw);
            }
        }
    }

    if gateways.is_empty() {
        return Err("未能从路由表检测到默认网关".to_string());
    }

    Ok(gateways)
}

#[cfg(target_os = "macos")]
pub fn detect_all() -> Result<Vec<String>, String> {
    let output = Command::new("netstat")
        .args(["-nr"])
        .output()
        .map_err(|e| format!("执行 netstat -nr 失败: {}", e))?;

    let text = String::from_utf8_lossy(&output.stdout);
    let mut gateways: Vec<String> = Vec::new();

    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 2 && parts[0] == "default" {
            let gw = parts[1].to_string();
            // 过滤掉链路本地地址和非 IP 格式（macOS 网关可能是接口名）
            if is_valid_gateway_ip(&gw) && !gateways.contains(&gw) {
                gateways.push(gw);
            }
        }
    }

    if gateways.is_empty() {
        return Err("未能从路由表检测到默认网关".to_string());
    }

    Ok(gateways)
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn detect_all() -> Result<Vec<String>, String> {
    Err("当前操作系统不支持自动检测网关".to_string())
}
