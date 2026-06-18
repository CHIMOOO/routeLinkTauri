use std::process::Command;

// ======================== Windows ========================

/// 通过 `net session` 检测是否以管理员权限运行
#[cfg(target_os = "windows")]
pub fn is_admin() -> bool {
    Command::new("cmd")
        .args(["/C", "net session >nul 2>&1"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// 通过 PowerShell `Start-Process -Verb RunAs` 触发 UAC，以管理员身份重新启动应用。
/// 返回 Ok 表示用户已接受 UAC（新进程已启动），调用方随后应退出当前进程。
#[cfg(target_os = "windows")]
pub fn elevate() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("获取程序路径失败: {}", e))?;
    let exe_str = exe.to_string_lossy().to_string().replace('\'', "''");

    // try/catch 确保 UAC 被取消时 powershell 以非 0 退出，避免误退当前进程
    let cmd = format!(
        "try {{ Start-Process -FilePath '{}' -Verb RunAs -ErrorAction Stop }} catch {{ exit 1 }}",
        exe_str
    );

    let status = Command::new("powershell")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &cmd])
        .status()
        .map_err(|e| format!("提权启动失败: {}", e))?;

    if status.success() {
        Ok(())
    } else {
        Err("用户取消了管理员授权".to_string())
    }
}

// ======================== macOS ========================

/// 通过 `id -u` 检测是否为 root
#[cfg(target_os = "macos")]
pub fn is_admin() -> bool {
    Command::new("id")
        .arg("-u")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "0")
        .unwrap_or(false)
}

/// macOS 的 GUI 应用无法整体以 root 运行；执行路由命令时通过 osascript 单独授权。
#[cfg(target_os = "macos")]
pub fn elevate() -> Result<(), String> {
    Err("macOS 无需整体提权，执行路由操作时会自动弹出系统授权".to_string())
}

// ======================== 不支持的平台 ========================

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn is_admin() -> bool {
    false
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn elevate() -> Result<(), String> {
    Err("当前操作系统不支持自动提权".to_string())
}
