# Issue Tracker：本地 Markdown

本仓库的议题（issues）与规格说明（specs）均以 Markdown 文件形式存放在 `.scratch/` 目录下。

## 约定

- 每个功能对应一个目录：`.scratch/<feature-slug>/`
- 规格说明文件路径：`.scratch/<feature-slug>/spec.md`
- 实现任务按单个 Ticket 拆分为独立文件，存放于 `.scratch/<feature-slug>/issues/<NN>-<slug>.md`，编号从 `01` 开始，禁止将所有 Ticket 合并到同一个文件中
- 分诊状态（Triage state）通过每个议题文件顶部的 `Status:` 行记录（具体标签字符串见 `triage-labels.md`）
- 评论与讨论记录追加到文件末尾的 `## Comments` 标题下

## 当技能要求“发布到 issue tracker”时

在 `.scratch/<feature-slug>/` 目录下创建新文件（如目录不存在则自动创建）。

## 当技能要求“获取相关 ticket”时

读取对应路径的文件。通常由用户直接传入文件路径或议题编号。

## Wayfinding 操作规范

供 `/wayfinder` 使用。一个 **map** 文件对应若干个独立的子 **child** Ticket 文件。

- **Map**：`.scratch/<effort>/map.md`（包含 Notes / Decisions so far / Fog 正文）。
- **子 Ticket（Child ticket）**：`.scratch/<effort>/issues/NN-<slug>.md`，编号从 `01` 开始，正文写明待解决的问题。顶部通过 `Type:` 行记录类型（`research` / `prototype` / `grilling` / `task`），通过 `Status:` 行记录状态（`claimed` / `resolved`）。
- **阻塞关系（Blocking）**：顶部通过 `Blocked by: NN, NN` 行声明依赖。当列出的所有前置文件均为 `resolved` 时，该 Ticket 解除阻塞。
- **前沿任务（Frontier）**：扫描 `.scratch/<effort>/issues/` 中处于打开、未阻塞且未被认领的文件；按编号最小者优先。
- **认领（Claim）**：开始任何工作前，先设置 `Status: claimed` 并保存。
- **解决（Resolve）**：在 `## Answer` 标题下追加结论，将状态设为 `Status: resolved`，然后在 `map.md` 的 `## Decisions so far` 标题下补充上下文指针（摘要 + 链接）。
