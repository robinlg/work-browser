# Work Browser

Work Browser 是 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的独立浏览器插件。可以管理常用网站、恢复最近访问的页面，在同一会话中打开多个网页标签。网页由独立的 Electron 进程渲染，通过 GPU 共享纹理显示在 DSH 中。

## 快速开始

目前支持 **Apple Silicon Mac**，已在 DSH `0.4.0-rc.2` 验证。

1. 在 DSH 的 **插件 → 添加插件** 中粘贴 `https://github.com/robinlg/work-browser`，安装并启用。
2. 从左栏 **开发者浏览器** 打开网页。首次使用会下载并校验 Electron 40.0.0。相同工作区的网页共享登录状态，不同工作区使用独立分区。
3. 如果需要调试和引用请求，再安装 [DevTools Copilot 的 DSH 插件](https://github.com/robinlg/devtools-copilot/tree/main/plugins/dsh)。打开网页后按 **F12** 或点击地址栏旁的代码图标。

[安装说明](plugins/dsh/README.md#安装) · [管理网站](plugins/dsh/README.md#管理网站) · [选择会话](plugins/dsh/README.md#选择会话) · [数据与登录](plugins/dsh/README.md#数据与登录)

![Work Browser 在 DeepSeek Harness 中的首页](docs/home.png)

## 调整 DevTools 位置和大小

安装 DevTools Copilot 后，点击 DevTools 右上角的 **⋮ → Dock side**。四个图标从左到右依次为 **标签页内浮窗、左侧、底部、右侧**。切换布局不会清空 Network 记录。

| 想做什么 | 操作 |
| --- | --- |
| 调整高度或宽度 | 鼠标靠近 1 像素分隔线，出现双向箭头后拖动。也可以聚焦分隔线后按方向键微调 |
| 移动或缩放浮窗 | 拖动标题栏移动，拖动右下角缩放 |
| 恢复默认大小 | 停靠时双击分隔线，浮动时双击标题栏 |

首次打开默认停靠在底部。关闭再打开时，插件会记住上次的停靠位置、各方向的尺寸和浮窗位置。关闭面板会结束本次调试会话。

## 引用网络请求

1. 切换到 **Network**，刷新网页或执行需要排查的操作。
2. 悬停目标请求，点击名称列末尾的引用按钮。当前会话草稿会出现接口名卡片。
3. 悬停卡片查看详情，点击卡片可定位到原请求。引用会过滤常见凭据，但仍可能包含业务数据，请核对原文后手动发送。

## 仓库结构

| 目录 | 职责 |
| --- | --- |
| [packages/core](packages/core/) | 键盘、鼠标、输入法和粘贴事件处理 |
| [packages/runtime](packages/runtime/) | Electron 下载与校验、网页进程、工作区隔离、共享纹理和单标签调试授权 |
| [plugins/dsh/client](plugins/dsh/client/) | 浏览器首页、标签页、会话切换和网页显示 |
| [plugins/dsh/host](plugins/dsh/host/) | DSH 插件入口、网站数据和调试连接 |
| [plugins/dsh/native](plugins/dsh/native/) | Apple Silicon 原生纹理桥接组件 |
| [tests](tests/) | 运行时检查和 DSH 桌面测试 |
| [scripts](scripts/) | 构建、隔离启动和 npm 打包 |

## 开发与打包

在仓库根目录使用 Node.js 24 运行 `npm ci`，按 [package-lock.json](package-lock.json) 安装开发依赖。更新依赖时请同时提交锁文件。

Work Browser 仅适配 DSH，可独立构建和测试。联调时请把 `work-browser` 和 `devtools-copilot` 克隆到同一父目录下，在两个仓库分别运行 `npm run build`。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 检查运行时、网站管理和会话逻辑 |
| `npm run build` | 生成 DSH 客户端 [dist/client.js](dist/client.js)，修改客户端或输入模块后需同步更新 |
| `npm run pack:dsh` | 在 release 目录生成 DSH 的 npm 压缩包 |
| `npm run test:desktop` | 在隔离的 DSH 实例中验证浏览器 |
| `npm run test:both` | 联合验证浏览器、调试面板和会话引用 |
| `npm run test:both -- --check-tools` | 验证四种布局、分隔线拖动、浮窗缩放和请求保留 |

详细的本地运行、原生编译和测试选项见 [DSH 开发说明](plugins/dsh/README.md#开发与测试)。
