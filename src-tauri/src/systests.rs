//! 针对真实系统命令的集成测试（非特权操作）：
//! 验证 DNS 解析、网关检测、路由表解析能在真实系统输出上正确工作。
//! 运行：`cargo test -- --nocapture`

#[test]
fn resolve_localhost() {
    // localhost 无需网络即可解析，验证 DNS 流程
    let ips = crate::dns::resolve("localhost").expect("解析 localhost 失败");
    println!("[dns] localhost -> {:?}", ips);
    assert!(ips.iter().any(|ip| ip == "127.0.0.1"));
    assert_eq!(crate::dns::ip_to_network("58.250.119.75"), "58.250.119.0");
}

#[test]
fn detect_real_gateways() {
    let gws = crate::gateway::detect_all().expect("检测网关失败");
    println!("[gateway] detected = {:?}", gws);
    assert!(!gws.is_empty(), "应至少检测到一个默认网关");
    // 不应包含广播地址
    assert!(!gws.iter().any(|g| g.ends_with(".255")));
}

#[test]
fn list_real_routes() {
    let routes = crate::route::list_routes().expect("读取路由表失败");
    println!("[route] count = {}", routes.len());
    for r in routes.iter().take(6) {
        println!(
            "    {} mask {} -> {} ({}) metric={} persist={}",
            r.destination, r.netmask, r.gateway, r.interface, r.metric, r.persistent
        );
    }
    assert!(!routes.is_empty(), "路由表应至少有一条记录");
    // 每条记录的目标地址应为合法 IPv4
    assert!(routes.iter().all(|r| crate::dns::is_valid_ipv4(&r.destination)));
}

#[test]
fn appstate_serde_roundtrip_camelcase() {
    use crate::store::{AppState, HistoryEntry};
    let mut s = AppState::default();
    s.settings.last_gateway = "192.168.1.1".to_string();
    s.custom_domains.push("oa.example.com".to_string());
    s.history.push(HistoryEntry {
        id: "h1".into(),
        ts: 1_700_000_000_000,
        action: "add".into(),
        domain: "atrust.ugreensmart.com".into(),
        ip: "58.250.119.75".into(),
        network: "58.250.119.0".into(),
        gateway: "192.168.1.1".into(),
        ok: true,
        message: "路由添加成功".into(),
    });

    let json = serde_json::to_string(&s).expect("序列化失败");
    // 前端依赖 camelCase 字段名
    assert!(json.contains("\"persistentDefault\""), "应为 camelCase: persistentDefault");
    assert!(json.contains("\"lastGateway\""), "应为 camelCase: lastGateway");
    assert!(json.contains("\"customDomains\""), "应为 camelCase: customDomains");

    let back: AppState = serde_json::from_str(&json).expect("反序列化失败");
    assert_eq!(back.settings.last_gateway, "192.168.1.1");
    assert_eq!(back.history.len(), 1);
    assert_eq!(back.history[0].domain, "atrust.ugreensmart.com");
    assert_eq!(back.presets.len(), 2);

    // 旧版本/部分字段缺失时应回退默认（serde(default) 行为）
    let partial = "{\"customDomains\":[\"x.com\"]}";
    let loaded: AppState = serde_json::from_str(partial).expect("部分 JSON 应可解析");
    assert_eq!(loaded.custom_domains, vec!["x.com".to_string()]);
    assert!(loaded.settings.persistent_default, "缺省时 persistentDefault 应为 true");
    assert_eq!(loaded.presets.len(), 2, "缺省时应保留预设");
}

#[test]
fn preview_command_shape() {
    let cmds = crate::route::preview_command("58.250.119.75", "58.250.119.0", "192.168.1.1", true);
    println!("[preview] {:?}", cmds);
    assert!(!cmds.is_empty());
    // 预览命令应包含目标网段与网关
    assert!(cmds.iter().any(|c| c.contains("58.250.119.0") && c.contains("192.168.1.1")));
}
