/** Concise Simplified Chinese live status phrases for Runs and Sub-agents. */
export const MODEL_STATUS_PHRASE = "正在思考…";

export function toolStatusPhrase(toolName: string): string {
  const name = toolName.trim();
  if (!name) return "正在执行工具…";
  if (name === "web_search") return "正在检索网页…";
  if (name === "web_fetch") return "正在读取网页…";
  if (name === "sandbox_run_command") return "正在运行命令…";
  if (
    name === "sandbox_read_file" ||
    name === "sandbox_list_dir" ||
    name === "sandbox_glob"
  ) {
    return "正在读取文件…";
  }
  if (
    name === "sandbox_write_file" ||
    name === "sandbox_delete_file" ||
    name === "sandbox_move_file"
  ) {
    return "正在编辑文件…";
  }
  if (name === "browser_navigate") return "正在打开网页…";
  if (name === "browser_screenshot") return "正在截取页面…";
  if (name === "browser_download") return "正在下载文件…";
  if (name === "browser_upload") return "正在上传文件…";
  if (
    name === "browser_read" ||
    name === "browser_snapshot" ||
    name === "browser_tabs"
  ) {
    return "正在读取页面…";
  }
  if (name.startsWith("browser_")) return "正在操作浏览器…";
  if (name.startsWith("gmail_")) return "正在处理邮件…";
  if (name.startsWith("calendar_")) return "正在安排日程…";
  if (name.startsWith("mcp_") || name.startsWith("mcporter_")) {
    return "正在调用连接器…";
  }
  if (name === "memory_search") return "正在检索记忆…";
  if (name === "memory_save") return "正在保存记忆…";
  if (name === "memory_forget") return "正在遗忘记忆…";
  if (name.startsWith("memory_")) return "正在处理记忆…";
  if (name === "list_system_files" || name === "read_system_file") {
    return "正在读取系统文件…";
  }
  if (name === "update_system_file") return "正在更新系统文件…";
  if (
    name === "list_threads" ||
    name === "create_side_chat" ||
    name === "post_to_thread" ||
    name === "update_thread"
  ) {
    return "正在整理对话…";
  }
  if (
    name.startsWith("routine_") ||
    name.includes("routine") ||
    name === "create_reminder" ||
    name === "reminder_create"
  ) {
    return "正在调度预定任务…";
  }
  if (name.startsWith("goal")) return "正在更新目标…";
  if (name.startsWith("feed")) return "正在整理动态…";
  if (name.startsWith("idea")) return "正在整理点子…";
  if (
    name.startsWith("artifact") ||
    name === "publish_artifact" ||
    name === "list_artifacts" ||
    name === "read_artifact" ||
    name === "delete_artifact" ||
    name === "create_space" ||
    name === "create_document"
  ) {
    return "正在整理产物…";
  }
  if (
    name === "spawn_subagent" ||
    name === "subagent_spawn" ||
    name === "subagent_list" ||
    name === "subagent_get" ||
    name === "subagent_cancel"
  ) {
    return "正在调度子智能体…";
  }
  if (name === "present_options") return "正在准备选项…";
  return "正在执行工具…";
}
