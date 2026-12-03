# 验证

首个公开版本为 0.1.0。历史内部开发记录、原始测试结果 JSON 和设计草案保留在维护者本地，不作为公开源码的一部分。测试实现与合成文稿保留，可从源码重跑。

## 本地已完成

- 132 项逻辑测试：源文字节、行尾、Markdown 扩展、表格/图片编辑、合并、授权与源码选择、更新配置及框架符号链接边界。
- 浏览器 smoke：即时解析、脚注/元数据、科学预览、主题、HTML 导出、表格区域、多标签、选区切换和样式生命周期。
- 原生文件 23 项、原生 WebKit 21 项，实际 PDF 7 份。
- 独立会话恢复、中文插入撤销、链接移动维护及正常退出。
- 干净源码副本冻结安装与 arm64/x86_64 通用 App 构建，本地签名和 MD7 原稿图标验证。
- 更新退出保护五种情形，以及实际签名下载、篡改拒绝、取消、替换和重启链路。详见 [更新验证](UPDATE-010.md)。

本轮没有新增实体输入法候选窗口、Intel 硬件或所有旧 macOS 的实机验收。此前系统拼音/双拼验收包含用户实体键盘协助，不把程序合成事件等同于真实候选操作。

## 重跑

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm run audit:licenses
pnpm run build
pnpm exec playwright install chromium
pnpm run test:release-smoke
bash scripts/test-session-native.sh
bash scripts/test-session-app.sh
bash scripts/test-update-exit.sh
node scripts/verify-update-feed.mjs
```

原生测试需要 macOS 图形会话。签名更新运行测试 `python3 scripts/test-update-runtime.py` 还需要维护者明确授权并配置的本机钥匙串更新密钥，不导出私钥；fork 应使用自己的 feed、公钥和密钥账户。

GitHub 托管 CI 的实际结果以 [Actions](https://github.com/zbuzhi/mokune-md/actions) 为准。本地通过不能替代远程结果、正式公证发行版升级验收或完整法律核验。

Linux CI 的浏览器测试显式使用 MacIntel 平台标识来检查本应用的 ⌘ 键位，避免把 Linux 默认键位当成 macOS。该设置仅影响测试页面的键盘绑定检测，不模拟 macOS 排版、系统输入法或原生行为；这些继续由真实 Mac/WebKit 测试覆盖。

## 2026-11-15 · 快捷键与英文拼写（本地）

167 项 Node 单元测试全部通过。快捷键 JS/Swift 一致性 532 项、系统词典 14 项、真实设置桥接 17 项通过；设置浏览器 9 组、拼写 UI 11 组通过。覆盖冲突与恢复默认、停用旧键的 fallback 拦截、配置恢复、录制焦点退出、候选输入、精确源码与一次撤销。

原有浏览器回归：全局搜索 10 组、大文档库 11 组、跨文件替换 9 组、界面 12 组、命令 13 组、十轮编辑 9 组、导航 18 组及快捷键速查通过。原生回归：搜索/替换/标签恢复 21 项、界面 14 项、命令 15 项、WebKit 输入 21 项通过。明暗窄窗设置截图保存在 output/writing-preferences-{light,dark}.png。

候选保护测试包括 composition 事件与真实 WKWebView 桥接；不等于逐一人工验收所有第三方输入法。用户自己配置的全局系统键无法由静态保留表全部发现。

## 2026-11-15 · 通用输出快捷键与导出面板（本地）

169 项 Node 单元测试通过，534 项原生快捷键一致性检查通过。新面板浏览器 8 组、真实 AppKit/WKWebView 10 项通过，包括默认键无冲突、旧设置定向迁移和升级后主动改绑保留、取消不改设置、Cmd-W 仅关闭面板、正文及 BOM/混合行尾不变、中文候选保护、重复导出和模态操作隔离。

既有导出浏览器 15 组、原生 PDF 生成（2 页）、命令浏览器 13 组/原生 15 项、快捷键与拼写设置浏览器 9 组/原生 17 项、全局搜索 10 组、界面 12 组及快捷键速查回归通过。导出面板明暗窄窗截图：output/export-panel-light.png 和 output/export-panel-dark.png。

## 2026-12-03 · 缩放、设置与可访问性

- 194 项单元测试通过。新增 `pnpm test:zoom-accessibility` 的 8 组检查连续通过三轮，覆盖 200% 下保存状态、工具栏、可滚动速查、设置焦点、快捷键冲突、无障碍树、失焦选区和减少动态效果。
- 原生 `pnpm test:writing-preferences:app` 通过 22 项，覆盖真实 WKWebView 的缩放边界、设置切换、快捷键录制、窗口失焦通知、模拟中文候选与本地拼写词典。实际 VoiceOver 朗读与实体输入法组合验收列入 098。
- 命令、文档库与全局查找、文件树与大纲、选区、写作设置、快捷键速查和导出面板回归通过。

## 2026-12-03 · 响应速度、并行任务与长会话

- `pnpm test:workspace-responsiveness` 使用固定的 10,000 个文件和 1,000 个标题。一次本地 Chrome 158 样本中，索引和重名标签准备约 21 ms，六次排序查询约 8 ms。热索引中，从输入到首批结果约 105 ms，包含现有的 100 ms 防抖，磁盘索引时间另计。
- 同轮测试检查文件树行身份、键盘焦点和滚动位置，大纲的正文快路径和标题重解析，大文稿先显示正文，以及同时搜索和导出时的进度与取消。关闭三份 Mermaid 和三份公式文稿后，缓存条目回到关闭前的基线。一次强制回收后，浏览器堆由约 23.7 MB 降至 23.4 MB。
- `pnpm test:session:app` 在两个独立 AppKit 进程会话中分别写入并重启恢复 30 个标签。验证后台草稿、固定标签、活动文稿、精确字节，以及阻塞后台写队列时输入仍能处理。另复测主副本写入失败、进程中断、恢复副本、退出落盘顺序与旧档案。
- `pnpm test:webkit-interaction` 在 WebKit 中用 AppKit 的 `NSTextInputClient` 注入可信候选态，验证候选期间暂缓模式切换，并在原光标提交文字。真实系统输入源切换及 VoiceOver 朗读仍须在前台验收。
- 194 项 Node 单元测试、14 项会话模型、24 组 WebKit 交互以及文件树、文档库查找、命令、设置、科学预览和导出面板回归通过。通用应用包完成双架构、签名与 Web 资源一致性校验。

098 的前台验收可以使用一份临时文稿。开启 VoiceOver 后，用键盘打开全局查找并翻页，核对结果页数和焦点播报。再切换系统英文与中文输入源，在编辑器和设置搜索框保留候选，核对焦点、提交位置、撤销和原文字节。

## 2026-12-03 · 章节、打印与回归基线

`pnpm test:chapter-print` 验证混合行尾章节的折叠、跨模式保留、行号和子节跳转，以及重复标题的 Markdown 链接。生成的横向 Letter 样例使用 10 mm 页边距。原生 PDF 与 Chrome 打印各 5 页，逐页核对标题、页码、长表表头、60 个数据行和留白。两份此前的 9 页和 8 页 A4 表格样例也通过原生回归。

`pnpm test:regression-baseline` 用同一份文稿、文件树和 1180 × 800 窗口生成六张明暗对照图，位于 `output/regression-baseline/`。报告同时记录 300,064 字节文稿的首屏、10,000 文件的热索引查询、四次滚动、80,104 字节文稿的 HTML 导出和垃圾回收后的堆内存。

用 `pnpm test:regression-baseline --compare docs/REGRESSION-BASELINE.json` 和固定基线比较。比较要求浏览器版本、系统、架构与 CPU 一致。超过基线 35% 且超过绝对容差时标出退化并返回失败。热索引查询含输入防抖，HTML 导出统计到内容交给原生桥接，报告的堆为浏览器 JavaScript 堆。
