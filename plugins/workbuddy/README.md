# Work Browser · WorkBuddy Code

在 WorkBuddy Code 编辑器的同一标签页中浏览网页、打开增强版 DevTools，并将 Network 请求引用到当前对话草稿。适用于 Apple Silicon Mac，已在 WorkBuddy Code CN 5.1.1 编辑器模式下测试。暂不支持工作台模式。

## 安装与使用

1. 在扩展视图的「…」菜单中选择 **从 VSIX 安装**，选择 `work-browser-0.1.6.vsix`，按提示重载窗口。已有预览版 `robinlg.work-browser-preview` 时请先禁用，避免命令重复。新扩展 `robinlg.work-browser` 使用独立存储，可能需要重新登录网页。
2. 在命令面板运行 **Work Browser: 打开开发者浏览器**，输入完整的 HTTP(S) 地址并回车。内网的 HTTP 地址请保留 `http://`。
3. 点击地址栏右侧的 **DevTools** 或按 F12，在下方的 Network 面板打开后刷新网页，或触发要检查的请求。
4. 悬停请求行，点击名称列末尾的图标。会话草稿中的标签只显示接口名。悬停查看 HTTP 状态、路径、返回结果、参数、耗时和来源，点击标签查看完整引用。

[Work Browser](https://github.com/robinlg/work-browser) 安装包已包含 DevTools Copilot 的调试和请求处理模块，无需再安装其他扩展或添加远程调试参数。若想调试 IDE 内置浏览器，请使用独立的 [DevTools Copilot](https://github.com/robinlg/devtools-copilot) 扩展。

## 引用和隐私

- 插件通过 `CodeBuddy.chat.addContext` 添加上下文，收到确认后提示已引用。它不会自动发送消息。发送前请核对当前会话和引用全文。
- WorkBuddy Code 5.1.1 的原生悬浮框展示开头约 500 个字符。随消息发送的是引用内容，包含可用的查询参数、请求与响应正文、请求地址、请求 ID、请求头、响应头、耗时明细、发起链和 cURL。单条超过 50,000 个字符会标记截断，部分正文可能因格式或读取限制而省略。
- 登录、验证码、许可证等敏感接口只保留方法、过滤后的地址、状态和时间。常见凭据会被过滤，业务数据和自定义敏感字段仍可能出现。cURL 使用过滤后的数据生成，仅供参考。

## 浏览器与排查

首次启动会使用本机 Electron 40 缓存，缺少时从 GitHub 下载约 109 MiB 并校验。网页使用独立登录状态。首次画面未出现时插件会重新获取画面，若持续提示等待网站响应，可点击刷新。跨站跳转后请重新打开 DevTools。

当前采用压缩画面，最高 20 帧/秒。弹窗、文件上传及其他停靠布局暂未适配。
