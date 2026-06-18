mod commands;
mod dns;
mod gateway;
mod privilege;
mod route;
mod store;

#[cfg(test)]
mod systests;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_platform_info,
            commands::resolve_domain,
            commands::ip_to_network,
            commands::detect_gateways,
            commands::preview_route,
            commands::add_route,
            commands::delete_route,
            commands::list_routes,
            commands::elevate_app,
            commands::load_state,
            commands::save_state,
        ])
        .run(tauri::generate_context!())
        .expect("启动 RouteLink 失败");
}
