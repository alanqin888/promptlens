# PromptLens

从 AI 视频制作帖子中，一键提炼可复用的提示词、工具与 workflow，存成卡片库。

Kiroween 投稿项目。详见 [docs/video-prompt-extractor-spec.md](docs/video-prompt-extractor-spec.md)。

## 用法

1. 直接用浏览器打开 `index.html`（无需构建、无后端）。
2. 粘贴一篇帖子文本，点「提炼」，得到一张卡：提示词原文 / 工具清单 / workflow 步骤 / 适用场景 / 来源。
3. 没有显式提示词的帖子，会从工具 + workflow + 场景反推一段可复用的提示词模板，并标注「反推」。
4. 结果可改，确认后保存进卡片库；卡片库支持搜索、按工具筛选、一键复制提示词。
5. 导出：单张卡复制为 Markdown，全部卡片导出 JSON；设置里可填自己的 OpenAI 兼容 API Key 走 LLM 提炼（不填也全功能可用，数据只存本机 localStorage）。

## 开发

本项目用 [Kiro](https://kiro.dev) 复核与重构。Kiro 的 spec 见 `.kiro/specs/`。

## License

MIT — 见 [LICENSE](LICENSE)。
