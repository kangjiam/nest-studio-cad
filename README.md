<p>
  <img src="docs/images/nest-studio.svg" width="287" align="middle" alt="Nest Studio CAD">&emsp;
  <a href="https://github.com/kangjiam/nest-studio-cad/actions/workflows/pages.yml"><img src="https://github.com/kangjiam/nest-studio-cad/actions/workflows/pages.yml/badge.svg?branch=main" align="middle" alt="构建测试与 Pages 发布状态"></a>
  <a href="https://github.com/kangjiam/nest-studio-cad/releases/tag/v2.0.0"><img src="docs/images/release.svg" align="middle" alt="发行版 v2.0.0"></a>
</p>

## 一维下料 · 二维排样 · 三维装载

**Nest Studio CAD** 提供在线工作台和可在本机后台计算的源码版。输入清单后，可以逐根查看切割位置，比较同一批零件要用多长的板材，也可以按顺序回放每件货物如何装入箱中。图纸和计算任务都在当前设备处理。

> [!TIP]
> **[打开在线工作台](https://kangjiam.github.io/nest-studio-cad/)**　·　**[一键下载源码 ZIP](https://github.com/kangjiam/nest-studio-cad/archive/refs/heads/main.zip)**　·　[下载示例包](https://github.com/kangjiam/nest-studio-cad/releases/download/v1.0.0/Nest-Studio-CAD-Examples.zip)
>
> **Windows 本机使用**　完整解压，双击 **启动 Nest Studio.vbs**。首次联网自动配置 Python 和依赖，再次启动可离线使用。[详细步骤](#windows-本机启动)
>
> 第一次使用可以直接打开[风机叶片示例](https://kangjiam.github.io/nest-studio-cad/?example=blades)，点 **一键对比**，看六种算法怎样排放同一批 56 件零件。点 **应用** 就能继续编辑选中的方案。

[使用说明](使用说明.md)　·　[示例与实测结果](docs/examples/README.md)　·　[计算方法](docs/计算方法与验证.md)　·　[版本发布](https://github.com/kangjiam/nest-studio-cad/releases)　·　[组件与许可](https://kangjiam.github.io/nest-studio-cad/legal/index.html)

## 运行演示

[![Nest Studio CAD 运行实录。二维六算法对比并应用方案，切换到一维查看切割明细，再到三维逐件装箱和比较方案](docs/images/demo.gif)](https://kangjiam.github.io/nest-studio-cad/?example=blades)

点击动图可打开同一份示例。动图经过加速，橙色边框标出点击位置。也可以单独查看[二维排样对比](docs/images/compare-sheet.png)、[一维下料图](docs/images/linear.png)和[三维装载对比](docs/images/comparison.png)。

## 从一份清单到一套方案

| [一维下料](使用说明.md#一维下料) | [二维排样](使用说明.md#二维排样) | [三维装载](使用说明.md#三维装载) |
| :--- | :--- | :--- |
| [![铝型材切割图](docs/images/linear.png)](docs/images/linear.png) | [![风机叶片排样工作台](docs/images/sheet.png)](docs/images/sheet.png) | [![设备配件装载图](docs/images/loading.png)](docs/images/loading.png) |
| **24 件型材要几根原料？** 输入库存、锯缝和两端预留，查看每根的切割顺序、刀数和余料。 | **56 件叶片能放进 2 米长的板吗？** 导入或手绘轮廓，设置幅宽、间距和允许转角，比较用料长度。 | **55 件配件能装进一箱吗？** 输入箱体内尺寸和载重，设置货物朝向、堆叠及优先级，逐步查看装载顺序。 |
| [5 根原料 · 利用率 95.47%](docs/examples/README.md#一维下料) | [用料 1,985.78 mm · 利用率 85.79%](docs/examples/README.md#二维排样) | [1 箱 · 597 kg · 利用率 82.29%](docs/examples/README.md#三维装载) |

一维按成品净长计算利用率，二维按零件净面积计算，三维按实际装入的体积计算。上表链接中有对应的输入、输出和复算步骤。

## 实际排样结果

下图由工作台使用 Sparrow 排出，每组限时 10 秒。点击图形可以放大，查看零件在凹口和边缘处的排列。要复算，请在 **二维排样 → 文件 → 打开示例** 中选择同名数据集。[查看输入、尺寸及利用率](docs/examples/README.md#更多轮廓)

<p align="center">
  <a href="docs/examples/layouts/trousers.svg"><img src="docs/examples/layouts/trousers.svg" width="88%" alt="trousers · 64 件 · 89.73%"></a>
</p>
<p align="center">
  <a href="docs/examples/layouts/albano.svg"><img src="docs/examples/layouts/albano.svg" width="51%" alt="albano · 24 件 · 87.04%"></a>
  <a href="docs/examples/layouts/shirts.svg"><img src="docs/examples/layouts/shirts.svg" width="39%" alt="shirts · 99 件 · 87.02%"></a>
</p>
<p align="center">
  <a href="docs/examples/layouts/marques.svg"><img src="docs/examples/layouts/marques.svg" width="26%" alt="marques · 24 件 · 87.60%"></a>
  <a href="docs/examples/layouts/swim.svg"><img src="docs/examples/layouts/swim.svg" width="35%" alt="swim · 48 件 · 74.08%"></a>
  <a href="docs/examples/layouts/gardeyn1.svg"><img src="docs/examples/layouts/gardeyn1.svg" width="29%" alt="gardeyn1 · 50 件 · 87.05%"></a>
</p>

## 运行方式

| 使用场景 | 启动方法 | 计算与保存 |
| --- | --- | --- |
| 想先试一份订单 | [在线打开 Nest Studio CAD](https://kangjiam.github.io/nest-studio-cad/) | 浏览器使用 Web Worker 和 WebAssembly 计算，关闭标签页会结束运算。 |
| Windows 10 / 11 x64，需要关掉网页后继续计算 | [一键下载源码 ZIP](https://github.com/kangjiam/nest-studio-cad/archive/refs/heads/main.zip)，完整解压，双击 `启动 Nest Studio.vbs` | Python 在本机启动后台进程。点右上角的 **本机任务** 查看进度、取回方案或保存项目。 |
| macOS、Linux 或只想使用浏览器引擎 | 解压同一份 ZIP，在项目目录运行 `python3 server.py --browser --open` | 使用本地网页和浏览器计算，需要 Python 3.9 或更高版本。 |

### Windows 本机启动

1. 下载后选择 **全部解压**，进入含有 `server.py` 的文件夹。请放在有写权限的本地目录。
2. 双击 **启动 Nest Studio.vbs**。如果 Windows 无法打开 VBS，双击 **local.cmd**。首次需联网，脚本优先使用 64 位 Python 3.13 或 3.12，没有合适版本时自动下载独立 Python，并在项目的 `.runtime` 目录配置和校验依赖。无需手动安装 Python、Node.js 或编译器。
3. 浏览器会打开 [本机工作台](http://127.0.0.1:5177/)。以后在原目录双击同一入口即可离线运行。关闭网页后，已提交的本机任务继续计算。双击 **停止 Nest Studio.vbs** 可停止本目录的服务和未结束的计算。

更新时先保存重要方案，再把新版解压到新目录。旧目录中的任务记录不会自动迁移。[查看端口、依赖与备份说明](docs/计算方法与验证.md#本机启动)

<details>
<summary>查看本机任务界面</summary>

![从本机任务查看三维六算法装载结果、保存项目和恢复方案](docs/images/local-jobs.png)

</details>

## 计算与实时预览

**一维下料** 支持多种原料长度和库存数量。先尽量完成订单，再按“用料总长最短”或“用料根数最少”选择切割组合。[试算两件横杆如何只切一刀](使用说明.md#试算一次末刀)

**二维排样** 和 **三维装载** 都可以在全屏两行三列的对比页同时运行六种算法。点击任一结果可以放大查看。

| [二维排样 · 比较用料长度](docs/images/compare-sheet.png) | [三维装载 · 比较件数和用箱数](docs/images/comparison.png) |
| :--- | :--- |
| [![二维六种算法的排放结果](docs/images/compare-sheet.png)](docs/images/compare-sheet.png) | [![三维六种算法的装箱结果](docs/images/comparison.png)](docs/images/comparison.png) |
| Sparrow、SVGnest、PackingSolver、deepnest-next、libnest2d、2D-Irregular-Packing-Algorithm | Nest Studio、PackingSolver Box、PackingSolver BoxStacks、LAFF、EB-AFIT、BRKGA |
| 对同一批零件比较材料利用率和用料长度。想保留全部结果，请先 **导出对比 ZIP**，再 **应用** 合格方案。 | 观察装入件数、体积利用率、用箱数和用时。可 **采用最佳方案**，查看未装原因和剩余空间，再拖动、吸附、锁定或局部重排。 |

**时限是每种算法可用的搜索时间上限。** 算法可能提前结束，也可能仍在计算但暂时没有找到更好的合格方案。运行记录只反映当次输入和设备条件。[查看指标公式、排序规则与算法差异](docs/计算方法与验证.md#如何选择计算方法)

## 输入与输出

| 模式 | 输入 | 可带走的结果 |
| --- | --- | --- |
| 一维下料 | 手动录入、粘贴表格、CSV、TSV、TXT | 下料单 JSON、切割清单 CSV、用料汇总 |
| 二维排样 | SVG、ASCII DXF、实例 JSON、手绘外轮廓和内孔 | 项目 ZIP、对比 ZIP、SVG、PDF、DXF、DWG |
| 三维装载 | 手动录入、粘贴表格、CSV、TSV、TXT、手绘底面并拉伸 | 装载单 JSON、按箱和位置列出的装载清单 CSV |

三个模式均提供[打印预览](docs/images/report.png)，可导出 PDF、Excel、Word、PNG、DXF 和 DWG。CAD 支持选择 2004、2007、2010、2013、2018 格式。[报表与图纸说明](使用说明.md#报表与图纸)

浏览器按访问地址分别保存数据。在线版和本机版之间迁移订单时，请先[导出项目再打开](使用说明.md#保存和迁移)。网页更新不会自动替换已经下载到本机的程序。

## 适用范围

二维使用固定幅宽的矩形材料，保留孔位，暂不在孔内排件。三维支持长方体和无孔轮廓拉伸体，同一单使用同规格容器。部分算法以外包轮廓或外接框搜索，结果不保证全局最优。加工前请复核比例、间距、割缝和刀路，装箱前请复核承压、重心、固定和搬运条件。

## 构建、测试与反馈

本仓库提供[编辑器源码](web/)、[本机求解与任务管理](native/)、[Python 本机服务](server.py)、[构建与测试脚本](scripts/)、[运行资源](static/)和[资源清单](release-manifest.json)。在干净的检出目录中准备好[构建环境](docs/计算方法与验证.md#从干净的检出目录验证构建)后，可用以下命令复核发布流程。

```sh
python3 scripts/build_site.py
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

[GitHub Actions](https://github.com/kangjiam/nest-studio-cad/actions/workflows/pages.yml) 核对网页资源并运行浏览器测试，检查通过后发布到 Pages。遇到问题先看[常见问题](使用说明.md#遇到问题时)，也可[提交问题](https://github.com/kangjiam/nest-studio-cad/issues)。请说明模式、输入条件、浏览器和复现步骤，公开附件前请移除客户及订单信息。

## 相关项目与许可

- 二维编辑器基于 Jeroen Gardeyn 的 [Sparrow Studio](https://github.com/JeroenGar/sparrow-studio) 开发。排样引擎和公开算例来自 [Sparrow](https://github.com/JeroenGar/sparrow)，可查阅[数据来源与许可](static/examples/NOTICE.txt)。
- 部署方式参考 [Cutting Lab](https://github.com/accopo/cutting-lab)。浏览器版 [PackingSolver](https://github.com/fontanf/packingsolver) 使用该项目提供的构建。
- 各组件的作者、许可文本和可替换模块源码见[第三方说明](THIRD_PARTY_NOTICES.md)。
