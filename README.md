# Nest Studio CAD

**[⬇ 一键下载 Windows 本机版（EXE）](https://kangjiam.github.io/nest-studio-cad/Nest-Studio-CAD.exe)**　·　**[在线使用](https://kangjiam.github.io/nest-studio-cad/)**　·　[在线示例](https://kangjiam.github.io/nest-studio-cad/?example=blades)

一维下料、二维不规则排样和三维装载共用一套 CAD 工作台。在线版直接打开，Windows 本机版下载一个文件即可离线运行。

## Windows 本机版

1. 点击 **[下载 Nest-Studio-CAD.exe](https://kangjiam.github.io/nest-studio-cad/Nest-Studio-CAD.exe)**（约 20 MB，适用于 Windows 10 / 11 x64）。无需解压、安装 Python、Node.js 或 Git。
2. 双击 `Nest-Studio-CAD.exe`，默认浏览器会打开 [本机工作台](http://127.0.0.1:5178/)。计算引擎、样例和报表组件都在文件内。使用时可最小化控制窗口。
3. 关掉标签页后，可以在控制窗口点“打开工作台”。工作结束后先保存项目，再点“退出本机版”或关闭控制窗口。

本机版只监听本机地址。浏览器自动保存的项目按网址和浏览器配置分别存放。若要在在线版、本机版或不同电脑之间转移，请先从“文件”菜单导出项目，再在目标工作台打开。

每次在线版发布成功，下载链接都会提供同一版工作台。已下载的程序可断网运行，不会自行更新。更新时先退出旧版，再下载新版并替换旧文件。

程序未做数字签名。请从本项目的链接下载，可将文件的 SHA-256 与[当前版本校验值](https://kangjiam.github.io/nest-studio-cad/Nest-Studio-CAD.exe.sha256)核对。程序文件夹下的 PowerShell 可执行以下命令。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Nest-Studio-CAD.exe
```

<details>
<summary>macOS、Linux 或希望使用 Python 的 Windows 用户</summary>

## 使用仓库 ZIP

[下载完整仓库 ZIP](https://github.com/kangjiam/nest-studio-cad/archive/refs/heads/main.zip) 后解压。此方式需要 Python 3.9 或更新版本。无需安装其他 Python 包。

### Windows

1. 打开解压后的 `nest-studio-cad-main` 文件夹。请保留 `static` 文件夹和 `release-manifest.json`。
2. 双击 **启动 Nest Studio.vbs**。浏览器会打开 [本机工作台](http://127.0.0.1:5177/)。如果系统没有启用 VBScript，可双击 **local.cmd**，也可以在此目录的终端运行 `python server.py --open`。
3. 使用结束后，先导出需要保留的项目，再双击 **停止 Nest Studio.vbs**。如果使用命令行前台启动，可在原窗口按 Ctrl+C 停止。

### macOS 和 Linux

在解压目录打开终端，运行以下命令，保持终端打开。按 Ctrl+C 可停止。

```sh
python3 server.py --open
```

### 本机使用提示

- 服务只监听本机的 `127.0.0.1`，只提供通过校验的网页和资源。浏览器直接在当前设备上计算。关闭标签页会结束该页的计算，本机网页服务可以继续运行。
- 浏览器没有自动打开时，请访问 <http://127.0.0.1:5177/>。如果端口被其他程序占用，可执行 `python server.py --port 5180 --open`。检查或停止默认服务可用 `python server.py --status` 和 `python server.py --stop`。自定义端口时，给这些命令加上对应的 `--port` 参数。
- 在线版和本机版使用不同的网页地址，浏览器自动保存的内容各自独立。换电脑、换端口或在两个版本间迁移时，请先从“文件”菜单导出项目，再在目标版本中打开。
- 要更新本机版，先保存项目并停止旧服务，再下载最新 ZIP，解压到新文件夹后启动。下载版不会向 GitHub 推送任何内容。

</details>

## 工作台功能

初次使用可保留自带零件，点击“开始排样”或“一键对比”。

| 工作模式 | 可以做什么 |
| --- | --- |
| 一维下料 | 导入或填写切割清单，设置原料、锯缝和库存，查看每根材料的切割顺序、余料与利用率 |
| 二维排样 | 导入 SVG、DXF 和实例 JSON，也可以用鼠标绘制零件。对比六种算法的排样图、材料利用率和用料长度 |
| 三维装载 | 建立箱体和货物，绘制异形底面，旋转、拖放、锁定和重排货物。对比六种算法的装载效果并采用选定方案 |

每个工作台底部都有使用指南。打印预览支持 PDF、Excel、Word、图片、DXF 和 DWG。PDF 按 A4 页面图像生成。CAD 图纸支持 AutoCAD 2004、2007、2010、2013 和 2018 的文件版本。

### 运行与保存

- 推荐使用新版桌面 Chrome 或 Edge，在独立标签页直接打开网页。在线版首次访问可能自动刷新一次以启用计算线程，并按需下载计算引擎和 DWG 模块。Windows 单文件版直接从 EXE 读取这些组件。
- 工作台在当前设备处理图纸和计算任务。浏览器自动保存与设备、浏览器配置和网址绑定。换设备或清除站点数据前，请在「文件」菜单导出项目备份。
- 如果提示共享内存不可用，在线版请确认浏览器允许本站运行 Service Worker，本机版请通过启动器打开。请勿双击 HTML 文件。
- 结果受形状、旋转约束、算法和设备性能影响。部分算法使用保守外包，方案不保证全局最优。实际生产或装运前请复核尺寸、加工工艺与现场装载条件。

### 发布与检查

本仓库提供可直接部署的浏览器发行版。`static/` 只包含公共网页、示例、计算引擎与许可文件。`release-manifest.json` 记录各文件大小和 SHA-256，`scripts/build_site.py` 核对清单、资源链接和 WebAssembly 文件后组装 `dist/`。

[Pages 工作流](.github/workflows/pages.yml) 在 `main` 更新或手动运行时启动。它用独立的 Chrome 会话检查三个模式和两组六算法对比，检查通过后将 `dist/` 发布到 GitHub Pages。可在 [Actions](https://github.com/kangjiam/nest-studio-cad/actions/workflows/pages.yml) 查看结果。在线访问者无需安装开发工具。仓库中的备用 Python 脚本不会发布到 Pages。

[Windows 启动器源代码](windows/) 只使用 Go 标准库。构建时，`python3 scripts/build_site.py` 用 Go 1.23 或更新版本编译单文件版，将同一批已校验的资源和 Go 许可说明嵌入程序。发布目录还包含 EXE 对应的 SHA-256 文件。运行中的单文件版可打开 [Go 许可说明](http://127.0.0.1:5178/legal/go-LICENSE.txt)。

若要在其他仓库部署，请将 Pages 的发布来源设置为 GitHub Actions，保留完整的静态目录、文件清单及工作流，修改首页指向的地址。可参考 [GitHub Pages 官方文档](https://docs.github.com/zh/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

### 开源组件

编辑器基于 Jeroen Gardeyn 的 [Sparrow Studio](https://github.com/JeroenGar/sparrow-studio) 开发。部署流程参考 [Cutting Lab](https://github.com/accopo/cutting-lab)。浏览器版 PackingSolver 来自该项目的固定构建。请保留[组件来源、许可和可替换模块源码](https://kangjiam.github.io/nest-studio-cad/legal/index.html)及[样例数据声明](static/examples/NOTICE.txt)。
