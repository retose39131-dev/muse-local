import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { zhExtra } from "./i18n-zh-extra";

export type Locale = "zh-CN" | "en";

const STORAGE_KEY = "muse.locale";
export const DEFAULT_LOCALE: Locale = "zh-CN";

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "zh-CN") return stored;
  } catch {
    // Storage can be unavailable in hardened browser contexts.
  }
  return DEFAULT_LOCALE;
}

let currentLocale: Locale = readStoredLocale();

const zhBaseTranslations: Record<string, string> = {
  // Shell / navigation / overlays
  "Muse Local": "Muse 本地",
  "Personal agent": "私人代理",
  "Main Chat": "主聊天",
  "Side Chat": "旁聊",
  "Side Chats": "旁聊",
  "New side chat": "新建旁聊",
  "No side chats yet. Start one to split a topic from Main Chat while sharing Memory.":
    "还没有旁聊。新建一个即可拆分话题，同时共享全局记忆。",
  "No Side Chats match your search.": "没有匹配搜索的旁聊。",
  "Search Side Chats…": "搜索旁聊…",
  "Search side chats": "搜索旁聊",
  "Archived": "已归档",
  "Hide": "收起",
  "Show": "展开",
  "Workspace": "工作区",
  "Workspaces": "工作区导航",
  "Collapse sidebar": "收起侧边栏",
  "Expand sidebar": "展开侧边栏",
  "Open navigation": "打开导航",
  "Close navigation": "关闭导航",
  "Close sidebar": "关闭侧边栏",
  "Side chat title": "旁聊标题",
  "Pin side chat": "置顶旁聊",
  "Unpin side chat": "取消置顶旁聊",
  "Rename side chat": "重命名旁聊",
  "Archive side chat": "归档旁聊",
  "Unarchive side chat": "取消归档旁聊",
  "Delete side chat": "删除旁聊",
  "Save side chat title": "保存旁聊标题",
  "Cancel side chat rename": "取消重命名旁聊",
  "Vault unlocked": "凭证库已解锁",
  "Sandbox online": "沙箱在线",
  "Sandbox unreachable": "沙箱不可达",
  "Sandbox not connected": "沙箱未连接",
  "Vault unlocked · AES-256-GCM": "凭证库已解锁 · AES-256-GCM",
  "Security authority": "安全权威",
  "Activity": "活动",
  "Routines": "预定任务",
  "Sentinel": "哨兵",
  "Memory": "记忆",
  "Library": "资源库",
  "Connectors": "连接器",
  "Usage": "用量",
  "Settings": "设置",
  "Scheduled tasks": "预定任务",
  "Scheduled": "预定任务",
  "Assistant": "助理",
  "Assistant profile": "助理资料",
  "Open assistant panel": "打开助理面板",
  "Close assistant panel": "关闭助理面板",
  "Edit profile": "编辑资料",
  "Save profile": "保存资料",
  "Cancel": "取消",
  "Save": "保存",
  "Saving…": "正在保存…",
  "Name": "名称",
  "Assistant name": "助理名称",
  "Avatar": "头像",
  "Upload avatar": "上传头像",
  "Upload": "上传",
  "Phoenix": "Phoenix",
  "Connected": "已连接",
  "Warming up": "正在预热",
  "Working": "正在工作",
  "warming": "正在预热",
  "connected": "已连接",
  "working": "正在工作",
  "Assistant status": "助理状态",
  "Activity and routines": "活动与预定任务",
  "Security and approvals": "安全与审批",
  "System and settings": "系统与设置",
  "Connectors and artifacts": "连接器与产物",
  "Scheduled routines": "项预定任务",
  "scheduled routines": "项预定任务",
  "View all scheduled routines": "查看所有预定任务",
  "Today": "今天",
  "Yesterday": "昨天",
  "No scheduled routines yet": "暂无预定任务",
  "No activity yet": "暂无活动记录",
  "Create a routine": "创建预定任务",
  "Pending approvals": "待审批",
  "No pending approvals": "暂无待审批事项",
  "Open Sentinel": "打开哨兵",
  "Open Settings": "打开设置",
  "Open Memory": "打开记忆",
  "Open Usage": "打开用量",
  "Open Library": "打开资源库",
  "Open Connectors": "打开连接器",
  "Open Routines": "打开预定任务",
  "Open Live Browser": "打开实时浏览器",
  "Live Browser": "实时浏览器",
  "Appearance": "外观",
  "Language": "语言",
  "Light mode": "亮色模式",
  "Dark mode": "深色模式",
  "Chinese": "简体中文",
  "English": "English",
  "Close": "关闭",
  "Task details": "任务详情",
  "Task summary": "摘要",
  "Summary": "摘要",
  "Steps": "步骤",
  "Sub-agent": "子智能体",
  "Completed": "已完成",
  "Running": "执行中",
  "Failed": "失败",
  "Cancelled": "已取消",
  "Paused": "已暂停",
  "Queued": "排队中",
  "Waiting for approval": "等待审批",
  "Owner takeover": "等待主人接管",
  "Budget exceeded": "超出预算",
  "Step output": "步骤输出",
  "Output": "输出",
  "Input": "输入",
  "Error": "错误",
  "No output for this step.": "此步骤暂无输出。",
  "No steps yet.": "暂无步骤。",
  "Token usage": "Token 用量",
  "Artifacts": "产物",
  "Takeover": "接管",
  "Hand back to Muse": "交还给 Muse",
  "Takeover active": "接管进行中",
  "View only": "仅查看",
  "Live Browser unavailable": "实时浏览器不可用",
  "Browser snapshot": "浏览器快照",
  "No active page": "当前无活动页面",
  "Open page": "打开页面",
  "Run a task to see details here.": "执行任务后可在此查看详情。",
  "Loading task details…": "正在加载任务详情…",
  "Unable to load task details": "无法加载任务详情",
  "Retry": "重试",
  "Takeover active — agent browser tools are locked.": "接管进行中 — 代理的浏览器工具已锁定。",
  "Read-only live view. Takeover to control mouse, keyboard and IME.":
    "只读实时画面。接管后可控制鼠标、键盘与中文输入法。",
  "Chinese IME / text to paste into the remote browser": "中文输入法 / 粘贴到远程浏览器的文本",
  "Paste": "粘贴",
  "Connecting to Sandbox live display…": "正在连接沙箱实时画面…",
  "Live VNC stream is not available right now.": "实时 VNC 画面暂不可用。",
  "Reconnect": "重新连接",
  "Dock browser panel": "停靠浏览器面板",
  "Expand browser panel": "展开浏览器面板",
  "Hide browser panel": "收起浏览器面板",
  "Agent browser tools are locked. Password input stays outside the model context.":
    "代理浏览器工具已锁定。密码输入不会进入模型上下文。",
  "Text to paste into the remote browser (supports IME)": "粘贴到远程浏览器的文本（支持中文输入法）",
  // App / auth
  "Connecting to Muse Local…": "正在连接 Muse 本地…",
  "Cannot reach Control Plane": "无法连接到控制面",
  "Unable to reach Muse Local Control Plane.": "无法连接到 Muse 本地控制面。",
  "Try again": "重试",
  "Muse Local · Private self-hosted agent runtime": "Muse 本地 · 私密自托管代理运行时",
  "Set up your private Muse": "设置你的私人 Muse",
  "Welcome back": "欢迎回来",
  "Create the single Owner passphrase for this self-hosted instance.":
    "为这个自托管实例创建唯一的主人通行短语。",
  "Unlock your Owner workspace to continue with Muse.": "解锁主人工作区，继续使用 Muse。",
  "Sign in with a Passkey": "使用通行密钥登录",
  "Waiting for Passkey…": "等待通行密钥…",
  "or use passphrase": "或使用通行短语",
  "Owner passphrase": "主人通行短语",
  "At least 8 characters": "至少 8 个字符",
  "Your Owner passphrase": "你的主人通行短语",
  "Confirm passphrase": "确认通行短语",
  "Repeat your passphrase": "再次输入通行短语",
  "Create Owner & Enter": "创建主人并进入",
  "Unlock Muse": "解锁 Muse",
  "Hide passphrase": "隐藏通行短语",
  "Show passphrase": "显示通行短语",
  "Single Owner access.": "仅主人可访问。",
  "Only you can unlock this instance.": "只有你能解锁此实例。",
  "Vault encrypted at rest.": "凭证库静态加密。",
  "AES-256-GCM keys never enter the Sandbox.": "AES-256-GCM 密钥绝不进入沙箱。",
  "Passkey ready.": "通行密钥已就绪。",
  "Passwordless sign-in is enabled; the passphrase still works as a fallback.":
    "已启用无密码登录；通行短语仍可作为后备方式。",
  "Local-first control.": "本地优先控制。",
  "Your memory and files stay on your own host.": "你的记忆与文件保留在自己的主机上。",
  "Passkey login needs a domain name such as localhost or an HTTPS hostname; browsers reject IP-address origins.":
    "通行密钥登录需要 localhost 等域名或 HTTPS 主机名；浏览器会拒绝 IP 地址来源。",
  "No Passkey is registered yet. Unlock with your passphrase and add one in Settings.":
    "尚未注册通行密钥。请先用通行短语解锁，再到设置中添加。",
  "Passkey prompt was cancelled or timed out. You can still use your passphrase.":
    "通行密钥提示已取消或超时，你仍可使用通行短语。",
  "Passkey login could not be completed in this browser.": "此浏览器无法完成通行密钥登录。",
  "Passphrase must be at least {min} characters.": "通行短语至少需要 {min} 个字符。",
  "Passphrases do not match.": "两次输入的通行短语不一致。",
  "Incorrect passphrase. Please try again.": "通行短语不正确，请重试。",
  "Something went wrong. Please try again.": "出现了一些问题，请重试。",
  "Passphrase must be at least 8 characters.": "通行短语至少需要 8 个字符。",
  // Chat
  "Live": "实时在线",
  "Connecting…": "正在连接…",
  "Reconnecting…": "正在重连…",
  "Message Muse": "给 Muse 发消息",
  "Message Muse… (drag files here to attach)": "消息",
  "Send a message to steer the running Run…": "输入消息以在任务运行时纠偏…",
  "Send message": "发送消息",
  "Attach files": "添加附件",
  "Uploading…": "正在上传…",
  "Remove {name}": "移除 {name}",
  "Running — new messages steer the next reasoning step":
    "正在运行 — 新消息会纠偏下一步推理",
  "Drop files to upload into the Sandbox workspace": "松开即可上传到沙箱工作区",
  "Sandboxed execution · Sentinel governed": "沙箱隔离执行 · 哨兵治理",
  "Muse is thinking…": "Muse 正在思考…",
  "Restoring your Main Chat…": "正在恢复主聊天…",
  "Restoring your Side Chat…": "正在恢复旁聊…",
  "Response interrupted": "响应已中断",
  "This is your continuous thread with Muse. Delegate research, files, browser work and follow-ups — your Memory follows you across every Thread.":
    "这是你与 Muse 的连续对话。可以委派调研、文件处理、浏览器操作与后续跟进，记忆会跟随你进入每个对话。",
  "This Side Chat keeps one topic focused while sharing your global Memory with Main Chat and every other Thread.":
    "旁聊用于聚焦单个话题，同时与主聊天及其他对话共享全局记忆。",
  "Example requests": "示例请求",
  "Plan my week": "规划我的一周",
  "Triage my inbox": "整理收件箱",
  "Build a deliverable": "生成交付物",
  "Review my calendar for next week and suggest a balanced plan.":
    "查看我下周的日历，并给出一个均衡的安排建议。",
  "Summarize the important emails from today and draft replies for approval.":
    "总结今天的重要邮件，并起草回复等待审批。",
  "Turn these notes into a clean report and publish it to the Library.":
    "把这些笔记整理成清晰报告并发布到资源库。",
  "Good morning": "早上好",
  "Good afternoon": "下午好",
  "Good evening": "晚上好",
  "Main Chat stays continuous. Configure cloud models in Settings ·": "主聊天保持连续。可在设置中配置云端模型 ·",
  "History and Run state restore after reload.": "刷新后历史与任务状态会自动恢复。",
  "Included tokens": "输入 Token",
  "Action log": "操作日志",
  "Goal progress": "目标进度",
  "Goal {percent}%": "目标 {percent}%",
  "Run {id}": "任务 {id}",
  "{count} steps": "{count} 步",
  "{count} step": "{count} 步",
  "{completed}/{total} steps · {percent}%": "{completed}/{total} 步 · {percent}%",
  "{count} tokens": "{count} Token",
  "{count} done": "{count} 完成",
  "{count} running": "{count} 运行中",
  "live": "实时",
  "Pause": "暂停",
  "Pause run": "暂停任务",
  "Cancel run": "取消任务",
  "Goal": "目标",
  "actions": "动作",
  "action": "动作",
  "Browser live": "浏览器实时",
  "Browser standby": "浏览器待机",
  "Browser": "浏览器",
  "Temporarily raise limits & continue": "临时提高限额并继续",
  "Model calls are paused at a hard budget ceiling. Raise the relevant limit temporarily to continue this Run.":
    "模型调用已在预算硬上限处暂停。临时提高相应限额即可继续本次任务。",
  "Collapse action log": "收起操作日志",
  "Expand action log": "展开操作日志",
  "Steering": "纠偏",
  "Tool call": "工具调用",
  "Reasoning": "推理",
  "In progress": "进行中",
  "Waiting approval": "等待审批",
  "Takeover paused": "等待接管",
  "Done": "完成",
  "Denied": "已拒绝",
  "completed": "已完成",
  // Approvals
  "Sentinel approval required": "需要哨兵审批",
  "Pending approval": "待审批",
  "Approved": "已批准",
  "Edited & approved": "已修改并批准",
  "Expired": "已过期",
  "Exact parameters": "精确参数",
  "Target:": "目标：",
  "Action:": "动作：",
  "Executed with Owner-modified parameters.": "已按主人修改后的参数执行。",
  "Owner feedback:": "主人反馈：",
  "Remember this rule (auto-allow matching actions later)": "记住此规则（之后自动放行同类操作）",
  "Approve": "批准",
  "Edit & approve": "修改并批准",
  "Deny": "拒绝",
  "Submit edit & approve": "提交修改并批准",
  "Submit denial": "提交拒绝",
  "Back": "返回",
  "Why are you denying this action?": "说明拒绝该操作的原因…",
  "Tell Muse why you are denying this action.": "请告诉 Muse 拒绝此操作的原因。",
  "Modified parameters must be valid JSON.": "修改后的参数必须是有效 JSON。",
  "Modified parameters must be a JSON object.": "修改后的参数必须是 JSON 对象。",
  "Edit parameters (JSON)": "编辑参数（JSON）",
  "Approve action": "批准操作",
  "Reject action": "拒绝操作",
  "Sign out": "退出登录",
  "Saved": "已保存",
  "Open in chat": "在对话中打开",
  "steps": "步",
  "sub-agents": "个子智能体",
  "This Run finished successfully.": "本次任务已成功完成。",
  "This Run is still in progress.": "本次任务仍在进行中。",
  "This step did not use the Live Browser.": "此步骤未使用实时浏览器。",
  "Avatar image must be 2 MB or smaller.": "头像图片不能超过 2 MB。",
  "View all": "查看全部",
  "Manage": "管理",
  "Google Workspace": "Google Workspace",
  "Not connected": "未连接",
  "No Artifacts yet": "暂无产物",
  "Personal context shared across Threads": "跨对话共享的个人上下文",
  "Models, Passkey, budgets and notifications": "模型、通行密钥、预算与通知",
  "Token usage and budget guardrails": "Token 用量与预算护栏",
  "View and Takeover the Sandbox browser": "查看并接管沙箱浏览器",
  "Tap to view steps and outputs": "点击查看步骤与输出",
  "Unable to read system status": "无法读取系统状态",
  "Open pending approvals in Sentinel": "在哨兵中打开待审批事项",
  "{count} pending approval": "{count} 项待审批",
  "{count} pending approvals": "{count} 项待审批",
  "{count} active Run": "{count} 个运行中任务",
  "Allow": "放行",
  "Ask": "询问",
  "Policies": "策略",
  "Passkey": "通行密钥",
  "Back to chat": "返回对话",
  // Auth screen
  "Owner": "主人",
  "Set up Muse": "设置 Muse",
  "Sign in": "登录",
  "Use a Passkey": "使用通行密钥",
  "Unlock your workspace": "解锁你的工作区",
  // Generic statuses
  "Loading…": "加载中…",
  "Refresh": "刷新",
  "Delete": "删除",
  "Edit": "编辑",
  "Create": "创建",
  "Update": "更新",
  "Add": "添加",
  "Something went wrong": "出现了一些问题",
};

