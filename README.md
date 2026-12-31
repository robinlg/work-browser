# Work Browser

在 DeepSeek Harness 或 WorkBuddy Code 里打开独立浏览器，边看网页边调试。通过 [DevTools Copilot](https://github.com/robinlg/devtools-copilot) 的 Network 行末按钮，可以把选中的请求和响应加入当前对话草稿。

## 选择安装方式

目前支持 Apple Silicon Mac。两个宿主的安装方式不同，只需按使用环境选择一行。

| 环境 | 安装 | 打开与调试 |
| --- | --- | --- |
| DeepSeek Harness | [安装浏览器](plugins/dsh/README.md#安装)。需要调试时另装 DevTools Copilot | 左栏选择 **开发者浏览器**，打开网页后按 F12。可管理网站、恢复最近访问、切换会话和调整停靠位置 |
| WorkBuddy Code 编辑器模式 | [安装 Work Browser VSIX](plugins/workbuddy/README.md)。包内已含增强版 DevTools | 在命令面板运行 **Work Browser: 打开开发者浏览器**。点击地址栏右侧的 **DevTools**，在同一标签页查看 Network |

如果想继续使用 **WorkBuddy Code 自带的浏览器**，请单独安装 [DevTools Copilot 扩展](https://github.com/robinlg/devtools-copilot/tree/main/plugins/workbuddy)。它在内置浏览器旁打开 Network 面板。Work Browser 有自己的浏览器和登录状态。

![Work Browser 在 DeepSeek Harness 中的首页](docs/home.png)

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
| `npm run pack:workbuddy` | 从同级 DevTools Copilot 仓库打入增强面板和请求处理模块，生成独立 VSIX |
| `npm run test:desktop` | 在隔离的 DSH 实例中验证浏览器 |
| `npm run test:both` | 在 DSH 中联合验证浏览器、调试面板和会话引用 |
| `npm run test:workbuddy` | 使用上一步生成的 VSIX 和模拟网页验证 Network 引用，默认不写入聊天 |

详细的本地运行、原生编译和测试选项见 [DSH 开发说明](plugins/dsh/README.md#开发与测试)。

## 从旧版迁移

- 项目和新 npm 构建使用 `work-browser`。已有的 npm 包 `dsh-plugin-dev-browser` 和旧的本地插件 `dsh-work-browser` 不会自动改名。切换前请停用旧版，原有数据目录和会话记录键保持兼容。
- 新 VSIX 的扩展标识是 `robinlg.work-browser`。从 `robinlg.work-browser-preview` 切换时先禁用旧扩展，再安装新包。两个扩展的存储目录独立，新版可能需要重新登录。
- [GitHub 仓库](https://github.com/robinlg/work-browser) 已更名。已有克隆可在仓库根目录执行 `git remote set-url origin https://github.com/robinlg/work-browser.git`。GitHub 更名不会自动更改 npm 包名。
