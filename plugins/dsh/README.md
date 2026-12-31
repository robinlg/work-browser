# Work Browser · DeepSeek Harness

在 DeepSeek Harness 的浏览器首页管理网站，从左侧栏切换已打开的网页。一个会话可以保留多个网页标签，点击 **AI 会话** 就能边看页面边写草稿。

[安装](#安装) · [管理网站](#管理网站) · [选择会话](#选择会话) · [调试网页](#调试网页) · [开发与测试](#开发与测试)

![开发者浏览器首页，包含地址栏、网站快捷入口和最近访问](../../docs/home.png)

## 安装

本地开发版和新构建的 npm 包统一使用 `work-browser`。目前 npm 已发布的旧包仍叫 `dsh-plugin-dev-browser`。请在 DSH 的 **插件 → 添加插件 → npm 官方源** 中使用已发布的包名，或按下方步骤从 GitHub 安装。升级时先停用旧插件，避免出现两个浏览器入口。

### 通过 GitHub 安装

目前支持 **Apple Silicon Mac**，已在 DeepSeek Harness `0.4.0-rc.2` 上验证。使用仓库地址安装无需 Node.js、Xcode 或手动编译。

1. 打开 DSH 的 **插件 → 添加插件**，在顶部输入框中粘贴以下地址，安装源保持默认。

   ```text
   https://github.com/robinlg/work-browser
   ```

2. 点击 **安装 → 立即启用**。如果 DSH 提示重启，请按提示操作。
3. 点击左栏 **开发者浏览器**，输入网址。第一次打开网页时，插件会从 Electron 官方 GitHub Releases 下载 Electron `40.0.0`（约 109 MiB），按 [SHA-256 校验值](../../packages/runtime/electron.sha256) 核验后解压。页面会显示准备进度，失败后可点 **重试**。

运行环境缓存在 `~/Library/Caches/dsh-work-browser/`，后续打开网页会复用。仓库包含前端文件和 Apple Silicon 原生组件。需要 F12 调试时，请另行安装 [DevTools Copilot](https://github.com/robinlg/devtools-copilot)。

## 管理网站

| 想做什么 | 操作 |
| --- | --- |
| 保存网页 | 点击首页 **添加网站**，或点击地址栏旁的 **＋** |
| 打开已保存的网站 | 点击左栏 **开发者浏览器**，在首页 **我的网站** 或 **全部网站** 中选择。可在 **全部网站** 中拖动排序 |
| 修改分组或名称 | 在 [全部网站](../../docs/back-home.png) 中点击铅笔。点 **返回首页** 会关闭列表标签，保留已打开的网页 |
| 恢复最近访问 | 首页显示最近 8 条访问记录，可一键恢复最近 3 页 |
| 更换背景 | 点击首页右下角 **换背景**。悬停预览，回车保存，<kbd>Esc</kbd> 取消 |

## 选择会话

点击网页上方的 **AI 会话** 可以查看该标签对应的聊天。从左栏 **开发者浏览器 → 已打开** 返回原标签时，会显示原会话。

在输入框上方切换工作区，草稿和引用会移到目标工作区。右侧网页和 DevTools 保持打开，后续网页引用也会加入新草稿。要让 Network 请求引用跟随切换，请使用 `devtools-copilot` 0.12.1 或更新版本。

- 从首页地址框、网站列表或最近访问打开网页时，优先使用空白会话。当前会话已有消息、草稿、终端或其他网页时，插件会新建独立会话。同一会话中已打开的网址会复用原标签。
- 右键网站，可选择 **在当前会话打开** 或 **在新会话打开**。
- 鼠标移到 **已打开** 中的网页上，点击右侧 **×** 可直接关闭对应网页，首页保存的网站会保留。
- 关闭专属会话的最后一个终端或网页时，插件会自动归档这段聊天。重新打开不会加载旧聊天。需要查阅时，在工作区筛选 **仅显示已归档**。
- 退出 DSH 时还开着的专属会话，会在下次启动时自动归档。切换工作区或刷新界面不会触发归档。为识别专属会话，插件只在本机记录会话和标签的标识。
- 普通工作区会话、右键指定的已有聊天、置顶会话以及仍有任务运行或文件打开的会话都会保留。
- 归档当前会话后，点击 **开发者浏览器** 可在原工作区打开首页。原工作区不可用时优先使用默认工作区。
- 选择新会话时，DSH 在当前工作区预先创建空会话来承载网页和输入框。输入草稿或添加引用时，工作区不显示该会话。发送首条消息后，工作区显示会话记录，网页仍留在 **已打开** 中。
- 右键菜单可返回上个会话，或切回仍打开该网站的未发送会话。
- 已有网页中的链接和地址栏导航留在原会话。切换会话时，后台标签暂停传输画面。

## 调试网页

浏览器可独立使用。需要调试网页时，请在 DSH 的 **插件 → 添加插件** 中粘贴 `https://github.com/robinlg/devtools-copilot` 并安装启用。如果已经装过独立版，可以直接使用。

打开 HTTP 或 HTTPS 网页，按 <kbd>F12</kbd> 或点击地址栏的代码图标。可以在 Network 面板查看请求、添加会话引用，再从草稿卡片定位到原请求。发送前请检查摘要中的域名、路径和请求 ID。

点击 DevTools 右上角的 **⋮**，在 **Dock side** 选择标签页内浮窗、左侧、底部或右侧。将鼠标移到分隔线附近，出现双向箭头后拖动，双击恢复默认比例。浮动时拖动标题栏移动面板，拖动右下角缩放。切换位置和调整大小都会保留 Network 记录。

切换会话后，调试面板随原网页保留。关闭面板、关闭标签或跨来源跳转会断开调试。调试网页请从左栏 **开发者浏览器** 进入。DSH 内置的 **浏览器** 有独立的调试限制。

## 数据与登录

首次使用需在独立 Chromium 中登录。相同工作区的网页共享浏览器会话，不同工作区使用独立分区。系统 Chrome 密码库和 iCloud 密码自动填充尚未接入。

新安装的插件默认将数据保存在 `$DSH_HOME/dsh-work-browser/`（通常为 `~/.dsh/dsh-work-browser/`）。本地开发版已有 `.local/` 时继续使用原目录。从本地目录改装 GitHub 版本前，请先备份原目录，原有数据不会自动迁移到新位置。

| 数据目录中的相对路径 | 内容 |
| --- | --- |
| `bookmarks.json` | 网站列表、显示偏好和最近 12 条访问记录 |
| `chromium/` | 浏览器配置、Cookie 和站点存储 |
| `favicons/` | 站点图标缓存，有效期 7 天 |

可通过 `DSH_WORK_BROWSER_DATA` 指定数据目录。手动保存的网址可能包含查询参数，请勿共享数据目录，也不要让两个实例同时使用它。

## 开发与测试

[宿主端入口](host/index.js) 由 DSH 直接加载。修改前端源码后运行 `npm run build`，并将生成的 [dist/client.js](../../dist/client.js) 一同提交。

[scripts/](../../scripts/) 下的两个 `.command` 分别用于单独启动浏览器和与 DevTools Copilot 联合试用。以下 npm 命令均在插件根目录执行。

仅在修改原生组件或准备本地离线运行环境时需要 `npm run setup`。在 Apple Silicon Mac 上安装 Xcode Command Line Tools 和 Node.js 头文件，将 DSH 放在 `/Applications`。脚本会用 DSH 自带的 frame-forwarding SDK 重建 `plugins/dsh/native/bridge.node`，并下载、校验和解压 Electron 到 `.runtime/`。启动时优先使用该目录。

<details>
<summary>指定头文件目录或使用本地 Electron 压缩包</summary>

默认头文件位置为 `/opt/homebrew/include/node`，SDK 路径见 [Makefile](native/Makefile)。

```sh
NODE_INCLUDE="$(node -p 'require("path").resolve(process.execPath, "../../include/node")')" npm run setup
bash scripts/install.sh "$HOME/Downloads/electron-v40.0.0-darwin-arm64.zip"
```

</details>

前端开发与测试可直接执行以下命令。

```sh
npm install
npm run build
npm test
npm run test:desktop
```

`npm start` 使用临时 DSH 配置启动，仍使用本仓库的 `.local/`。桌面测试使用独立的测试数据和本机调试端口。

将 `devtools-copilot` 放在同级目录后，可运行 `npm run start:both` 联合试用，或运行 `npm run test:both` 验证调试和引用。追加 `-- --check-switch`、`-- --check-tools` 或 `-- --check-links --check-picker` 可单独验证会话切换、快捷键或引用后切换工作区。

[网页标签与输入](client/browser.js) · [浏览器进程与调试授权](../../packages/runtime/host.js) · [SDK 许可](native/DSH-SDK-LICENSE)
