# Nest Studio CAD · 一维下料、二维排样与三维装载

**[打开在线工作台](https://kangjiam.github.io/nest-studio-cad/)**　·　**[一键下载 Windows 本机版](https://kangjiam.github.io/nest-studio-cad/Nest-Studio-CAD.exe)**　·　[使用说明](使用说明.md)　·　[计算方法与验证](docs/计算方法与验证.md)　·　[组件与许可](https://kangjiam.github.io/nest-studio-cad/legal/index.html)

Nest Studio CAD 是面向型材切割、板材与面料裁剪、包装装箱的中文工作台。输入一批零件或货物，就能查看每根原料怎么切、整批图形要用多长的材料，或每件货物该放进哪一箱。图纸和计算任务都在当前设备处理。

| 一维下料 | 二维排样 | 三维装载 |
| :--- | :--- | :--- |
| [![铝型材下料图](docs/images/linear.png)](docs/images/linear.png) | [![风机叶片排样图](docs/images/sheet.png)](docs/images/sheet.png) | [![设备配件装载图](docs/images/loading.png)](docs/images/loading.png) |
| 输入原料长度、库存、锯缝和头尾预留，查看逐根切割位置、刀数和余料。 | 导入 SVG、ASCII DXF 或实例 JSON，也可以手绘异形轮廓和内孔。按幅宽、间距和允许转角安排零件。 | 设置容器内尺寸、箱数和载重。可绘制异形货物，指定方向和优先级，拖放、吸附、锁定后重新装载。 |

## 第一次使用

打开[风机叶片示例](https://kangjiam.github.io/nest-studio-cad/?example=blades)，右侧清单中有 5 种、共 56 件零件。保留 1,000 mm 幅宽和 3 mm 间距，点 **一键对比**。点击任一结果图可以放大，点 **应用** 把合格方案放回工作台。要带走本轮所有对比结果，请先点 **导出对比 ZIP**。

切换左上角的 **一维下料** 或 **三维装载** 可以试用另外两份示例。三个工作台分别保存自己的清单和参数。每个页面底部均有对应的使用指南。

## 计算与方案对比

- **一维下料** 支持多种库存长度和可用根数。程序先尽量完成订单，再按“用料总长最短”或“用料根数最少”选择组合。可逐根查看余料，判断能否留作下批使用。
- **二维排样** 可单独运行 Sparrow、SVGnest、PackingSolver、deepnest-next、libnest2d 或 2D-Irregular-Packing-Algorithm。对比时六种算法使用相同零件、参数和时限，按合格方案的用料长度排序。
- **三维装载** 可同时比较 Nest Studio、PackingSolver Box、PackingSolver BoxStacks、LAFF、EB-AFIT 和 BRKGA。对比页显示件数、体积利用率、用箱数和用时。可采用最佳方案，也可检查剩余空间、诊断未装原因，再做局部或全局重排。

| 二维排样对比 | 三维装载对比 |
| :--- | :--- |
| [![同一批风机叶片的六种排法](docs/images/compare-sheet.png)](docs/images/compare-sheet.png) | [![同一批设备配件的六种装法](docs/images/comparison.png)](docs/images/comparison.png) |

两种对比均采用全屏两行三列布局。**时限是每种算法最多可用的搜索时间**。算法可能提前完成，也可能继续计算但尚未找到更好的合格方案。截图记录一次示例运行，设备、约束和搜索过程都会影响结果。

## 下载到本机

**Windows 10 / 11 x64** 用户点击 [下载 Nest-Studio-CAD.exe](https://kangjiam.github.io/nest-studio-cad/Nest-Studio-CAD.exe) 或在线工作台右上角的“下载本机版”。文件约 20 MB，双击即可运行，无需解压或安装 Python、Node.js、Git。

浏览器自动打开 [本机工作台](http://127.0.0.1:5178/)。计算引擎、示例和报表组件都包含在程序中，断网也可以使用。使用期间可将控制窗口最小化。关闭标签页后点“打开工作台”可重新进入。退出前先保存项目，再点“退出本机版”。

程序未做数字签名。请从本项目下载，可核对 [SHA-256 校验值](https://kangjiam.github.io/nest-studio-cad/Nest-Studio-CAD.exe.sha256)。在线版发布成功后，下载链接会提供相应版本。已下载的文件不会自行更新，升级时先退出旧版，再下载新文件。

**macOS、Linux 或使用 Python 的 Windows 用户** 可[下载完整仓库 ZIP](https://github.com/kangjiam/nest-studio-cad/archive/refs/heads/main.zip)，解压后使用 Python 3.9 或更新版本启动。具体命令见[本机启动与构建说明](docs/计算方法与验证.md#本机启动)。

## 保存与输出

| 需要做什么 | 建议操作 |
| --- | --- |
| 下次继续修改，或在在线版与本机版间迁移 | 一维和三维保存项目 JSON，二维导出项目 ZIP。换电脑后从对应模式打开 |
| 核对生产和装箱明细 | 一维、三维导出 CSV，二维可下载 SVG、PDF、DXF 或 DWG 图纸 |
| 打印或交付整份报表 | 打开[打印预览](docs/images/report.png)，可导出 PDF、Excel、Word、PNG、DXF 或 DWG。CAD 支持 2004、2007、2010、2013、2018 版本 |

浏览器自动保存的数据与网址和浏览器配置关联。在线版和本机版各自保存，GitHub 发布更新不会同步个人订单或图纸。

## 适用范围

二维使用固定幅宽的矩形材料，保留孔位，暂不在孔内排件。三维支持长方体和无孔轮廓拉伸体。同一装载单使用同规格容器。部分算法使用外包轮廓或外接框，结果不保证全局最优。加工前复核比例、间距、割缝与刀路，装运前复核承压、重心、固定和搬运条件。

## 构建与来源

本仓库发布可直接运行的浏览器版本、单文件启动器源码、构建脚本和测试。GitHub Actions 校验资源清单，生成 Windows 程序，通过浏览器测试后发布到 GitHub Pages。可查看[最近一次构建](https://github.com/kangjiam/nest-studio-cad/actions/workflows/pages.yml)、[资源清单](release-manifest.json)和[验证方法](docs/计算方法与验证.md)。

二维编辑器基于 Jeroen Gardeyn 的 [Sparrow Studio](https://github.com/JeroenGar/sparrow-studio) 开发。部署方式参考 [Cutting Lab](https://github.com/accopo/cutting-lab)，浏览器中的 [PackingSolver](https://github.com/fontanf/packingsolver) 使用该项目提供的构建。组件来源、许可和可替换模块源码见[第三方说明](https://kangjiam.github.io/nest-studio-cad/legal/index.html)，公开样例来源见[数据声明](static/examples/NOTICE.txt)。
