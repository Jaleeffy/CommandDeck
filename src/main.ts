import { invoke, isTauri } from "@tauri-apps/api/core";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import packageJson from "../package.json";
import "./styles.css";

type ThemeMode = "system" | "light" | "dark";
type ToolStatus = "installed" | "update" | "missing" | "unknown";
type ToolAction = "install" | "update" | "uninstall";
type LogLevel = "info" | "success" | "warning" | "error";
type FilterStatus = "all" | ToolStatus;
type LogFilter = "all" | LogLevel;
type SideTab = "detail" | "log" | "utility";
type AppUpdateStatus = "idle" | "checking" | "latest" | "available" | "installing" | "error" | "unsupported";
type PendingAppUpdate = NonNullable<Awaited<ReturnType<typeof check>>>;

interface ToolVersion {
  id: string;
  name: string;
  description: string;
  localVersion: string | null;
  latestVersion: string | null;
  status: ToolStatus;
}

interface ActionResult {
  success: boolean;
  message: string;
  detail?: string | null;
}

interface LogItem {
  timestamp: string;
  message: string;
  level: LogLevel;
}

interface ActionOutputState {
  title: string;
  detail: string;
  success: boolean;
}

interface ToastItem {
  id: number;
  message: string;
  level: LogLevel;
}

interface BatchProgressState {
  active: boolean;
  action: "install" | "update" | null;
  total: number;
  completed: number;
  successCount: number;
  failureCount: number;
  currentToolName: string;
}

interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
}

interface Preferences {
  themeMode: ThemeMode;
  autoRefreshEnabled: boolean;
  intervalMinutes: number;
  closeToTrayEnabled: boolean;
  compactMode: boolean;
  showInstalledTools: boolean;
}

interface PersistedActivity {
  logs: LogItem[];
  lastActionOutput: ActionOutputState | null;
}

interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  notes: string;
  errorMessage: string;
  lastCheckedAt: string;
  downloadedBytes: number;
  contentLength: number;
}

const STORAGE_KEY = "commanddeck.preferences";
const ACTIVITY_STORAGE_KEY = "commanddeck.activity";
const STORE_FILE = "commanddeck.json";
const APP_VERSION = packageJson.version;
const PROJECT_DIR = ".";
const README_PATH = "README.md";
const CHECKLIST_PATH = "docs/packaging-checklist.md";
const FAQ_PATH = "docs/faq.md";
const KNOWN_LIMITATIONS_PATH = "docs/known-limitations.md";
const TAURI_DOCS_URL = "https://v2.tauri.app/";
const UPDATE_SOURCE_LABEL = "GitHub Releases";
const MAX_LOG_COUNT = 120;
const MAX_DIAGNOSTIC_LOGS = 40;
const MAX_OUTPUT_LENGTH = 1600;

const statusPriority: Record<ToolStatus, number> = {
  update: 0,
  missing: 1,
  unknown: 2,
  installed: 3,
};

const state = {
  tools: [] as ToolVersion[],
  logs: [] as LogItem[],
  busy: false,
  themeMode: "system" as ThemeMode,
  filterStatus: "all" as FilterStatus,
  logFilter: "all" as LogFilter,
  sideTab: "detail" as SideTab,
  searchQuery: "",
  settingsOpen: false,
  aboutOpen: false,
  selectedToolId: "" as string,
  lastActionOutput: null as ActionOutputState | null,
  toasts: [] as ToastItem[],
  toastSeed: 0,
  batchProgress: {
    active: false,
    action: null,
    total: 0,
    completed: 0,
    successCount: 0,
    failureCount: 0,
    currentToolName: "",
  } as BatchProgressState,
  confirm: {
    open: false,
    title: "",
    message: "",
  } as ConfirmState,
  autoRefreshEnabled: false,
  intervalMinutes: 30,
  closeToTrayEnabled: true,
  compactMode: true,
  showInstalledTools: true,
  installedGroupCollapsed: true,
  appUpdate: {
    status: "idle",
    currentVersion: APP_VERSION,
    latestVersion: null,
    notes: "",
    errorMessage: "",
    lastCheckedAt: "",
    downloadedBytes: 0,
    contentLength: 0,
  } as AppUpdateState,
  autoRefreshTimer: 0 as number | undefined,
  mediaQuery: window.matchMedia("(prefers-color-scheme: dark)"),
  storageBackend: "localStorage",
};

let confirmResolver: ((value: boolean) => void) | null = null;
let pendingAppUpdate: PendingAppUpdate | null = null;
let pluginStore:
  | {
      get<T>(key: string): Promise<T | null | undefined>;
      set(key: string, value: unknown): Promise<void>;
    }
  | null = null;

const elements = {
  openSettingsBtn: document.querySelector<HTMLButtonElement>("#open-settings-btn"),
  minimizeToTrayBtn: document.querySelector<HTMLButtonElement>("#minimize-to-tray-btn"),
  refreshBtn: document.querySelector<HTMLButtonElement>("#refresh-btn"),
  upgradeAllBtn: document.querySelector<HTMLButtonElement>("#upgrade-all-btn"),
  installAllBtn: document.querySelector<HTMLButtonElement>("#install-all-btn"),
  compactModeBtn: document.querySelector<HTMLButtonElement>("#compact-mode-btn"),
  showInstalledToolsBtn: document.querySelector<HTMLButtonElement>("#show-installed-tools-btn"),
  searchInput: document.querySelector<HTMLInputElement>("#search-input"),
  heroThemeText: document.querySelector<HTMLElement>("#hero-theme-text"),
  heroAutoText: document.querySelector<HTMLElement>("#hero-auto-text"),
  heroIntervalText: document.querySelector<HTMLElement>("#hero-interval-text"),
  settingsThemeMode: document.querySelector<HTMLSelectElement>("#settings-theme-mode"),
  settingsAutoRefreshToggle: document.querySelector<HTMLInputElement>("#settings-auto-refresh-toggle"),
  settingsIntervalMinutes: document.querySelector<HTMLSelectElement>("#settings-interval-minutes"),
  settingsCloseToTrayToggle: document.querySelector<HTMLInputElement>("#settings-close-to-tray-toggle"),
  settingsCompactModeToggle: document.querySelector<HTMLInputElement>("#settings-compact-mode-toggle"),
  settingsShowInstalledToolsToggle: document.querySelector<HTMLInputElement>("#settings-show-installed-tools-toggle"),
  settingsThemeText: document.querySelector<HTMLElement>("#settings-theme-text"),
  settingsAutoText: document.querySelector<HTMLElement>("#settings-auto-text"),
  settingsIntervalText: document.querySelector<HTMLElement>("#settings-interval-text"),
  settingsCloseToTrayText: document.querySelector<HTMLElement>("#settings-close-to-tray-text"),
  settingsCompactModeText: document.querySelector<HTMLElement>("#settings-compact-mode-text"),
  settingsShowInstalledToolsText: document.querySelector<HTMLElement>("#settings-show-installed-tools-text"),
  storageBackendText: document.querySelector<HTMLElement>("#storage-backend-text"),
  openAboutBtn: document.querySelector<HTMLButtonElement>("#open-about-btn"),
  appVersionText: document.querySelector<HTMLElement>("#app-version-text"),
  aboutVersionText: document.querySelector<HTMLElement>("#about-version-text"),
  summaryText: document.querySelector<HTMLElement>("#summary-text"),
  lastCheckedText: document.querySelector<HTMLElement>("#last-checked-text"),
  visibleCountText: document.querySelector<HTMLElement>("#visible-count-text"),
  footerStats: document.querySelector<HTMLElement>("#footer-stats"),
  countInstalled: document.querySelector<HTMLElement>("#count-installed"),
  countUpdatable: document.querySelector<HTMLElement>("#count-updatable"),
  countMissing: document.querySelector<HTMLElement>("#count-missing"),
  priorityList: document.querySelector<HTMLElement>("#priority-list"),
  batchProgressPill: document.querySelector<HTMLElement>("#batch-progress-pill"),
  batchProgressBody: document.querySelector<HTMLElement>("#batch-progress-body"),
  sideTabBar: document.querySelector<HTMLElement>("#side-tab-bar"),
  filterBar: document.querySelector<HTMLElement>("#filter-bar"),
  toolList: document.querySelector<HTMLElement>("#tool-list"),
  detailStatusPill: document.querySelector<HTMLElement>("#detail-status-pill"),
  detailPanel: document.querySelector<HTMLElement>("#detail-panel"),
  detailPanelBody: document.querySelector<HTMLElement>("#detail-panel-body"),
  themeModeText: document.querySelector<HTMLElement>("#theme-mode-text"),
  logPanel: document.querySelector<HTMLElement>("#log-panel"),
  logList: document.querySelector<HTMLElement>("#log-list"),
  logFilterBar: document.querySelector<HTMLElement>("#log-filter-bar"),
  clearLogBtn: document.querySelector<HTMLButtonElement>("#clear-log-btn"),
  commandGrid: document.querySelector<HTMLElement>("#command-grid"),
  exportDiagnosticsBtn: document.querySelector<HTMLButtonElement>("#export-diagnostics-btn"),
  copyDiagnosticsBtn: document.querySelector<HTMLButtonElement>("#copy-diagnostics-btn"),
  checkUpdateBtn: document.querySelector<HTMLButtonElement>("#check-update-btn"),
  installUpdateBtn: document.querySelector<HTMLButtonElement>("#install-update-btn"),
  appUpdateStatusTag: document.querySelector<HTMLElement>("#app-update-status-tag"),
  appUpdateSummaryText: document.querySelector<HTMLElement>("#app-update-summary-text"),
  appUpdateMetaText: document.querySelector<HTMLElement>("#app-update-meta-text"),
  appUpdateNotes: document.querySelector<HTMLElement>("#app-update-notes"),
  toastContainer: document.querySelector<HTMLElement>("#toast-container"),
  confirmModal: document.querySelector<HTMLElement>("#confirm-modal"),
  confirmMessage: document.querySelector<HTMLElement>("#confirm-message"),
  confirmCancelBtn: document.querySelector<HTMLButtonElement>("#confirm-cancel-btn"),
  confirmOkBtn: document.querySelector<HTMLButtonElement>("#confirm-ok-btn"),
  settingsDrawer: document.querySelector<HTMLElement>("#settings-drawer"),
  closeSettingsBtn: document.querySelector<HTMLButtonElement>("#close-settings-btn"),
  aboutModal: document.querySelector<HTMLElement>("#about-modal"),
  utilityPanel: document.querySelector<HTMLElement>("#utility-panel"),
  aboutStorageText: document.querySelector<HTMLElement>("#about-storage-text"),
  closeAboutBtn: document.querySelector<HTMLButtonElement>("#close-about-btn"),
};

