use std::net::ToSocketAddrs;

/// 解析域名，返回所有去重排序后的 IPv4 地址
pub fn resolve(domain: &str) -> Result<Vec<String>, String> {
    let domain = domain.trim();
    if domain.is_empty() {
        return Err("域名不能为空".to_string());
    }

    let addrs = (domain, 0u16)
        .to_socket_addrs()
        .map_err(|e| format!("DNS 解析 {} 失败: {}", domain, e))?;

    let mut ips: Vec<String> = addrs
        .filter(|a| a.is_ipv4())
        .map(|a| a.ip().to_string())
        .collect();

    ips.sort();
    ips.dedup();

    if ips.is_empty() {
        return Err(format!("未解析到 {} 的 IPv4 地址", domain));
    }

    Ok(ips)
}

/// 将 IP 转为 /24 网段地址（最后一位替换为 0）
pub fn ip_to_network(ip: &str) -> String {
    let parts: Vec<&str> = ip.split('.').collect();
    if parts.len() == 4 {
        format!("{}.{}.{}.0", parts[0], parts[1], parts[2])
    } else {
        ip.to_string()
    }
}

/// 校验是否为合法的 IPv4 地址字符串
pub fn is_valid_ipv4(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    parts.len() == 4 && parts.iter().all(|p| p.parse::<u8>().is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn network_is_slash_24() {
        assert_eq!(ip_to_network("58.250.119.75"), "58.250.119.0");
        assert_eq!(ip_to_network("10.1.2.3"), "10.1.2.0");
    }

    #[test]
    fn ipv4_validation() {
        assert!(is_valid_ipv4("192.168.1.1"));
        assert!(!is_valid_ipv4("192.168.1"));
        assert!(!is_valid_ipv4("192.168.1.256"));
        assert!(!is_valid_ipv4("abc"));
    }
}
