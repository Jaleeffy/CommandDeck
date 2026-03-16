use regex::Regex;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewWindow, WindowEvent};

const TRAY_SHOW_ID: &str = "tray_show_main";
const TRAY_HIDE_ID: &str = "tray_hide_main";
const TRAY_QUIT_ID: &str = "tray_quit";
const MAIN_WINDOW_LABEL: &str = "main";

struct AppRuntimeState {
    allow_exit: AtomicBool,
    close_to_tray_enabled: AtomicBool,
}

impl Default for AppRuntimeState {
    fn default() -> Self {
        Self {
            allow_exit: AtomicBool::new(false),
            close_to_tray_enabled: AtomicBool::new(true),
        }
    }
}

#[derive(Clone, Copy)]
struct ToolConfig {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    command: &'static str,
    npm_package: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ToolVersion {
    id: String,
    name: String,
    description: String,
    local_version: Option<String>,
    latest_version: Option<String>,
    status: ToolStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "lowercase")]
enum ToolStatus {
    Installed,
    Update,
    Missing,
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ActionResult {
    success: bool,
    message: String,
    detail: Option<String>,
}

#[derive(Debug, Deserialize)]
struct NpmRegistryResponse {
    #[serde(rename = "dist-tags")]
    dist_tags: NpmDistTags,
}

#[derive(Debug, Deserialize)]
struct NpmDistTags {
    latest: Option<String>,
}

const TOOLS: [ToolConfig; 9] = [
    ToolConfig {
        id: "claude-code",
        name: "Claude Code",
        description: "Anthropic AI 编程助手",
        command: "claude",
        npm_package: "@anthropic-ai/claude-code",
    },
    ToolConfig {
        id: "openai-codex",
        name: "OpenAI Codex",
        description: "OpenAI Codex CLI",
        command: "codex",
        npm_package: "@openai/codex",
    },
    ToolConfig {
        id: "open-code",
        name: "OpenCode",
        description: "开源 AI 编程助手",
        command: "opencode",
        npm_package: "opencode-ai",
    },
    ToolConfig {
        id: "qwen-code",
        name: "Qwen Code",
        description: "通义千问编程助手",
        command: "qwen-code",
        npm_package: "qwen-code",
    },
    ToolConfig {
        id: "gemini-cli",
        name: "Gemini CLI",
        description: "Google Gemini CLI",
        command: "gemini",
        npm_package: "gemini-cli",
    },
    ToolConfig {
        id: "iflow-cli",
        name: "iFlow CLI",
        description: "iFlow 状态管理",
        command: "iflow",
        npm_package: "iflow",
    },
    ToolConfig {
        id: "github-copilot",
        name: "GitHub Copilot",
        description: "GitHub Copilot CLI",
        command: "github-copilot",
        npm_package: "@githubnext/github-copilot-cli",
    },
    ToolConfig {
        id: "kimi-cli",
        name: "Kimi CLI",
        description: "月之暗面 Kimi CLI",
        command: "kimi",
        npm_package: "kimi-cli",
    },
    ToolConfig {
        id: "openclaw",
        name: "OpenClaw",
        description: "多通道 AI 网关",
        command: "openclaw",
        npm_package: "openclaw",
    },
];

fn version_regex() -> &'static Regex {
    static VERSION_REGEX: OnceLock<Regex> = OnceLock::new();
    VERSION_REGEX.get_or_init(|| {
        Regex::new(r"(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)")
            .expect("version regex should be valid")
    })
}

fn npm_client() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("ai-tool-version-manager/0.1.1")
        .build()
        .expect("npm client should build")
}

fn find_tool(tool_id: &str) -> Option<&'static ToolConfig> {
    TOOLS.iter().find(|tool| tool.id == tool_id)
}

#[cfg(target_os = "windows")]
fn run_command(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new("cmd")
        .arg("/C")
        .arg(program)
        .args(args)
        .output()
        .map_err(|error| format!("命令执行失败({program}): {error}"))
}

#[cfg(not(target_os = "windows"))]
fn run_command(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
    Command::new(program)
        .args(args)
        .output()
        .map_err(|error| format!("命令执行失败({program}): {error}"))
}

fn extract_version(output: &str) -> Option<String> {
    version_regex()
        .captures(output)
        .and_then(|captures| captures.get(1))
        .map(|value| value.as_str().to_string())
}

fn get_local_version(command: &str) -> Option<String> {
    for args in [["--version"], ["-V"], ["version"]] {
        let output = match run_command(command, &args) {
            Ok(output) => output,
            Err(_) => continue,
        };

        if !output.status.success() {
            continue;
        }

        let combined = format!(
            "{}\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );

        if let Some(version) = extract_version(&combined) {
            return Some(version);
        }
    }
    None
}

fn get_latest_version(npm_package: &str) -> Option<String> {
    let encoded_package = npm_package.replace('/', "%2F");
    let url = format!("https://registry.npmjs.org/{encoded_package}");

    npm_client()
        .get(url)
        .send()
        .ok()?
        .error_for_status()
        .ok()?
        .json::<NpmRegistryResponse>()
        .ok()?
        .dist_tags
        .latest
}

fn trim_detail(detail: &str) -> Option<String> {
    let compact = detail
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.is_empty())
        .take(24)
        .collect::<Vec<_>>()
        .join("\n");

    if compact.is_empty() {
        None
    } else {
        Some(compact.chars().take(1_200).collect())
    }
}

fn build_action_command(action: &str, npm_package: &str) -> Option<String> {
    let npm_action = match action {
        "install" => "install",
        "update" => "update",
        "uninstall" => "uninstall",
        _ => return None,
    };

    Some(format!("{npm_action} -g {npm_package}"))
}