function ensureElements() {
  const values = Object.values(elements);
  if (values.some((value) => !value)) {
    throw new Error("界面初始化失败，缺少必要的 DOM 节点。");
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncateText(value: string, maxLength: number) {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

function normalizeMultilineText(value: string, maxLength = MAX_OUTPUT_LENGTH) {
  const normalized = value
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();

  return truncateText(normalized, maxLength);
}

function summarizeTextForLog(value: string, maxLength = 140) {
  return truncateText(
    value
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? value.trim(),
    maxLength,
  );
}

function redactSensitiveText(value: string) {
  return value
    .replace(/[A-Za-z]:\\[^\s|]+/g, "[PATH]")
    .replace(/\/(?:Users|home|var|tmp)\/[^\s|]+/g, "[PATH]");
}

function renderStateCard(title: string, detail: string, tone: "neutral" | "warning" | "error" = "neutral") {
  return `
    <div class="state-card state-${tone}">
      <strong>${escapeHtml(title)}</strong>
      <p>${escapeHtml(detail)}</p>
    </div>
  `;
}

function nowTime() {
  return new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

function statusLabel(status: ToolStatus) {
  switch (status) {
    case "installed":
      return "已安装";
    case "update":
      return "待更新";
    case "missing":
      return "未安装";
    default:
      return "未知";
  }
}

function actionLabel(action: ToolAction) {
  switch (action) {
    case "install":
      return "安装";
    case "update":
      return "更新";
    case "uninstall":
      return "移除";
  }
}

function actionLabelByStatus(status: ToolStatus) {
  switch (status) {
    case "update":
      return "立即更新";
    case "missing":
      return "立即安装";
    case "unknown":
      return "重新检测";
    case "installed":
      return "查看状态";
  }
}

function buildActionToastMessage(subject: string, actionText: string, success: boolean) {
  return `${subject}${actionText}${success ? "成功" : "失败"}`;
}

function buildSingleActionConfirm(action: ToolAction, toolName: string) {
  const actionText = actionLabel(action);

  if (action === "uninstall") {
    return {
      title: `${actionText}确认`,
      message: `确定要移除 ${toolName} 吗？\n该操作会执行全局 npm 卸载，请确认当前终端具备对应权限。`,
    };
  }

  return {
    title: `${actionText}确认`,
    message: `确定要${actionText} ${toolName} 吗？\n执行期间会暂时锁定批量操作与检测按钮。`,
  };
}

function buildBatchActionConfirm(action: Extract<ToolAction, "install" | "update">, toolNames: string[]) {
  const actionText = actionLabel(action);
  return {
    title: `批量${actionText}确认`,
    message: `确定要批量${actionText}以下工具吗？\n${toolNames.join("、")}`,
  };
}

function buildActionHint(detail: string) {
  const lowerDetail = detail.toLowerCase();

  if (
    lowerDetail.includes("eacces") ||
    lowerDetail.includes("permission denied") ||
    lowerDetail.includes("拒绝访问") ||
    lowerDetail.includes("administrator")
  ) {
    return "建议以管理员权限重新运行应用或终端后重试。";
  }

  if (
    lowerDetail.includes("timed out") ||
    lowerDetail.includes("econn") ||
    lowerDetail.includes("network") ||
    lowerDetail.includes("fetch") ||
    lowerDetail.includes("getaddrinfo") ||
    lowerDetail.includes("socket")
  ) {
    return "请检查网络连接、代理设置与 npm registry 可达性后重试。";
  }

  if (lowerDetail.includes("not found") || lowerDetail.includes("not recognized") || lowerDetail.includes("enoent")) {
    return "请确认 Node.js / npm 已正确安装，并且相关命令在当前 PATH 中可用。";
  }

  return "请查看最近输出与活动日志，确认失败命令和返回信息后再重试。";
}

function formatActionOutput(detail: string, success = false) {
  const normalized = normalizeMultilineText(detail);
  if (success) {
    return normalized;
  }

  if (normalized.includes("建议：")) {
    return normalized;
  }

  const hint = buildActionHint(normalized);
  return `${normalized}\n\n建议：${hint}`;
}

function formatRefreshError(error: unknown) {
  const detail = normalizeMultilineText(String(error));
  const hint = buildActionHint(detail);
  return `版本检测失败：${summarizeTextForLog(detail)}\n建议：${hint}`;
}

function themeModeLabel(mode: ThemeMode) {
  switch (mode) {
    case "light":
      return "浅色";
    case "dark":
      return "深色";
    default:
      return "跟随系统";
  }
}

async function initializePersistence() {
  try {
    const { Store } = await import("@tauri-apps/plugin-store");
    pluginStore = await Store.load(STORE_FILE, { autoSave: 100, defaults: {} });
    state.storageBackend = "Tauri Store";
  } catch {
    pluginStore = null;
    state.storageBackend = "localStorage";
  }
}

async function readStoredValue<T>(key: string): Promise<T | null> {
  try {
    if (pluginStore) {
      return (await pluginStore.get<T>(key)) ?? null;
    }

    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: unknown) {
  void (async () => {
    try {
      if (pluginStore) {
        await pluginStore.set(key, value);
        return;
      }

      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 忽略持久化失败，避免影响主流程
    }
  })();
}

async function loadPreferences(): Promise<Preferences> {
  try {
    const parsed = await readStoredValue<Partial<Preferences>>(STORAGE_KEY);
    if (!parsed) {
      return {
        themeMode: "system",
        autoRefreshEnabled: false,
        intervalMinutes: 30,
        closeToTrayEnabled: true,
        compactMode: true,
        showInstalledTools: true,
      };
    }
    return {
      themeMode:
        parsed.themeMode === "light" || parsed.themeMode === "dark" || parsed.themeMode === "system"
          ? parsed.themeMode
          : "system",
      autoRefreshEnabled: Boolean(parsed.autoRefreshEnabled),
      intervalMinutes: [5, 10, 15, 30, 60].includes(Number(parsed.intervalMinutes))
        ? Number(parsed.intervalMinutes)
        : 30,
      closeToTrayEnabled: parsed.closeToTrayEnabled !== false,
      compactMode: parsed.compactMode !== false,
      showInstalledTools: parsed.showInstalledTools !== false,
    };
  } catch {
    return {
      themeMode: "system",
      autoRefreshEnabled: false,
      intervalMinutes: 30,
      closeToTrayEnabled: true,
      compactMode: true,
      showInstalledTools: true,
    };
  }
}

function savePreferences() {
  const payload: Preferences = {
    themeMode: state.themeMode,
    autoRefreshEnabled: state.autoRefreshEnabled,
    intervalMinutes: state.intervalMinutes,
    closeToTrayEnabled: state.closeToTrayEnabled,
    compactMode: state.compactMode,
    showInstalledTools: state.showInstalledTools,
  };
  writeStoredValue(STORAGE_KEY, payload);
}

async function loadActivityState(): Promise<PersistedActivity> {
  try {
    const parsed = await readStoredValue<Partial<PersistedActivity>>(ACTIVITY_STORAGE_KEY);
    if (!parsed) {
      return {
        logs: [],
        lastActionOutput: null,
      };
    }
    const logs = Array.isArray(parsed.logs)
      ? parsed.logs
          .filter(
            (item): item is LogItem =>
              typeof item?.timestamp === "string" &&
              typeof item?.message === "string" &&
              (item?.level === "info" ||
                item?.level === "success" ||
                item?.level === "warning" ||
                item?.level === "error"),
          )
          .slice(0, MAX_LOG_COUNT)
      : [];

    const lastActionOutput =
      parsed.lastActionOutput &&
      typeof parsed.lastActionOutput.title === "string" &&
      typeof parsed.lastActionOutput.detail === "string" &&
      typeof parsed.lastActionOutput.success === "boolean"
        ? parsed.lastActionOutput
        : null;

    return {
      logs,
      lastActionOutput,
    };
  } catch {
    return {
      logs: [],
      lastActionOutput: null,
    };
  }
}

function saveActivityState() {
  const payload: PersistedActivity = {
    logs: state.logs,
    lastActionOutput: state.lastActionOutput,
  };
  writeStoredValue(ACTIVITY_STORAGE_KEY, payload);
}

function syncPreferenceControls() {
  if (elements.settingsThemeMode) {
    elements.settingsThemeMode.value = state.themeMode;
  }
  if (elements.settingsAutoRefreshToggle) {
    elements.settingsAutoRefreshToggle.checked = state.autoRefreshEnabled;
  }
  if (elements.settingsIntervalMinutes) {
    elements.settingsIntervalMinutes.value = String(state.intervalMinutes);
  }
  if (elements.settingsCloseToTrayToggle) {
    elements.settingsCloseToTrayToggle.checked = state.closeToTrayEnabled;
  }
  if (elements.settingsCompactModeToggle) {
    elements.settingsCompactModeToggle.checked = state.compactMode;
  }
  if (elements.settingsShowInstalledToolsToggle) {
    elements.settingsShowInstalledToolsToggle.checked = state.showInstalledTools;
  }
}

function renderPreferenceSummary() {
  const themeText = themeModeLabel(state.themeMode);
  const autoText = state.autoRefreshEnabled ? "开启" : "关闭";
  const intervalText = `${state.intervalMinutes} 分钟`;
  const closeToTrayText = state.closeToTrayEnabled ? "关闭时最小化到托盘" : "关闭时直接退出";
  const compactModeText = state.compactMode ? "超紧凑列表" : "标准卡片";
  const showInstalledToolsText = state.showInstalledTools ? "显示全部工具" : "仅显示待处理项";

  if (elements.themeModeText) {
    elements.themeModeText.textContent = themeText;
  }
  if (elements.heroThemeText) {
    elements.heroThemeText.textContent = themeText;
  }
  if (elements.heroAutoText) {
    elements.heroAutoText.textContent = autoText;
  }
  if (elements.heroIntervalText) {
    elements.heroIntervalText.textContent = intervalText;
  }
  if (elements.settingsThemeText) {
    elements.settingsThemeText.textContent = themeText;
  }
  if (elements.settingsAutoText) {
    elements.settingsAutoText.textContent = autoText;
  }
  if (elements.settingsIntervalText) {
    elements.settingsIntervalText.textContent = intervalText;
  }
  if (elements.settingsCloseToTrayText) {
    elements.settingsCloseToTrayText.textContent = closeToTrayText;
  }
  if (elements.settingsCompactModeText) {
    elements.settingsCompactModeText.textContent = compactModeText;
  }
  if (elements.settingsShowInstalledToolsText) {
    elements.settingsShowInstalledToolsText.textContent = showInstalledToolsText;
  }
  if (elements.storageBackendText) {
    elements.storageBackendText.textContent = `${state.storageBackend} · v${APP_VERSION}`;
  }
  if (elements.aboutStorageText) {
    elements.aboutStorageText.textContent = `${state.storageBackend} · v${APP_VERSION}`;
  }
  if (elements.appVersionText) {
    elements.appVersionText.textContent = `v${APP_VERSION}`;
  }
  if (elements.aboutVersionText) {
    elements.aboutVersionText.textContent = `v${APP_VERSION}`;
  }
  if (elements.compactModeBtn) {
    elements.compactModeBtn.textContent = state.compactMode ? "标准" : "紧凑";
    elements.compactModeBtn.classList.toggle("is-active", state.compactMode);
  }
  if (elements.showInstalledToolsBtn) {
    elements.showInstalledToolsBtn.textContent = state.showInstalledTools ? "待处理" : "全部";
    elements.showInstalledToolsBtn.classList.toggle("is-active", !state.showInstalledTools);
  }
}

function renderSettingsDrawer() {
  if (!elements.settingsDrawer) {
    return;
  }

  elements.settingsDrawer.classList.toggle("is-hidden", !state.settingsOpen);
  elements.settingsDrawer.setAttribute("aria-hidden", String(!state.settingsOpen));
}

function openSettingsDrawer() {
  state.settingsOpen = true;
  renderSettingsDrawer();
}

function closeSettingsDrawer() {
  state.settingsOpen = false;
  renderSettingsDrawer();
}

function renderAboutModal() {
  if (!elements.aboutModal) {
    return;
  }

  elements.aboutModal.classList.toggle("is-hidden", !state.aboutOpen);
  elements.aboutModal.setAttribute("aria-hidden", String(!state.aboutOpen));
}

function openAboutModal() {
  state.aboutOpen = true;
  renderAboutModal();
}

function closeAboutModal() {
  state.aboutOpen = false;
  renderAboutModal();
}

function changeThemeMode(mode: ThemeMode) {
  state.themeMode = mode;
  applyTheme();
  syncPreferenceControls();
  renderPreferenceSummary();
  savePreferences();
}

function changeAutoRefreshEnabled(enabled: boolean) {
  state.autoRefreshEnabled = enabled;
  appendLog(
    state.autoRefreshEnabled ? `自动检测已开启（每 ${state.intervalMinutes} 分钟）` : "自动检测已关闭",
    state.autoRefreshEnabled ? "success" : "info",
  );
  syncPreferenceControls();
  renderPreferenceSummary();
  savePreferences();
  scheduleAutoRefresh();
}

function changeIntervalMinutes(interval: number) {
  state.intervalMinutes = interval;
  appendLog(`自动检测间隔已调整为 ${state.intervalMinutes} 分钟`, "info");
  syncPreferenceControls();
  renderPreferenceSummary();
  savePreferences();
  scheduleAutoRefresh();
}

async function syncCloseToTrayPreference() {
  await invoke("set_close_to_tray_enabled", {
    enabled: state.closeToTrayEnabled,
  });
}

function changeCloseToTrayEnabled(enabled: boolean) {
  state.closeToTrayEnabled = enabled;
  syncPreferenceControls();
  renderPreferenceSummary();
  savePreferences();

  void syncCloseToTrayPreference()
    .then(() => {
      appendLog(
        state.closeToTrayEnabled ? "已开启关闭后最小化到托盘" : "已关闭托盘接管，关闭窗口将直接退出应用",
        "info",
      );
    })
    .catch((error) => {
      appendLog(`同步托盘偏好失败：${summarizeTextForLog(String(error))}`, "error");
      pushToast("同步托盘设置失败", "error");
    });
}

function changeCompactMode(enabled: boolean) {
  state.compactMode = enabled;
  syncPreferenceControls();
  renderPreferenceSummary();
  savePreferences();
  renderToolList();
  appendLog(state.compactMode ? "已切换到超紧凑列表模式" : "已切换到标准卡片模式", "info");
}

function changeShowInstalledTools(enabled: boolean) {
  state.showInstalledTools = enabled;
  syncPreferenceControls();
  renderPreferenceSummary();
  savePreferences();
  rerenderWorkspace();
  appendLog(state.showInstalledTools ? "已切换为显示全部工具" : "已切换为仅显示待处理项", "info");
}

function findTool(toolId: string) {
  return state.tools.find((item) => item.id === toolId) ?? null;
}

function getRecommendedAction(tool: ToolVersion): ToolAction | null {
  switch (tool.status) {
    case "missing":
      return "install";
    case "update":
      return "update";
    case "installed":
    case "unknown":
      return null;
  }
}

function appendLog(message: string, level: LogLevel = "info") {
  state.logs.unshift({ timestamp: nowTime(), message, level });
  state.logs = state.logs.slice(0, MAX_LOG_COUNT);
  saveActivityState();
  renderLogs();
}

function pushToast(message: string, level: LogLevel = "info") {
  if (!elements.toastContainer) {
    return;
  }

  const id = ++state.toastSeed;
  state.toasts.unshift({ id, message, level });
  state.toasts = state.toasts.slice(0, 4);
  renderToasts();

  window.setTimeout(() => {
    state.toasts = state.toasts.filter((item) => item.id !== id);
    renderToasts();
  }, 2600);
}

function renderLogs() {
  if (!elements.logList) {
    return;
  }

  const visibleLogs = state.logs.filter((item) => state.logFilter === "all" || item.level === state.logFilter);

  elements.logList.innerHTML = visibleLogs.length
    ? visibleLogs
        .map(
          (log) => `
            <div class="log-entry log-${log.level}">
              <span class="log-time">${escapeHtml(log.timestamp)}</span>
              <span>${escapeHtml(log.message)}</span>
            </div>
          `,
        )
        .join("")
    : renderStateCard("暂无日志", "当前筛选无日志。");
}

function renderSideTabs() {
  elements.sideTabBar?.querySelectorAll<HTMLButtonElement>("[data-side-tab]").forEach((button) => {
    const isActive = button.dataset.sideTab === state.sideTab;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-selected", String(isActive));
  });

  const panels = [
    { tab: "detail", element: elements.detailPanel },
    { tab: "log", element: elements.logPanel },
    { tab: "utility", element: elements.utilityPanel },
  ] as const;

  for (const panel of panels) {
    panel.element?.classList.toggle("is-hidden", panel.tab !== state.sideTab);
  }
}

function renderLogFilters() {
  elements.logFilterBar?.querySelectorAll<HTMLButtonElement>("[data-log-filter]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.logFilter === state.logFilter);
  });
}

function isTauriRuntime() {
  return isTauri();
}

function formatByteSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** unitIndex;
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

async function disposePendingAppUpdate() {
  if (!pendingAppUpdate) {
    return;
  }

  try {
    await pendingAppUpdate.close();
  } catch {
    // ??????????????
  } finally {
    pendingAppUpdate = null;
  }
}

function renderAppUpdateSection() {
  if (
    !elements.appUpdateStatusTag ||
    !elements.appUpdateSummaryText ||
    !elements.appUpdateMetaText ||
    !elements.appUpdateNotes ||
    !elements.checkUpdateBtn ||
    !elements.installUpdateBtn
  ) {
    return;
  }

  const runtimeSupported = isTauriRuntime();
  const displayStatus = runtimeSupported ? state.appUpdate.status : "unsupported";
  const latestVersion = state.appUpdate.latestVersion ? `v${state.appUpdate.latestVersion}` : "—";
  const currentVersion = `v${state.appUpdate.currentVersion}`;

  let statusLabel = "未检查";
  let statusClassName = "is-muted";
  let summaryText = `当前版本 ${currentVersion} · 可手动检查更新。`;
  let metaText = `更新源：${UPDATE_SOURCE_LABEL} · 当前版本 ${currentVersion}`;
  let notesHtml = "<p>发布说明将在这里显示。</p>";

  switch (displayStatus) {
    case "checking":
      statusLabel = "检查中";
      statusClassName = "is-accent";
      summaryText = "正在检查 GitHub Releases 中的最新版本…";
      break;
    case "latest":
      statusLabel = "已最新";
      statusClassName = "is-success";
      summaryText = `当前版本 ${currentVersion} 已是最新版本。`;
      metaText = `更新源：${UPDATE_SOURCE_LABEL} · 最新版本 ${latestVersion}`;
      break;
    case "available":
      statusLabel = "可更新";
      statusClassName = "is-accent";
      summaryText = `发现新版本 ${latestVersion}，可下载并安装。`;
      metaText = `更新源：${UPDATE_SOURCE_LABEL} · 当前 ${currentVersion} → 最新 ${latestVersion}`;
      break;
    case "installing":
      statusLabel = "安装中";
      statusClassName = "is-accent";
      summaryText = `正在下载并安装 ${latestVersion}…`;
      metaText = `更新源：${UPDATE_SOURCE_LABEL} · 已下载 ${formatByteSize(state.appUpdate.downloadedBytes)} / ${formatByteSize(state.appUpdate.contentLength)}`;
      break;
    case "error":
      statusLabel = "异常";
      statusClassName = "is-error";
      summaryText = "更新检查失败，请检查网络与 Releases 配置后重试。";
      metaText = `更新源：${UPDATE_SOURCE_LABEL} · ${state.appUpdate.errorMessage || "未返回更多错误信息"}`;
      break;
    case "unsupported":
      statusLabel = "仅桌面版";
      statusClassName = "is-warning";
      summaryText = "浏览器预览不支持应用更新，请在桌面应用中使用。";
      metaText = `更新源：${UPDATE_SOURCE_LABEL} · 当前版本 ${currentVersion}`;
      break;
    default:
      break;
  }

  if (state.appUpdate.lastCheckedAt) {
    metaText = `${metaText} · 上次检查 ${state.appUpdate.lastCheckedAt}`;
  }

  if (displayStatus === "available" || displayStatus === "installing") {
    const notes = state.appUpdate.notes.trim();
    notesHtml = notes
      ? notes
          .split("\n")
          .map((line) => `<p>${escapeHtml(line)}</p>`)
          .join("")
      : "<p>该版本未提供发布说明。</p>";
  } else if (displayStatus === "error" && state.appUpdate.errorMessage) {
    notesHtml = `<p>${escapeHtml(state.appUpdate.errorMessage)}</p>`;
  }

  elements.appUpdateStatusTag.className = `detail-output-tag ${statusClassName}`;
  elements.appUpdateStatusTag.textContent = statusLabel;
  elements.appUpdateSummaryText.textContent = summaryText;
  elements.appUpdateMetaText.textContent = metaText;
  elements.appUpdateNotes.innerHTML = notesHtml;

  elements.checkUpdateBtn.textContent = displayStatus === "checking" ? "检查中…" : "检查更新";
  elements.installUpdateBtn.textContent = displayStatus === "installing" ? "安装中…" : "下载并安装";
}

async function checkForAppUpdate(manual = true) {
  if (!isTauriRuntime()) {
    state.appUpdate.status = "unsupported";
    renderAppUpdateSection();
    syncControlsState();
    if (manual) {
      pushToast("浏览器预览不支持应用更新", "warning");
    }
    return;
  }

  state.appUpdate.status = "checking";
  state.appUpdate.errorMessage = "";
  state.appUpdate.downloadedBytes = 0;
  state.appUpdate.contentLength = 0;
  renderAppUpdateSection();
  syncControlsState();

  try {
    const update = await check();
    state.appUpdate.lastCheckedAt = new Date().toLocaleString("zh-CN", { hour12: false });

    if (!update) {
      await disposePendingAppUpdate();
      state.appUpdate.status = "latest";
      state.appUpdate.latestVersion = state.appUpdate.currentVersion;
      state.appUpdate.notes = "";
      appendLog("应用更新检查完成：当前已是最新版本", "info");
      if (manual) {
        pushToast("当前已是最新版本", "success");
      }
      return;
    }

    await disposePendingAppUpdate();
    pendingAppUpdate = update;
    state.appUpdate.status = "available";
    state.appUpdate.latestVersion = update.version;
    state.appUpdate.notes = normalizeMultilineText(update.body ?? "", 4_000);
    appendLog(`发现应用新版本：v${update.version}`, "success");
    if (manual) {
      pushToast(`发现新版本 v${update.version}`, "success");
    }
  } catch (error) {
    await disposePendingAppUpdate();
    state.appUpdate.status = "error";
    state.appUpdate.errorMessage = summarizeTextForLog(String(error), 240);
    appendLog(`应用更新检查失败：${state.appUpdate.errorMessage}`, "error");
    if (manual) {
      pushToast("应用更新检查失败", "error");
    }
  } finally {
    renderAppUpdateSection();
    syncControlsState();
  }
}

async function installAppUpdate() {
  if (!isTauriRuntime()) {
    state.appUpdate.status = "unsupported";
    renderAppUpdateSection();
    syncControlsState();
    pushToast("请在桌面应用中安装更新", "warning");
    return;
  }

  if (!pendingAppUpdate) {
    pushToast("当前没有可安装的更新", "info");
    return;
  }

  state.appUpdate.status = "installing";
  state.appUpdate.errorMessage = "";
  state.appUpdate.downloadedBytes = 0;
  state.appUpdate.contentLength = 0;
  renderAppUpdateSection();
  syncControlsState();

  try {
    const targetVersion = pendingAppUpdate.version;
    await pendingAppUpdate.downloadAndInstall((event) => {
      switch (event.event) {
        case "Started":
          state.appUpdate.contentLength = event.data.contentLength ?? 0;
          state.appUpdate.downloadedBytes = 0;
          break;
        case "Progress":
          state.appUpdate.downloadedBytes += event.data.chunkLength;
          break;
        case "Finished":
          if (state.appUpdate.contentLength > 0) {
            state.appUpdate.downloadedBytes = state.appUpdate.contentLength;
          }
          break;
      }

      renderAppUpdateSection();
    });

    appendLog(`应用更新已安装：v${targetVersion}，应用即将重启`, "success");
    pushToast("更新已安装，应用即将重启", "success");
    await disposePendingAppUpdate();
    await relaunch();
  } catch (error) {
    state.appUpdate.status = "error";
    state.appUpdate.errorMessage = summarizeTextForLog(String(error), 240);
    appendLog(`安装应用更新失败：${state.appUpdate.errorMessage}`, "error");
    pushToast("安装应用更新失败", "error");
  } finally {
    renderAppUpdateSection();
    syncControlsState();
  }
}

async function copyText(text: string, successMessage: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      pushToast(successMessage, "success");
      return;
    }

    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    document.execCommand("copy");
    document.body.removeChild(textArea);
    pushToast(successMessage, "success");
  } catch {
    pushToast("复制失败，请稍后重试", "error");
  }
}

async function handleOpenTarget(target: string) {
  try {
    switch (target) {
      case "project":
        await openPath(PROJECT_DIR);
        pushToast("打开项目目录成功", "success");
        return;
      case "readme":
        await openPath(README_PATH);
        pushToast("打开 README 成功", "success");
        return;
      case "checklist":
        await openPath(CHECKLIST_PATH);
        pushToast("打开发布清单成功", "success");
        return;
      case "faq":
        await openPath(FAQ_PATH);
        pushToast("打开 FAQ 成功", "success");
        return;
      case "limitations":
        await openPath(KNOWN_LIMITATIONS_PATH);
        pushToast("打开已知限制成功", "success");
        return;
      case "tauri-docs":
        await openUrl(TAURI_DOCS_URL);
        pushToast("打开 Tauri 文档成功", "success");
        return;
      default:
        pushToast("未识别的打开目标", "warning");
    }
  } catch {
    pushToast("打开失败，请确认当前环境支持该操作", "error");
  }
}

async function minimizeToTray() {
  try {
    await invoke("hide_main_window");
    appendLog("主窗口已最小化到托盘，可通过托盘图标恢复", "info");
    pushToast("已最小化到托盘", "success");
  } catch (error) {
    appendLog(`最小化到托盘失败：${summarizeTextForLog(String(error))}`, "error");
    pushToast("最小化到托盘失败", "error");
  }
}

function buildDiagnosticsReport() {
  const installed = state.tools.filter((tool) => tool.localVersion).length;
  const updatable = state.tools.filter((tool) => tool.status === "update").length;
  const missing = state.tools.filter((tool) => tool.status === "missing").length;

  const header = [
    "CommandDeck Diagnostics Report",
    `生成时间: ${new Date().toLocaleString("zh-CN", { hour12: false })}`,
    `应用版本: ${APP_VERSION}`,
    `持久化后端: ${state.storageBackend}`,
    `主题模式: ${themeModeLabel(state.themeMode)}`,
    `自动检测: ${state.autoRefreshEnabled ? "开启" : "关闭"}`,
    `检测间隔: ${state.intervalMinutes} 分钟`,
    `已安装: ${installed}`,
    `待更新: ${updatable}`,
    `未安装: ${missing}`,
  ];

  const lastOutput = state.lastActionOutput
    ? [
        "",
        "[最近输出]",
        `标题: ${state.lastActionOutput.title}`,
        `成功: ${state.lastActionOutput.success ? "是" : "否"}`,
        redactSensitiveText(normalizeMultilineText(state.lastActionOutput.detail)),
      ]
    : ["", "[最近输出]", "暂无"];

  const toolSection = [
    "",
    "[工具状态]",
    ...getSortedTools().map(
      (tool) =>
        `${tool.name} | 状态=${statusLabel(tool.status)} | 本地=${tool.localVersion ?? "—"} | 最新=${tool.latestVersion ?? "—"}`,
    ),
  ];

  const logSection = [
    "",
    "[最近日志]",
    ...(state.logs.length
      ? state.logs
          .slice(0, MAX_DIAGNOSTIC_LOGS)
          .map((item) => `${item.timestamp} [${item.level.toUpperCase()}] ${redactSensitiveText(item.message)}`)
      : ["暂无日志"]),
  ];

  return [...header, ...lastOutput, ...toolSection, ...logSection].join("\n");
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function renderToasts() {
  if (!elements.toastContainer) {
    return;
  }

  elements.toastContainer.innerHTML = state.toasts
    .map(
      (toast) => `
        <div class="toast toast-${toast.level}">
          <span class="toast-dot"></span>
          <span>${escapeHtml(toast.message)}</span>
        </div>
      `,
    )
    .join("");
}

function renderConfirmModal() {
  if (!elements.confirmModal || !elements.confirmMessage) {
    return;
  }

  elements.confirmModal.classList.toggle("is-hidden", !state.confirm.open);
  elements.confirmModal.setAttribute("aria-hidden", String(!state.confirm.open));
  elements.confirmMessage.textContent = state.confirm.message;
}

function openConfirm(title: string, message: string) {
  state.confirm = {
    open: true,
    title,
    message,
  };

  const titleNode = document.querySelector<HTMLElement>("#confirm-title");
  if (titleNode) {
    titleNode.textContent = title;
  }

  renderConfirmModal();

  return new Promise<boolean>((resolve) => {
    confirmResolver = resolve;
  });
}

function closeConfirm(result: boolean) {
  state.confirm.open = false;
  renderConfirmModal();
  if (confirmResolver) {
    confirmResolver(result);
    confirmResolver = null;
  }
}

function getSortedTools() {
  return [...state.tools].sort((left, right) => {
    const statusDiff = statusPriority[left.status] - statusPriority[right.status];
    if (statusDiff !== 0) {
      return statusDiff;
    }
    return left.name.localeCompare(right.name, "zh-CN");
  });
}

function matchesToolFilters(tool: ToolVersion, respectInstalledVisibility = true) {
  const query = state.searchQuery.trim().toLowerCase();
  const matchStatus = state.filterStatus === "all" || tool.status === state.filterStatus;
  const matchInstalledVisibility = !respectInstalledVisibility || state.showInstalledTools || tool.status !== "installed";
  const searchTarget = `${tool.name} ${tool.description}`.toLowerCase();
  const matchSearch = !query || searchTarget.includes(query);
  return matchStatus && matchInstalledVisibility && matchSearch;
}

function getVisibleTools() {
  return getSortedTools().filter((tool) => matchesToolFilters(tool));
}

function priorityHint(tool: ToolVersion) {
  switch (tool.status) {
    case "update":
      return `本地 ${tool.localVersion ?? "—"} → 最新 ${tool.latestVersion ?? "—"}`;
    case "missing":
      return "当前未检测到本地安装，可直接补齐。";
    case "unknown":
      return `本地 ${tool.localVersion ?? "—"} · 建议重新检测最新版本。`;
    case "installed":
      return "当前状态稳定。";
  }
}

function renderVersionSummary(tool: ToolVersion) {
  return `
    <div class="tool-version-row">
      <span class="tool-version-inline">
        <em>本地</em>
        <strong>${escapeHtml(tool.localVersion ?? "—")}</strong>
      </span>
      <span class="tool-version-separator">→</span>
      <span class="tool-version-inline">
        <em>最新</em>
        <strong>${escapeHtml(tool.latestVersion ?? "—")}</strong>
      </span>
    </div>
  `;
}

function renderPriorityList() {
  if (!elements.priorityList) {
    return;
  }

  const priorityItems = getSortedTools().filter((tool) => tool.status !== "installed").slice(0, 3);

  if (!priorityItems.length) {
    elements.priorityList.innerHTML = renderStateCard("暂无优先项", "当前状态稳定。");
    return;
  }

  elements.priorityList.innerHTML = priorityItems
    .map(
      (tool) => `
        <button class="priority-item priority-item-compact" type="button" data-priority-id="${escapeHtml(tool.id)}">
          <div class="priority-main">
            <div class="priority-title-row">
              <strong>${escapeHtml(tool.name)}</strong>
              <span class="status-pill status-${tool.status}">${statusLabel(tool.status)}</span>
            </div>
            <p>${escapeHtml(priorityHint(tool))}</p>
          </div>
          <div class="priority-meta priority-meta-inline">
            <span class="priority-action">${actionLabelByStatus(tool.status)}</span>
          </div>
        </button>
      `,
    )
    .join("");
}

function renderDetailPanel() {
  if (!elements.detailPanelBody || !elements.detailStatusPill) {
    return;
  }

  const tool = findTool(state.selectedToolId);
  if (!tool) {
    elements.detailStatusPill.textContent = "未选择";
    elements.detailStatusPill.className = "summary-tag summary-muted";
    elements.detailPanelBody.innerHTML = renderStateCard("未选择工具", "从左侧选择工具查看详情。");
    return;
  }

  const recommendedAction = getRecommendedAction(tool);
  const output = state.lastActionOutput;
  const isOutputForCurrentTool = output && output.title.includes(tool.name);
  const detailDescription =
    tool.status === "unknown"
      ? "本地已检测到 CLI，但 npm 最新版本暂未成功获取。通常与网络、registry 可达性或临时请求失败有关。"
      : tool.status === "missing"
        ? "当前工具尚未安装，可直接执行安装。安装完成后会自动重新检测版本状态。"
        : "版本状态由本地 CLI 输出与 npm registry 最新版本共同计算。";

  elements.detailStatusPill.textContent = statusLabel(tool.status);
  elements.detailStatusPill.className = `status-pill status-${tool.status}`;
  elements.detailPanelBody.innerHTML = `
    <div class="detail-hero">
      <div>
        <h4>${escapeHtml(tool.name)}</h4>
        <p>${escapeHtml(tool.description)}</p>
      </div>
      <div class="detail-actions">
        ${
          recommendedAction
            ? `<button class="btn btn-primary btn-small" type="button" data-detail-action="${recommendedAction}" data-tool-id="${escapeHtml(tool.id)}" ${state.busy ? "disabled" : ""}>${actionLabel(recommendedAction)}</button>`
            : ""
        }
        <button class="btn btn-secondary btn-small" type="button" data-detail-action="refresh" data-tool-id="${escapeHtml(tool.id)}" ${state.busy ? "disabled" : ""}>重新检测</button>
        ${
          tool.status !== "missing"
            ? `<button class="btn btn-ghost btn-small" type="button" data-detail-action="uninstall" data-tool-id="${escapeHtml(tool.id)}" ${state.busy ? "disabled" : ""}>移除</button>`
            : ""
        }
      </div>
    </div>

    <div class="detail-grid">
      <div class="detail-stat">
        <span>状态</span>
        <strong>${statusLabel(tool.status)}</strong>
      </div>
      <div class="detail-stat">
        <span>本地版本</span>
        <strong>${escapeHtml(tool.localVersion ?? "—")}</strong>
      </div>
      <div class="detail-stat">
        <span>最新版本</span>
        <strong>${escapeHtml(tool.latestVersion ?? "—")}</strong>
      </div>
      <div class="detail-stat">
        <span>建议动作</span>
        <strong>${recommendedAction ? actionLabel(recommendedAction) : "观察 / 移除"}</strong>
      </div>
    </div>

    <div class="detail-section">
      <span class="detail-section-title">说明</span>
      <p class="detail-text">${escapeHtml(detailDescription)}</p>
    </div>

    <div class="detail-section">
      <div class="detail-output-head">
        <span class="detail-section-title">最近输出</span>
        <div class="detail-output-actions">
          <span class="detail-output-tag ${isOutputForCurrentTool && output?.success ? "is-success" : "is-muted"}">${isOutputForCurrentTool && output ? escapeHtml(output.title) : "暂无输出"}</span>
          <button class="btn btn-secondary btn-small" type="button" data-copy-output="true" ${isOutputForCurrentTool && output ? "" : "disabled"}>复制输出</button>
        </div>
      </div>
      <pre class="detail-output">${isOutputForCurrentTool && output ? escapeHtml(output.detail) : "执行安装、更新或移除后，最近输出会显示在这里，并附带建议性的排障提示。"}</pre>
    </div>
  `;
}

function renderBatchProgress() {
  if (!elements.batchProgressBody || !elements.batchProgressPill) {
    return;
  }

  const progress = state.batchProgress;
  if (!progress.total) {
    elements.batchProgressPill.textContent = "空闲中";
    elements.batchProgressPill.className = "summary-tag summary-muted";
    elements.batchProgressBody.innerHTML = `
      <div class="batch-strip-empty">
        <span>当前无批量任务。</span>
      </div>
    `;
    return;
  }

  const percent = Math.min(100, Math.round((progress.completed / progress.total) * 100));
  const title = progress.action ? `批量${actionLabel(progress.action)}` : "批量任务";
  elements.batchProgressPill.textContent = progress.active ? `${title}中` : `${title}完成`;
  elements.batchProgressPill.className = `summary-tag ${progress.active ? "" : "summary-muted"}`.trim();
  elements.batchProgressBody.innerHTML = `
    <div class="batch-strip-card">
      <div class="batch-strip-head">
        <strong>${title}</strong>
        <span>${progress.completed} / ${progress.total}</span>
      </div>
      <div class="progress-bar progress-bar-compact">
        <span class="progress-bar-fill" style="width: ${percent}%"></span>
      </div>
      <div class="batch-strip-stats">
        <span>成功 ${progress.successCount}</span>
        <span>失败 ${progress.failureCount}</span>
        <span>${progress.active ? `当前 ${escapeHtml(progress.currentToolName || "准备中")}` : "已结束"}</span>
      </div>
    </div>
  `;
}

function renderActions(tool: ToolVersion) {
  if (tool.status === "missing") {
    return `
      <button class="btn btn-primary btn-small" data-tool-id="${escapeHtml(tool.id)}" data-action="install" ${state.busy ? "disabled" : ""}>
        安装
      </button>
    `;
  }

  const updateButton =
    tool.status === "update"
      ? `
        <button class="btn btn-success btn-small" data-tool-id="${escapeHtml(tool.id)}" data-action="update" ${state.busy ? "disabled" : ""}>
          更新
        </button>
      `
      : "";

  return `
    ${updateButton}
    <button class="btn btn-ghost btn-small" data-tool-id="${escapeHtml(tool.id)}" data-action="uninstall" ${state.busy ? "disabled" : ""}>
      移除
    </button>
  `;
}

function isInstalledGroupCollapsed(tools: ToolVersion[]) {
  if (!state.installedGroupCollapsed || state.filterStatus === "installed") {
    return false;
  }

  return !tools.some((tool) => tool.id === state.selectedToolId);
}

function renderToolList() {
  if (!elements.toolList) {
    return;
  }

  elements.toolList.classList.toggle("tool-list-compact", state.compactMode);

  const visibleTools = getVisibleTools();

  if (!visibleTools.length) {
    const hasSearchOrFilterMatches = getSortedTools().some((tool) => matchesToolFilters(tool, false));
    const emptyDetail =
      !state.showInstalledTools && hasSearchOrFilterMatches
        ? "已隐藏已装项，可切到“全部”。"
        : "调整搜索或筛选后重试。";
    elements.toolList.innerHTML = renderStateCard("没有匹配项", emptyDetail);
    return;
  }

  const grouped = [
    { status: "update", title: "待更新", description: "建议优先升级。" },
    { status: "missing", title: "未安装", description: "按需补齐。" },
    { status: "unknown", title: "状态未知", description: "建议重新检测。" },
    { status: "installed", title: "已安装", description: "当前状态稳定。" },
  ] as const;

  elements.toolList.innerHTML = grouped
    .map(({ status, title, description }) => {
      const tools = visibleTools.filter((tool) => tool.status === status);
      if (!tools.length) {
        return "";
      }

      const collapsible = status === "installed";
      const collapsed = collapsible ? isInstalledGroupCollapsed(tools) : false;
      const actionMarkup = collapsible
        ? `
            <button
              class="group-toggle-btn"
              type="button"
              data-group-toggle="${status}"
              aria-expanded="${String(!collapsed)}"
            >
              ${collapsed ? "展开" : "收起"}
            </button>
          `
        : "";

      return `
        <section class="tool-group ${collapsed ? "is-collapsed" : ""}">
          <div class="tool-group-head">
            <div>
              <h4>${title}</h4>
              <p>${description}</p>
            </div>
            <div class="tool-group-actions">
              <span class="summary-tag">${tools.length} 项</span>
              ${actionMarkup}
            </div>
          </div>
          <div class="tool-group-grid" ${collapsed ? "hidden" : ""}>
            ${tools
              .map(
                (tool) => `
                  <article class="tool-card status-outline-${tool.status} ${state.selectedToolId === tool.id ? "is-selected" : ""}" data-tool-card-id="${escapeHtml(tool.id)}" tabindex="0" aria-selected="${state.selectedToolId === tool.id}">
                    <div class="tool-card-head">
                      <div>
                        <h4>${escapeHtml(tool.name)}</h4>
                        <p class="${state.compactMode ? "tool-desc-compact" : ""}">${escapeHtml(tool.description)}</p>
                      </div>
                      <span class="status-pill status-${tool.status}">${statusLabel(tool.status)}</span>
                    </div>

                    ${renderVersionSummary(tool)}

                    <div class="tool-card-foot">
                      <div class="tool-actions">${renderActions(tool)}</div>
                    </div>
                  </article>
                `,
              )
              .join("")}
          </div>
        </section>
      `;
    })
    .join("");
}

function scrollSelectedToolCardIntoView() {
  const selectedCard = elements.toolList?.querySelector<HTMLElement>("[data-tool-card-id].is-selected");
  selectedCard?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function focusDetailPanel() {
  state.sideTab = "detail";
  renderSideTabs();
  elements.detailPanel?.focus({ preventScroll: true });
  elements.detailPanel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderFilterBar() {
  elements.filterBar?.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.filter === state.filterStatus);
  });
}

function renderSummary() {
  const installed = state.tools.filter((tool) => tool.localVersion).length;
  const updatable = state.tools.filter((tool) => tool.status === "update").length;
  const missing = state.tools.filter((tool) => tool.status === "missing").length;
  const visibleCount = getVisibleTools().length;

  elements.countInstalled && (elements.countInstalled.textContent = String(installed));
  elements.countUpdatable && (elements.countUpdatable.textContent = String(updatable));
  elements.countMissing && (elements.countMissing.textContent = String(missing));

  if (elements.summaryText) {
    elements.summaryText.textContent = `${state.tools.length} 个工具 · ${updatable} 个待更新 · ${missing} 个未安装`;
  }

  if (elements.footerStats) {
    elements.footerStats.textContent = `${installed} 个已安装 · ${updatable} 个可更新`;
  }

  if (elements.visibleCountText) {
    elements.visibleCountText.textContent = `当前显示 ${visibleCount} 项 · ${state.showInstalledTools ? "全部模式" : "待处理模式"}`;
  }
  renderPreferenceSummary();
}

function syncControlsState() {
  const hasUpdatable = state.tools.some((tool) => tool.status === "update");
  const hasMissing = state.tools.some((tool) => tool.status === "missing");

  elements.refreshBtn && (elements.refreshBtn.disabled = state.busy);
  elements.upgradeAllBtn && (elements.upgradeAllBtn.disabled = state.busy || !hasUpdatable);
  elements.installAllBtn && (elements.installAllBtn.disabled = state.busy || !hasMissing);
  elements.compactModeBtn && (elements.compactModeBtn.disabled = state.busy);
  elements.showInstalledToolsBtn && (elements.showInstalledToolsBtn.disabled = state.busy);
  elements.settingsIntervalMinutes && (elements.settingsIntervalMinutes.disabled = state.busy);
  elements.settingsCloseToTrayToggle && (elements.settingsCloseToTrayToggle.disabled = state.busy);
  elements.settingsCompactModeToggle && (elements.settingsCompactModeToggle.disabled = state.busy);
  elements.settingsShowInstalledToolsToggle && (elements.settingsShowInstalledToolsToggle.disabled = state.busy);
  elements.settingsAutoRefreshToggle && (elements.settingsAutoRefreshToggle.disabled = state.busy);
  elements.searchInput && (elements.searchInput.disabled = state.busy);
  elements.settingsThemeMode && (elements.settingsThemeMode.disabled = state.busy);
  elements.openSettingsBtn && (elements.openSettingsBtn.disabled = state.busy);
  elements.openAboutBtn && (elements.openAboutBtn.disabled = state.busy);
  elements.clearLogBtn && (elements.clearLogBtn.disabled = state.busy);
  elements.exportDiagnosticsBtn && (elements.exportDiagnosticsBtn.disabled = state.busy);
  elements.copyDiagnosticsBtn && (elements.copyDiagnosticsBtn.disabled = state.busy);
  elements.checkUpdateBtn &&
    (elements.checkUpdateBtn.disabled =
      state.busy || state.appUpdate.status === "checking" || state.appUpdate.status === "installing");
  elements.installUpdateBtn &&
    (elements.installUpdateBtn.disabled =
      state.busy ||
      !isTauriRuntime() ||
      !pendingAppUpdate ||
      state.appUpdate.status === "checking" ||
      state.appUpdate.status === "installing");
  elements.confirmCancelBtn && (elements.confirmCancelBtn.disabled = state.busy);
  elements.confirmOkBtn && (elements.confirmOkBtn.disabled = state.busy);
}

function setBusy(value: boolean) {
  state.busy = value;
  document.body.dataset.busy = String(value);
  syncControlsState();
  renderToolList();
  renderDetailPanel();
}

function applyTheme() {
  const resolvedTheme =
    state.themeMode === "system"
      ? state.mediaQuery.matches
        ? "dark"
        : "light"
      : state.themeMode;

  document.documentElement.dataset.theme = resolvedTheme;
  renderPreferenceSummary();
}

function scheduleAutoRefresh() {
  if (state.autoRefreshTimer) {
    window.clearTimeout(state.autoRefreshTimer);
  }

  if (!state.autoRefreshEnabled) {
    return;
  }

  state.autoRefreshTimer = window.setTimeout(async () => {
    appendLog(`自动检测触发（每 ${state.intervalMinutes} 分钟）`, "info");
    await refreshVersions();
    scheduleAutoRefresh();
  }, state.intervalMinutes * 60_000);
}

function rerenderWorkspace() {
  renderFilterBar();
  renderLogFilters();
  renderSideTabs();
  renderSummary();
  renderAppUpdateSection();
  renderPriorityList();
  renderBatchProgress();
  renderToolList();
  renderDetailPanel();
}

async function refreshVersions() {
  setBusy(true);
  appendLog("开始检测版本...", "info");

  try {
    const tools = await invoke<ToolVersion[]>("refresh_versions");
    state.tools = tools;
    if (!findTool(state.selectedToolId) && tools.length > 0) {
      state.selectedToolId = getSortedTools()[0]?.id ?? "";
    }
    rerenderWorkspace();

    if (elements.lastCheckedText) {
      elements.lastCheckedText.textContent = nowTime();
    }

    appendLog("版本检测完成", "success");
  } catch (error) {
    const message = formatRefreshError(error);
    appendLog(message, "error");
    pushToast("版本检测失败", "error");
  } finally {
    setBusy(false);
    scheduleAutoRefresh();
  }
}

async function runAction(toolId: string, action: ToolAction, refreshAfter = true, emitToast = true) {
  const tool = state.tools.find((item) => item.id === toolId);
  if (!tool) {
    appendLog(`未找到工具：${toolId}`, "error");
    return null;
  }

  const prefix = `${actionLabel(action)} ${tool.name}`;
  state.selectedToolId = tool.id;
  appendLog(`${prefix}...`, action === "uninstall" ? "warning" : "info");
  renderToolList();
  renderDetailPanel();

  try {
    const result = await invoke<ActionResult>("run_tool_action", { toolId, action });
    const detail = formatActionOutput(result.detail ?? result.message, result.success);
    state.lastActionOutput = {
      title: `${tool.name} · ${actionLabel(action)}`,
      detail,
      success: result.success,
    };
    saveActivityState();
    appendLog(result.message, result.success ? "success" : "error");
    if (emitToast) {
      pushToast(buildActionToastMessage(tool.name, actionLabel(action), result.success), result.success ? "success" : "error");
    }

    if (result.detail) {
      appendLog(summarizeTextForLog(detail), result.success ? "info" : "warning");
    }

    if (refreshAfter) {
      await refreshVersions();
    }
    return result;
  } catch (error) {
    const detail = formatActionOutput(String(error));
    state.lastActionOutput = {
      title: `${tool.name} · ${actionLabel(action)}`,
      detail,
      success: false,
    };
    saveActivityState();
    appendLog(`${prefix}失败：${summarizeTextForLog(detail)}`, "error");
    if (emitToast) {
      pushToast(buildActionToastMessage(tool.name, actionLabel(action), false), "error");
    }
    return null;
  } finally {
    renderDetailPanel();
  }
}

async function runBatchAction(action: Extract<ToolAction, "install" | "update">) {
  const candidates = getSortedTools().filter((tool) =>
    action === "install" ? tool.status === "missing" : tool.status === "update",
  );

  if (!candidates.length) {
    appendLog(action === "install" ? "没有待安装工具" : "没有待更新工具", "info");
    return;
  }

  const confirmInfo = buildBatchActionConfirm(action, candidates.map((tool) => tool.name));
  const confirmed = await openConfirm(confirmInfo.title, confirmInfo.message);
  if (!confirmed) {
    pushToast(`批量${actionLabel(action)}已取消`, "info");
    return;
  }

  setBusy(true);
  state.batchProgress = {
    active: true,
    action,
    total: candidates.length,
    completed: 0,
    successCount: 0,
    failureCount: 0,
    currentToolName: "",
  };
  renderBatchProgress();
  appendLog(`批量${actionLabel(action)}开始，共 ${candidates.length} 个工具`, "info");
  pushToast(`批量${actionLabel(action)}已开始，共 ${candidates.length} 个工具`, "info");

  try {
    for (const tool of candidates) {
      state.batchProgress.currentToolName = tool.name;
      renderBatchProgress();
      const result = await runAction(tool.id, action, false, false);
      state.batchProgress.completed += 1;
      if (result?.success) {
        state.batchProgress.successCount += 1;
      } else {
        state.batchProgress.failureCount += 1;
      }
      renderBatchProgress();
    }
  } finally {
    state.batchProgress.active = false;
    setBusy(false);
    await refreshVersions();
    pushToast(
      `批量${actionLabel(action)}完成：成功 ${state.batchProgress.successCount}，失败 ${state.batchProgress.failureCount}`,
      state.batchProgress.failureCount > 0 ? "warning" : "success",
    );
  }
}

function focusTool(toolId: string) {
  const tool = state.tools.find((item) => item.id === toolId);
  if (!tool) {
    return;
  }

  state.selectedToolId = tool.id;
  state.sideTab = "detail";
  state.searchQuery = tool.name;
  if (elements.searchInput) {
    elements.searchInput.value = tool.name;
  }
  state.filterStatus = tool.status === "installed" ? "all" : tool.status;
  rerenderWorkspace();
  scrollSelectedToolCardIntoView();
  focusDetailPanel();
}

function bindEvents() {
  elements.refreshBtn?.addEventListener("click", () => {
    void refreshVersions();
  });

  elements.upgradeAllBtn?.addEventListener("click", () => {
    void runBatchAction("update");
  });

  elements.installAllBtn?.addEventListener("click", () => {
    void runBatchAction("install");
  });

  elements.openSettingsBtn?.addEventListener("click", () => {
    openSettingsDrawer();
  });

  elements.openAboutBtn?.addEventListener("click", () => {
    openAboutModal();
  });

  elements.minimizeToTrayBtn?.addEventListener("click", () => {
    void minimizeToTray();
  });

  elements.closeSettingsBtn?.addEventListener("click", () => {
    closeSettingsDrawer();
  });

  elements.settingsDrawer?.addEventListener("click", (event) => {
    if (event.target === elements.settingsDrawer) {
      closeSettingsDrawer();
    }
  });

  elements.closeAboutBtn?.addEventListener("click", () => {
    closeAboutModal();
  });

  elements.aboutModal?.addEventListener("click", (event) => {
    if (event.target === elements.aboutModal) {
      closeAboutModal();
    }
  });

  elements.settingsThemeMode?.addEventListener("change", (event) => {
    changeThemeMode((event.currentTarget as HTMLSelectElement).value as ThemeMode);
  });

  elements.searchInput?.addEventListener("input", (event) => {
    state.searchQuery = (event.currentTarget as HTMLInputElement).value;
    rerenderWorkspace();
  });

  elements.settingsAutoRefreshToggle?.addEventListener("change", (event) => {
    changeAutoRefreshEnabled((event.currentTarget as HTMLInputElement).checked);
  });

  elements.settingsIntervalMinutes?.addEventListener("change", (event) => {
    changeIntervalMinutes(Number((event.currentTarget as HTMLSelectElement).value));
  });

  elements.settingsCloseToTrayToggle?.addEventListener("change", (event) => {
    changeCloseToTrayEnabled((event.currentTarget as HTMLInputElement).checked);
  });

  elements.settingsCompactModeToggle?.addEventListener("change", (event) => {
    changeCompactMode((event.currentTarget as HTMLInputElement).checked);
  });

  elements.settingsShowInstalledToolsToggle?.addEventListener("change", (event) => {
    changeShowInstalledTools((event.currentTarget as HTMLInputElement).checked);
  });

  elements.compactModeBtn?.addEventListener("click", () => {
    changeCompactMode(!state.compactMode);
  });

  elements.showInstalledToolsBtn?.addEventListener("click", () => {
    changeShowInstalledTools(!state.showInstalledTools);
  });

  elements.filterBar?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("button[data-filter]");
    if (!button?.dataset.filter) {
      return;
    }

    state.filterStatus = button.dataset.filter as FilterStatus;
    rerenderWorkspace();
  });

  elements.toolList?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const toggleButton = target.closest<HTMLButtonElement>("button[data-group-toggle]");
    if (toggleButton?.dataset.groupToggle === "installed") {
      state.installedGroupCollapsed = !state.installedGroupCollapsed;
      renderToolList();
      return;
    }
  });

  elements.sideTabBar?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("button[data-side-tab]");
    if (!button?.dataset.sideTab) {
      return;
    }

    state.sideTab = button.dataset.sideTab as SideTab;
    renderSideTabs();
  });

  elements.priorityList?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("button[data-priority-id]");
    if (!button?.dataset.priorityId) {
      return;
    }
    focusTool(button.dataset.priorityId);
  });

  elements.detailPanelBody?.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    const copyButton = target.closest<HTMLButtonElement>("button[data-copy-output]");
    if (copyButton) {
      if (state.lastActionOutput) {
        await copyText(state.lastActionOutput.detail, "复制最近输出成功");
      }
      return;
    }

    const button = target.closest<HTMLButtonElement>("button[data-detail-action][data-tool-id]");
    if (!button) {
      return;
    }

    const toolId = button.dataset.toolId;
    const detailAction = button.dataset.detailAction;
    if (!toolId || !detailAction) {
      return;
    }

    if (detailAction === "refresh") {
      void refreshVersions();
      pushToast("重新检测已触发", "info");
      return;
    }

    if (detailAction === "uninstall") {
      const tool = findTool(toolId);
      const confirmInfo = buildSingleActionConfirm("uninstall", tool?.name ?? toolId);
      const confirmed = await openConfirm(confirmInfo.title, confirmInfo.message);
      if (!confirmed) {
        pushToast("移除操作已取消", "info");
        return;
      }
    }

    void runAction(toolId, detailAction as ToolAction);
  });

  elements.toolList?.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    const card = target.closest<HTMLElement>("[data-tool-card-id]");
    if (card?.dataset.toolCardId) {
      state.selectedToolId = card.dataset.toolCardId;
      const selectedTool = findTool(state.selectedToolId);
      if (selectedTool?.status === "installed") {
        state.installedGroupCollapsed = false;
      }
      renderToolList();
      renderDetailPanel();
      scrollSelectedToolCardIntoView();
      focusDetailPanel();
    }

    const button = target.closest<HTMLButtonElement>("button[data-tool-id][data-action]");
    if (!button) {
      return;
    }

    const toolId = button.dataset.toolId;
    const action = button.dataset.action as ToolAction;
    if (!toolId || !action) {
      return;
    }

    if (action === "uninstall") {
      const tool = state.tools.find((item) => item.id === toolId);
      const confirmInfo = buildSingleActionConfirm("uninstall", tool?.name ?? toolId);
      const confirmed = await openConfirm(confirmInfo.title, confirmInfo.message);
      if (!confirmed) {
        pushToast("移除操作已取消", "info");
        return;
      }
    }

    void runAction(toolId, action);
  });

  elements.toolList?.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement;
    const card = target.closest<HTMLElement>("[data-tool-card-id]");
    if (!card?.dataset.toolCardId) {
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      state.selectedToolId = card.dataset.toolCardId;
      renderToolList();
      renderDetailPanel();
      scrollSelectedToolCardIntoView();
      focusDetailPanel();
    }
  });

  elements.confirmCancelBtn?.addEventListener("click", () => {
    closeConfirm(false);
  });

  elements.confirmOkBtn?.addEventListener("click", () => {
    closeConfirm(true);
  });

  elements.confirmModal?.addEventListener("click", (event) => {
    if (event.target === elements.confirmModal) {
      closeConfirm(false);
    }
  });

  elements.logFilterBar?.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("button[data-log-filter]");
    if (!button?.dataset.logFilter) {
      return;
    }

    state.logFilter = button.dataset.logFilter as LogFilter;
    renderLogFilters();
    renderLogs();
  });

  elements.clearLogBtn?.addEventListener("click", async () => {
    if (!state.logs.length) {
      pushToast("当前没有可清空的日志", "info");
      return;
    }

    const confirmed = await openConfirm("清空日志", "确定要清空当前所有日志记录吗？");
    if (!confirmed) {
      pushToast("清空日志已取消", "info");
      return;
    }

    state.logs = [];
    saveActivityState();
    renderLogs();
    pushToast("清空日志成功", "success");
  });

  elements.commandGrid?.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("[data-copy-command]");
    if (!button?.dataset.copyCommand) {
      return;
    }

    await copyText(button.dataset.copyCommand, "复制命令成功");
  });

  elements.exportDiagnosticsBtn?.addEventListener("click", () => {
    const report = buildDiagnosticsReport();
    const timestamp = new Date().toISOString().replace(/:/g, "-");
    downloadTextFile(`commanddeck-diagnostics-${timestamp}.txt`, report);
    pushToast("导出诊断报告成功", "success");
  });

  elements.copyDiagnosticsBtn?.addEventListener("click", async () => {
    await copyText(buildDiagnosticsReport(), "复制诊断摘要成功");
  });

  elements.checkUpdateBtn?.addEventListener("click", () => {
    void checkForAppUpdate(true);
  });

  elements.installUpdateBtn?.addEventListener("click", () => {
    void installAppUpdate();
  });

  document.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("[data-open-target]");
    if (!button?.dataset.openTarget) {
      return;
    }

    await handleOpenTarget(button.dataset.openTarget);
  });

  state.mediaQuery.addEventListener("change", () => {
    if (state.themeMode === "system") {
      applyTheme();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }

    if (state.confirm.open) {
      closeConfirm(false);
      return;
    }

    if (state.aboutOpen) {
      closeAboutModal();
      return;
    }

    if (state.settingsOpen) {
      closeSettingsDrawer();
    }
  });
}

window.addEventListener("DOMContentLoaded", async () => {
  ensureElements();
  await initializePersistence();
  const preferences = await loadPreferences();
  const activity = await loadActivityState();
  state.themeMode = preferences.themeMode;
  state.autoRefreshEnabled = preferences.autoRefreshEnabled;
  state.intervalMinutes = preferences.intervalMinutes;
  state.closeToTrayEnabled = preferences.closeToTrayEnabled;
  state.compactMode = preferences.compactMode;
  state.showInstalledTools = preferences.showInstalledTools;
  state.logs = activity.logs;
  state.lastActionOutput = activity.lastActionOutput;
  state.settingsOpen = false;
  syncPreferenceControls();
  bindEvents();
  applyTheme();
  renderLogs();
  renderToasts();
  renderConfirmModal();
  renderSettingsDrawer();
  renderAboutModal();
  renderPreferenceSummary();
  renderLogFilters();
  try {
    await syncCloseToTrayPreference();
  } catch {
    appendLog("初始化托盘偏好同步失败，将继续使用后端默认行为", "warning");
  }
  state.selectedToolId = "";
  state.aboutOpen = false;
  rerenderWorkspace();
  syncControlsState();
  scheduleAutoRefresh();
  void refreshVersions();
});




