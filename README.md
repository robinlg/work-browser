# Work Browser

在 DeepSeek Harness 或 WorkBuddy Code 里打开独立浏览器，边看网页边调试。通过 [DevTools Copilot](https://github.com/robinlg/devtools-copilot) 的 Network 行末按钮，可以把选中的请求和响应加入当前对话草稿。

## 选择安装方式

目前支持 Apple Silicon Mac。WorkBuddy Code 请使用编辑器模式，工作台模式暂不支持。

| 环境 | 安装 | 打开与调试 |
| --- | --- | --- |
| DeepSeek Harness | [安装浏览器](plugins/dsh/README.md#安装)。需要调试时另装 DevTools Copilot | 左栏选择 **开发者浏览器**，打开网页后按 F12。可管理网站、恢复最近访问、切换会话和调整停靠位置 |
| WorkBuddy Code 编辑器模式 | [安装 Work Browser VSIX](plugins/workbuddy/README.md)（`robinlg.work-browser`），已含增强版 DevTools | 点击编辑器右上角的地球图标或运行 **Work Browser: 打开开发者浏览器**。点击地址栏右侧的终端图标或按 F12，在同一标签页查看 Network |

Work Browser 默认隐藏 WorkBuddy Code 顶栏的原生浏览器图标，禁用或卸载后恢复原有显示规则。要同时显示两个入口，在设置中搜索 `@id:workbench.browser.showInTitleBar` 并选择 `true`。[手动设置](plugins/workbuddy/README.md#调整右上角的入口)始终优先。

如果想继续使用 **WorkBuddy Code 自带的浏览器**，请单独安装 [DevTools Copilot 扩展](https://github.com/robinlg/devtools-copilot/tree/main/plugins/workbuddy)。它在内置浏览器旁打开 Network 面板。Work Browser 有自己的浏览器和登录状态。

![Work Browser 在 DeepSeek Harness 中的首页](docs/home.png)

## 调整 DevTools 位置和大小

在 DSH 和 WorkBuddy Code 中，打开网页后按 **F12**，点击 DevTools 右上角的 **⋮ → Dock side**。四个图标从左到右依次为 **标签页内浮窗、左侧、底部、右侧**。切换布局不会清空 Network 记录。

| 想做什么 | 操作 |
| --- | --- |
| 调整高度或宽度 | 鼠标靠近 1 像素分隔线，出现双向箭头后拖动。也可以聚焦分隔线后按方向键微调 |
| 移动或缩放浮窗 | 拖动标题栏移动，拖动右下角缩放 |
| 恢复默认大小 | 停靠时双击分隔线，浮动时双击标题栏 |

首次打开默认停靠在底部。关闭再打开时，插件会记住上次的停靠位置、各方向的尺寸和浮窗位置。关闭面板会结束本次调试会话。

![WorkBuddy Code 中的 Work Browser，展开 Dock side 菜单并保留模拟订单请求](docs/workbuddy-dock.png)

## 引用一次网络请求

1. 打开 DevTools 并切换到 **Network**，刷新页面或执行需要排查的操作。
2. 悬停目标请求，点击名称列末尾的引用图标。
3. 检查草稿中的引用。DSH 可以通过卡片回到原请求。WorkBuddy 的标签显示接口名，悬停查看返回结果、参数、耗时和来源，点击查看引用全文。
4. 核对内容后手动发送。发送时会带上引用内容，悬浮框只预览其中一部分。

引用会过滤常见凭据，但仍可能包含业务数据。WorkBuddy 中登录、验证码等敏感接口仅保留摘要。浏览器数据保存在本机，首次使用可能需要下载并校验 Electron 40.0.0。详见 [DSH 数据与登录](plugins/dsh/README.md#数据与登录) 和 [WorkBuddy 使用说明](plugins/workbuddy/README.md)。

## 仓库结构

| 目录 | 职责 |
| --- | --- |
| [packages/core](packages/core/) | 两个宿主共用的键盘、鼠标、输入法和粘贴事件处理 |
| [packages/runtime](packages/runtime/) | Electron 准备与校验、网页进程、工作区隔离、画面传输和单标签调试授权 |
| [plugins/dsh](plugins/dsh/) | DSH 客户端、宿主入口、书签、会话和原生共享纹理组件 |
| [plugins/workbuddy](plugins/workbuddy/) | 编辑器扩展、网页视图、DevTools 停靠和原生会话引用 |
| [tests](tests/) | 共享模块、DSH 和 WorkBuddy 测试，分别位于 shared、dsh 和 workbuddy |
| [scripts](scripts/) | 构建、隔离启动和两种安装包的打包脚本 |

## 开发与打包

在仓库根目录用 Node.js 24 执行 `npm install`。仅构建和测试浏览器核心、DSH 客户端时可独立使用本仓库。打包 WorkBuddy 扩展或做 DSH 联调时，请把两个仓库放在同一父目录下，目录名分别为 `work-browser` 和 `devtools-copilot`。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 检查共享运行时、DSH 网站与会话逻辑、WorkBuddy 引用格式 |
| `npm run build` | 生成 DSH 的 [dist/client.js](dist/client.js)，修改客户端或共享输入模块后需同步更新 |
| `npm run pack:dsh` | 在 release 目录生成 DSH 专用的 npm 压缩包 |
| `npm run pack:workbuddy` | 从同级 `devtools-copilot` 仓库打入调试、停靠和请求处理模块，生成 `release/work-browser-0.1.10.vsix` |
| `npm run test:desktop` | 在隔离的 DSH 实例中验证浏览器 |
| `npm run test:both` | 在 DSH 中联合验证浏览器、调试面板和会话引用 |
| `npm run test:both -- --check-tools` | 验证 DSH 的四种布局、分隔线拖动、浮窗缩放和请求保留 |
| `npm run test:workbuddy` | 先运行 `npm run pack:workbuddy`。使用 VSIX 和模拟网页验证切换位置、调整宽度后仍可引用原请求，默认不写入聊天 |
| `npm run test:workbuddy -- --stall-decode` | 模拟首帧解码卡住，检查重传画面能否自动显示 |

详细的本地运行、原生编译和测试选项见 [DSH 开发说明](plugins/dsh/README.md#开发与测试)。

## 从旧版迁移

- 项目和新 npm 构建使用 `work-browser`。已有的 npm 包 `dsh-plugin-dev-browser` 和旧的本地插件 `dsh-work-browser` 不会自动改名。切换前请停用旧版，原有数据目录和会话记录键保持兼容。
- 新 VSIX 的扩展标识是 `robinlg.work-browser`。从 `robinlg.work-browser-preview` 切换时先禁用旧扩展，再安装新包。两个扩展的存储目录独立，新版可能需要重新登录。
- [GitHub 仓库](https://github.com/robinlg/work-browser) 已更名。已有克隆可在仓库根目录执行 `git remote set-url origin https://github.com/robinlg/work-browser.git`。GitHub 更名不会自动更改 npm 包名。
