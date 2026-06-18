// Windows release 构建下隐藏控制台窗口
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    route_link_tauri_lib::run()
}
