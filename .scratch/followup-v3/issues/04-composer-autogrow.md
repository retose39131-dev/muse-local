# 04: ChatComposer 输入框健壮自增高

**Type:** task
**Status:** ready-for-agent

## 内容

- `ChatComposer` textarea 保持 rows=1、min-height 34px、max-height 128px（或视口安全上限），随 value/换行/粘贴/删除/IME 组合输入/窗口与 visualViewport resize 自动调整高度；超过上限后内部滚动并保持底部 dock 正常布局（移动端底部导航不被遮挡）。
- 使用受控 value 同步测量（scrollHeight，先复位 auto 再钳制），避免布局跳动；IME 组合期间不误触发 Enter 提交，组合结束后高度正确。
- 新增 `packages/web/test/browser/` 下 @vitest/browser-playwright 测试，断言单行→多行换行增高、粘贴多行增高、删除回缩、达到上限后 clamp 且可滚动、窗口/移动端视口变化与底部 dock 可见。
- 不修改 docs/ 与 GLOSSARY.md。
