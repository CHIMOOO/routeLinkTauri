use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, Runtime};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    pub domain: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub ts: i64,
    pub action: String, // "add" | "delete"
    pub domain: String,
    pub ip: String,
    pub network: String,
    pub gateway: String,
    pub ok: bool,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "default_true")]
    pub persistent_default: bool,
    #[serde(default = "default_theme")]
    pub theme: String, // "auto" | "light" | "dark"
    #[serde(default)]
    pub last_gateway: String,
}

fn default_true() -> bool {
    true
}
fn default_theme() -> String {
    "auto".to_string()
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            persistent_default: true,
            theme: "auto".to_string(),
            last_gateway: String::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    #[serde(default = "default_presets")]
    pub presets: Vec<Preset>,
    #[serde(default)]
    pub custom_domains: Vec<String>,
    #[serde(default)]
    pub history: Vec<HistoryEntry>,
    #[serde(default)]
    pub settings: Settings,
}

fn default_presets() -> Vec<Preset> {
    vec![
        Preset {
            id: "preset-atrust".to_string(),
            name: "零信任 aTrust".to_string(),
            domain: "atrust.ugreensmart.com".to_string(),
        },
        Preset {
            id: "preset-aimodel".to_string(),
            name: "AI 大模型".to_string(),
            domain: "code.ugreencloud.com".to_string(),
        },
    ]
}

impl Default for AppState {
    fn default() -> Self {
        AppState {
            presets: default_presets(),
            custom_domains: Vec::new(),
            history: Vec::new(),
            settings: Settings::default(),
        }
    }
}

fn state_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("获取配置目录失败: {}", e))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("创建配置目录失败: {}", e))?;
    }
    Ok(dir.join("state.json"))
}

/// 加载持久化状态；文件缺失或损坏时回退到默认值（不丢失预设）
pub fn load<R: Runtime>(app: &AppHandle<R>) -> AppState {
    match state_path(app).and_then(|p| {
        if p.exists() {
            fs::read_to_string(&p).map_err(|e| e.to_string())
        } else {
            Err("not found".to_string())
        }
    }) {
        Ok(text) => serde_json::from_str::<AppState>(&text).unwrap_or_default(),
        Err(_) => AppState::default(),
    }
}

/// 将状态写入磁盘
pub fn save<R: Runtime>(app: &AppHandle<R>, state: &AppState) -> Result<(), String> {
    let p = state_path(app)?;
    let text = serde_json::to_string_pretty(state).map_err(|e| format!("序列化失败: {}", e))?;
    fs::write(&p, text).map_err(|e| format!("写入配置失败: {}", e))?;
    Ok(())
}