export const zhTranslations: Record<string, string> = {
  ...zhBaseTranslations,
  ...zhExtra,
};

export type Vars = Record<string, string | number>;
export type Translate = (text: string, vars?: Vars) => string;

export function translateText(
  locale: Locale,
  text: string,
  vars?: Vars,
): string {
  let result = locale === "zh-CN" ? (zhTranslations[text] ?? text) : text;
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      result = result.replaceAll(`{${key}}`, String(value));
    }
  }
  return result;
}

/** Translate outside React render (helper functions, toasts). */
export function tr(text: string, vars?: Vars): string {
  return translateText(currentLocale, text, vars);
}

export function getLocale(): Locale {
  return currentLocale;
}

export function setCurrentLocale(locale: Locale): void {
  currentLocale = locale;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (text: string, vars?: Vars) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  t: (text, vars) => translateText(DEFAULT_LOCALE, text, vars),
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);

  useEffect(() => {
    setCurrentLocale(locale);
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale === "zh-CN" ? "zh-CN" : "en";
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage failures.
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setCurrentLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (text, vars) => translateText(locale, text, vars),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/** Convenience for components that only need Chinese/English switching. */
export function useT(): I18nContextValue["t"] {
  return useI18n().t;
}

export function localeCode(locale: Locale = currentLocale): string {
  return locale === "zh-CN" ? "zh-CN" : "en-US";
}

export function translateError(message: string, vars?: Vars): string {
  return translateText(currentLocale, message, vars);
}