fn run_npm_action(action: &str, npm_package: &str) -> Result<std::process::Output, String> {
    let npm_action = match action {
        "install" => "install",
        "update" => "update",
        "uninstall" => "uninstall",
        _ => return Err(format!("不支持的操作：{action}")),
    };

    run_command("npm", &[npm_action, "-g", npm_package])
}

fn action_failure_hint(detail: &str) -> &'static str {
    let lower_detail = detail.to_lowercase();

    if lower_detail.contains("eacces")
        || lower_detail.contains("permission denied")
        || lower_detail.contains("拒绝访问")
    {
        return "建议使用具备管理员权限的终端重新执行，或检查全局 npm 安装目录权限。";
    }

    if lower_detail.contains("timed out")
        || lower_detail.contains("econn")
        || lower_detail.contains("network")
        || lower_detail.contains("getaddrinfo")
        || lower_detail.contains("fetch")
    {
        return "请检查网络连接、代理配置与 npm registry 可达性后重试。";
    }

    if lower_detail.contains("not found")
        || lower_detail.contains("not recognized")
        || lower_detail.contains("enoent")
    {
        return "请确认 Node.js / npm 已正确安装，并且命令已加入当前 PATH。";
    }

    "请结合完整输出和日志继续排查。"
}

fn action_display_name(action: &str) -> &'static str {
    match action {
        "install" => "安装",
        "update" => "更新",
        "uninstall" => "移除",
        _ => "处理",
    }
}

fn calculate_status(local_version: &Option<String>, latest_version: &Option<String>) -> ToolStatus {
    match (local_version, latest_version) {
        (None, _) => ToolStatus::Missing,
        (Some(_), None) => ToolStatus::Unknown,
        (Some(local), Some(latest)) if local == latest => ToolStatus::Installed,
        (Some(_), Some(_)) => ToolStatus::Update,
    }
}

fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "未找到主窗口".to_string())
}

fn show_main_window(app: &AppHandle) -> Result<(), String> {
    let window = main_window(app)?;
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    Ok(())
}

fn hide_main_window_impl(app: &AppHandle) -> Result<(), String> {
    main_window(app)?
        .hide()
        .map_err(|error| format!("最小化到托盘失败: {error}"))
}

fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, TRAY_SHOW_ID, "显示主窗口", true, None::<&str>)?;
    let hide_item = MenuItem::with_id(app, TRAY_HIDE_ID, "最小化到托盘", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, TRAY_QUIT_ID, "退出 CommandDeck", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show_item, &hide_item, &separator, &quit_item])?;
    let icon = app.default_window_icon().cloned();

    TrayIconBuilder::with_id("commanddeck-tray")
        .menu(&menu)
        .tooltip("CommandDeck · AI CLI 版本管家")
        .show_menu_on_left_click(false)
        .icon(icon.expect("default window icon should exist"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_SHOW_ID => {
                let _ = show_main_window(app);
            }
            TRAY_HIDE_ID => {
                let _ = hide_main_window_impl(app);
            }
            TRAY_QUIT_ID => {
                app.state::<AppRuntimeState>()
                    .allow_exit
                    .store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => {
                let _ = show_main_window(tray.app_handle());
            }
            _ => {}
        })
        .build(app)?;

    Ok(())
}

#[tauri::command]
fn refresh_versions() -> Vec<ToolVersion> {
    TOOLS
        .iter()
        .map(|tool| {
            let local_version = get_local_version(tool.command);
            let latest_version = get_latest_version(tool.npm_package);
            let status = calculate_status(&local_version, &latest_version);

            ToolVersion {
                id: tool.id.to_string(),
                name: tool.name.to_string(),
                description: tool.description.to_string(),
                local_version,
                latest_version,
                status,
            }
        })
        .collect()
}

#[tauri::command]
fn run_tool_action(tool_id: String, action: String) -> Result<ActionResult, String> {
    let tool = find_tool(&tool_id).ok_or_else(|| format!("不支持的工具：{tool_id}"))?;
    let command_preview = build_action_command(&action, tool.npm_package)
        .ok_or_else(|| format!("不支持的操作：{action}"))?;
    let output = run_npm_action(&action, tool.npm_package)?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let detail = trim_detail(&format!("{stdout}\n{stderr}"));
    let action_text = action_display_name(&action);

    let success = output.status.success();
    let message = if success {
        format!("{} {}成功", tool.name, action_text)
    } else {
        format!("{} {}失败", tool.name, action_text)
    };
    let detail = if success {
        detail.or_else(|| Some(format!("执行命令: npm {command_preview}")))
    } else {
        let base_detail = detail.unwrap_or_else(|| format!("执行命令: npm {command_preview}"));
        Some(format!(
            "{base_detail}\n\n建议：{}",
            action_failure_hint(&base_detail)
        ))
    };

    Ok(ActionResult {
        success,
        message,
        detail,
    })
}

#[tauri::command]
fn hide_main_window(app: AppHandle) -> Result<(), String> {
    hide_main_window_impl(&app)
}

#[tauri::command]
fn set_close_to_tray_enabled(app: AppHandle, enabled: bool) {
    app.state::<AppRuntimeState>()
        .close_to_tray_enabled
        .store(enabled, Ordering::SeqCst);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppRuntimeState::default())
        .setup(|app| {
            create_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != MAIN_WINDOW_LABEL {
                return;
            }

            if let WindowEvent::CloseRequested { api, .. } = event {
                let runtime_state = window.state::<AppRuntimeState>();
                if !runtime_state.allow_exit.load(Ordering::SeqCst)
                    && runtime_state.close_to_tray_enabled.load(Ordering::SeqCst)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            refresh_versions,
            run_tool_action,
            hide_main_window,
            set_close_to_tray_enabled
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
