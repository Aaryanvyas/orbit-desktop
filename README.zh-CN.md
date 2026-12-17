![Windows 版 Orbit Desktop。多个模型，一个工作区。](docs/brand/orbit-banner.jpg)

**[下载](https://github.com/orcaonmars/orbit-desktop/releases/latest)**（正式发布后） · [安装说明](#安装到-windows-x64) · [English](README.md) · [常见问题（英文）](docs/FAQ.md)

**在 Windows 上边聊天，边处理多个项目任务。** 可以接入 OpenAI、Anthropic、Gemini 或 OpenRouter，也可以用 Ollama 在本机运行模型。

直连 OpenAI，选用[支持批量读图的模型](docs/PHOTO-BATCHES.md#capability-check)，把 200 张火车票价截图拖进对话。确认分批发送后，点击答案里的 **photo 37**，就能核对去里昂的那张 17 欧元车票。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/photo-fares.png"><img width="100%" src="docs/brand/photo-fares.gif" alt="确认后，Orbit 分 20 批读图，每批 10 张，最后发送一次文字请求。示例答案按票价列出里昂（17 欧元）、尼斯（21 欧元）和巴黎（26 欧元）。点击 photo 37 查看里昂车票。"></picture>

*这段 10 秒演示使用虚构票价和模拟回复，省略了部分等待时间。* [查看静态图](docs/brand/photo-fares.png)

<p align="center"><a href="docs/screenshots/showcase/chat.png"><img src="docs/screenshots/showcase/chat.png" width="49%" alt="对话中用 Python 汇总实地调查数据并生成表格"></a>
  <a href="docs/screenshots/showcase/fleet.png"><img src="docs/screenshots/showcase/fleet.png" width="49%" alt="Fleet 任务排查重试问题，显示检查点和下一轮的指导意见"></a>
  <br>
  <a href="docs/screenshots/showcase/settings.png"><img src="docs/screenshots/showcase/settings.png" width="49%" alt="设置中的模型连接和测试按钮"></a>
  <a href="docs/screenshots/showcase/drive.png"><img src="docs/screenshots/showcase/drive.png" width="49%" alt="Drive 允许和禁止操作的 Windows 应用列表"></a></p>

## 为什么选 Orbit Desktop

- 让 Fleet 在不同的 Git 分支上同时跑多个任务，不影响你正在编辑的文件。
- 从配对的 Android 手机[指挥任务](docs/ENGINEERING.md)，在电脑上审核改动。
- Act 默认先让你确认要改哪些文件、运行哪些命令。Drive 还能在 Windows 应用里预演下一步，不会真的点击。

## 安装到 Windows x64

- 正式发布后可从最新版下载安装包。要体验当前版本，请登录 GitHub，打开 `main` 分支上最近一次成功的 [Windows package](https://github.com/orcaonmars/orbit-desktop/actions/workflows/windows-package.yml) 构建，下载并解压 **Orbit-Windows-x64**，运行 **Orbit-Setup**。
- 如果 Windows 提示“Windows 已保护你的电脑”，只有在确认安装包来自本仓库的 Releases、来源可信，且 SHA-256 与 `SHA256SUMS.txt` 一致后，才能选择“更多信息 → 仍要运行”。切勿忽略恶意软件或文件被篡改的警告。
- **从源码运行：** 安装 Node.js 24 和 npm 11，解压[源码包](https://github.com/orcaonmars/orbit-desktop/archive/refs/heads/main.zip)，在项目目录打开命令提示符，运行 `npm ci --ignore-scripts && npm run build && npm start`。
