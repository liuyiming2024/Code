# Code · 网页代码编辑器

跑在浏览器里的代码编辑器：文件存在本机，代码在本机执行，基础功能（编辑、保存、运行内置语言）**零联网、断网可用**。无第三方库、无 CDN、无外部字体或图标包。

- 在线地址：<https://liuyiming2024.github.io/Code/>
- 源码：<https://github.com/liuyiming2024/Code>

> 首句有条件：**扩展中心**下载语言运行时、**云盘**登录、**AI 辅助**都要联网，且都要主动开启；不碰它们就成立。`server.py` 是 `file://` 下 Worker 被拒时的本地静态服务退路。

## 能做什么

- 文件树、标签栏、语法着色（手写）、代码片段 Tab 展开、命令面板
- 虚拟文件系统与 ZIP 读写，偏好设置走 IndexedDB
- JS 直接执行；Python / C++ 子集解释器自研；按需下载 SQLite / Python / PHP / Ruby / C++ 等真运行时（Worker 隔离 + SHA-256 校验）
- 可选：云盘、AI 辅助、PWA 装到桌面或手机、移动端键条与内置键盘

## 目录

| 路径 | 职责 |
|---|---|
| `index.html` / `css/` | 页面骨架（自绘 SVG 图标）与深浅两套配色变量 |
| `js/editor.js` / `highlight.js` / `util.js` | 编辑内核、语法着色、通用工具 |
| `js/store.js` / `fs.js` / `tree.js` / `ui.js` | 偏好、虚拟文件系统、文件树与面板 |
| `js/runner.js` / `js/langs.js` | 本地执行与预览、语言注册表 |
| `js/runtime.js` / `runtimes.js` / `rt-worker.js` | 按需下载、缓存校验、Worker 执行 |
| `js/pylite.js` / `cpplite.js` | 自研 Python / C++ 子集解释器 |
| `docs/` | 令牌规范、做题平台、运行时、C++ 支持范围、审查与接入交接 |
| `server.py` | 本地静态服务 |

## 数据与账号

文件与偏好都在本机；账号与云盘是可选功能，登录后只上传你主动选择的文件。统一身份走主站的 `SiteIdentity`，登录界面只有 `login.html` 一份。

## 许可

MIT，见 [LICENSE](LICENSE)。所有代码、图标、配色均为自研，未参照任何现有商业产品的名号、设计或素材，未引入第三方库、字体或图标包。

## 延伸阅读

`docs/完整功能说明.md`：原 README 全文（约 8 千字），含键盘、代码片段、移动端布局、已知限制、部署与开发维护的完整细节。
