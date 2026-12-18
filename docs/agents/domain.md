# 领域文档（Domain Docs）

规范工程技能在探索代码库时如何消费本仓库的领域文档。

## 探索代码库前，先阅读这些文档

- 仓库根目录的 **`GLOSSARY.md`**；或者
- 如果仓库根目录存在 **`GLOSSARY-MAP.md`**：它会指向各个限界上下文各自的 `GLOSSARY.md`，阅读与当前主题相关的所有术语表。
- **`docs/adr/`**：阅读与你即将修改的区域相关的架构决策记录（ADR）。在多上下文仓库中，还需检查 `src/<context>/docs/adr/` 下的上下文级决策。

如果上述文件尚不存在，**请静默跳过并继续工作**。不要提示文件缺失，也不要建议提前创建它们。当术语或架构决策真正确定下来时，可通过 `/domain-modeling`（经由 `/grill-with-docs` 和 `/improve-codebase-architecture` 触发）按需惰性创建。

## 目录结构

单上下文仓库（本仓库采用的默认布局）：

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

多上下文仓库（根目录存在 `GLOSSARY-MAP.md` 时）：

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← 系统级架构决策
└── src/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← 上下文级架构决策
    └── billing/
        ├── GLOSSARY.md
        └── docs/adr/
```

## 遵循术语表词汇

当你的输出中涉及领域概念时（如议题标题、重构方案、问题假设、测试名称），必须使用 `GLOSSARY.md` 中定义的标准术语，不要飘移到术语表明确避免使用的同义词。

如果你需要的概念尚未出现在术语表中，这是一个重要信号：要么你正在引入项目并不使用的词汇（需重新审视），要么领域模型确实存在空白（记录下来留待 `/domain-modeling` 处理）。

## 显式标注 ADR 冲突

如果你的方案或输出与已有 ADR 相冲突，必须明确指出，而不是默默覆盖：

> _与 ADR-0007（事件溯源订单）冲突，但值得重新讨论，因为……_
