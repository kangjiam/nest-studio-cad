# Nest Studio CAD 示例与试算记录

[返回首页](../../README.md) · [在线工作台](https://kangjiam.github.io/nest-studio-cad/) · [使用说明](../../使用说明.md) · [下载整套示例](https://github.com/kangjiam/nest-studio-cad/releases/download/v1.0.0/Nest-Studio-CAD-Examples.zip)

想直接看方案，请打开相应的项目 JSON。想重算，请先保存当前工作，再打开示例并点击对应模式的计算按钮。示例包要先解压。三个模式的项目格式各不相同，请在左上角切换到对应模式后再打开文件。

| 任务 | 可编辑的项目 | 对照结果 |
| --- | --- | --- |
| 切割铝型材框架 | [下料单](jobs/linear.json) | [逐根切割清单](jobs/linear.csv) · [下料图](../images/linear.png) |
| 在固定幅宽内排放 56 件风机零件 | [原始项目](../../static/cad-blades.sparrow-project.json) · [在线打开](https://kangjiam.github.io/nest-studio-cad/?example=blades) | [六算法汇总](blades/排样对比.csv) · [最短方案](blades/sparrow.sparrow-project.json) |
| 把设备配件装进一个货箱 | [装载单](jobs/loading.json) | [逐件装载清单](jobs/loading.csv) · [装载图](../images/loading.png) |

## 一维下料

在 **一维下料** 中打开 `jobs/linear.json`。原料长 6,000 mm，锯缝宽 3 mm，每根料头和料尾各留 10 mm。点 **切割明细** 查看每段的起点、终点及随后锯缝。

本次 24 件成品共用 5 根原料，净长利用率为 **95.47%**。把总长拆开就能检查是否漏算了锯缝或预留。

| 成品净长 | 24 刀锯缝 | 5 根两端预留 | 余料 | 原料合计 |
| ---: | ---: | ---: | ---: | ---: |
| 28,640 mm | 72 mm | 100 mm | 1,188 mm | 30,000 mm |

[再试一组只需切一刀的横杆](linear.csv)。用 **导入零件** 替换清单，保留 1 根 1,000 mm 原料，锯缝 2 mm，取消两端预留。两段各 499 mm，末端正好用尽，实际只需切一刀。

## 二维排样

[打开风机叶片组件](https://kangjiam.github.io/nest-studio-cad/?example=blades)，保留 5 种零件、共 56 件。材料幅宽 1,000 mm，零件间距与四边留量均为 3 mm。点 **一键对比**，每种算法限时 10 秒。下表与首页动图来自同一轮运行，随机种子为 42。

[![六种算法并行排放同一批风机叶片](../images/compare-sheet.png)](../images/compare-sheet.png)

| 本轮排名 | 算法 | 用料长度 | 材料利用率 | 用时 | 文件 |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | Sparrow | 1,985.78 mm | 85.79% | 10.00 s | [项目](blades/sparrow.sparrow-project.json) · [SVG](blades/sparrow.svg) |
| 2 | PackingSolver | 2,248.51 mm | 75.77% | 10.00 s | [项目](blades/packingsolver.sparrow-project.json) · [SVG](blades/packingsolver.svg) |
| 3 | 2D-Irregular-Packing-Algorithm | 2,457.00 mm | 69.34% | 10.00 s | [项目](blades/irregular.sparrow-project.json) · [SVG](blades/irregular.svg) |
| 4 | SVGnest | 2,559.31 mm | 66.56% | 10.00 s | [项目](blades/svgnest.sparrow-project.json) · [SVG](blades/svgnest.svg) |
| 5 | deepnest-next | 2,599.86 mm | 65.53% | 10.00 s | [项目](blades/deepnest-next.sparrow-project.json) · [SVG](blades/deepnest-next.svg) |
| 6 | libnest2d | 2,785.22 mm | 61.17% | 4.32 s | [项目](blades/libnest2d.sparrow-project.json) · [SVG](blades/libnest2d.svg) |

**如何读这组结果**　如果有一张 2,000 × 1,000 mm 的板，只有本轮第一种方案的用料长度在 2,000 mm 内，比板长短约 14.22 mm。其余方案通过了固定幅宽下的几何校验，但用料都超过 2,000 mm。排样前还应单独核对机床需要的夹持余量和割缝补偿。

- 要查看已完成的方案，下载表中的项目，在 **二维排样 → 打开项目** 中选择 `.sparrow-project.json`。SVG 可用来放大检查轮廓与孔位。
- 要导出自己的这一轮结果，请先点 **导出对比 ZIP**，再点 **应用**。可对照本次的[中文汇总](blades/排样对比.csv) 和 [英文汇总](blades/summary.csv)查看每个引擎的状态、版本和首次找到该方案的时间。
- 不同引擎对轮廓、转角和种子的处理会影响结果。时限是上限，提前结束的算法保留已有合格方案。换一台设备或重新运行时，结果可能变化。

## 更多轮廓

在 **二维排样 → 文件 → 打开示例** 中选择下列名称，点 **打开示例**，选择 Sparrow，将 **停止条件** 设为 **最多 10 秒**，再点 **开始排样**。搜索结束后可下载 SVG，和本次记录对照。

| 数据集 | 件数 | 材料幅宽 | 用料长度 | 利用率 | 图纸 |
| --- | ---: | ---: | ---: | ---: | --- |
| [albano](../../static/examples/albano.json) | 24 | 364.86 mm | 744.72 mm | 87.04% | [查看 SVG](layouts/albano.svg) |
| [shirts](../../static/examples/shirts.json) | 99 | 1,109.40 mm | 1,721.03 mm | 87.02% | [查看 SVG](layouts/shirts.svg) |
| [trousers](../../static/examples/trousers.json) | 64 | 976.13 mm | 2,999.32 mm | 89.73% | [查看 SVG](layouts/trousers.svg) |
| [marques](../../static/examples/marques.json) | 24 | 578.67 mm | 439.35 mm | 87.60% | [查看 SVG](layouts/marques.svg) |
| [swim](../../static/examples/swim.json) | 48 | 753.61 mm | 782.35 mm | 74.08% | [查看 SVG](layouts/swim.svg) |
| [gardeyn1](../../static/examples/gardeyn1.json) | 50 | 1,286.48 mm | 1,078.86 mm | 87.05% | [查看 SVG](layouts/gardeyn1.svg) |

示例选择器对同一数据集的零件和幅宽等比例缩放，让各类零件净面积的中位数为 10,000 mm²。直接导入原始 JSON 时，绝对尺寸可能不同。表中的毫米数来自示例选择器，不能直接当作原数据单位下的结果。其余算例见[数据目录](../../static/examples/catalog.json)和[来源及许可](../../static/examples/NOTICE.txt)。

## 三维装载

在 **三维装载** 中打开 `jobs/loading.json`。这份装载单含 5 种货物、共 55 件。货箱内尺寸为 2,400 × 1,200 × 1,400 mm，最大载重 1,200 kg。用 **装载步骤** 逐件查看，或切换到 **俯视、正视、侧视** 核对摆放。

本次用 1 箱装完 55 件，总重 597 kg，剩余载重 603 kg。货物体积 3.318 m³ 除以箱内容积 4.032 m³，得到 **82.29%** 的体积利用率。尚余 0.714 m³，这部分空间可能分散在多个位置。

[![六种装载方案的件数、利用率、用箱数和用时](../images/comparison.png)](../images/comparison.png)

这次对比中，LAFF、Nest Studio 和 BRKGA 均用一箱装完了 55 件，装载高度决定了进一步排名。[查看排序规则](../计算方法与验证.md#三维装载)。

[再试一组受载重限制的货物](loading.csv)。导入并替换清单，容器内尺寸均设为 1,000 mm，限重 60 kg。每件货物重 10 kg，即使空间能放 8 件，1 箱也只能装 6 件。把可用数量改为 2 箱，再计算即可装完。

[返回首页](../../README.md) · [打印与导出](../../使用说明.md#报表与图纸) · [查看部署和构建流程](../计算方法与验证.md#仓库结构与发布)
