# Nest Studio CAD

## [点击打开 Nest Studio 在线工作台](https://kangjiam.github.io/nest-studio-cad/)

一维下料、二维不规则排样和三维装载都可以直接在浏览器里运行。无需安装桌面程序，也无需登录 GitHub。

初次体验可以保留自带的零件，点击「开始排样」或「一键对比」。如果想先查看已排好的图纸，可以[直接打开风机叶片示例](https://kangjiam.github.io/nest-studio-cad/?example=blades)。

| 工作模式 | 可以做什么 |
| --- | --- |
| 一维下料 | 导入或填写切割清单，设置原料、锯缝和库存，查看每根材料的切割顺序、余料与利用率 |
| 二维排样 | 导入 SVG、DXF 和实例 JSON，也可以用鼠标绘制零件。对比六种算法的排样图、材料利用率和用料长度 |
| 三维装载 | 建立箱体和货物，绘制异形底面，旋转、拖放、锁定和重排货物。对比六种算法的装载效果并采用选定方案 |

每个工作台底部都有使用指南。打印预览支持 PDF、Excel、Word、图片、DXF 和 DWG。PDF 按 A4 页面图像生成。CAD 图纸支持 AutoCAD 2004、2007、2010、2013 和 2018 的文件版本。

### 运行与保存

- 推荐使用新版桌面 Chrome 或 Edge，在独立标签页直接打开网页。首次访问可能自动刷新一次，以便启用计算线程。引擎和 DWG 转换模块按需下载。
- 工作台在当前设备处理图纸和计算任务。浏览器自动保存与设备、浏览器配置和网址绑定。换设备或清除站点数据前，请在「文件」菜单导出项目备份。
- 如果提示共享内存不可用，请确认浏览器允许本站运行 Service Worker，直接打开上方 HTTPS 网址并刷新。请勿直接双击 HTML 文件。
- 结果受形状、旋转约束、算法和设备性能影响。部分算法使用保守外包，方案不保证全局最优。实际生产或装运前请复核尺寸、加工工艺与现场装载条件。

### 发布与检查

本仓库提供可直接部署的浏览器发行版。`static/` 只包含公共网页、示例、计算引擎与许可文件。`release-manifest.json` 记录各文件大小和 SHA-256，`scripts/build_site.py` 核对清单、资源链接和 WebAssembly 文件后组装 `dist/`。

[Pages 工作流](.github/workflows/pages.yml) 在 `main` 更新或手动运行时启动。它用独立的 Chrome 会话检查三个模式和两组六算法对比，检查通过后将 `dist/` 发布到 GitHub Pages。可在 [Actions](https://github.com/kangjiam/nest-studio-cad/actions/workflows/pages.yml) 查看结果。部署所用的 Node.js 和 Python 仅用于检查，访问者无需安装。

若要在其他仓库部署，请将 Pages 的发布来源设置为 GitHub Actions，保留完整的静态目录、文件清单及工作流，修改首页指向的地址。可参考 [GitHub Pages 官方文档](https://docs.github.com/zh/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

### 开源组件

编辑器基于 Jeroen Gardeyn 的 [Sparrow Studio](https://github.com/JeroenGar/sparrow-studio) 开发。部署流程参考 [Cutting Lab](https://github.com/accopo/cutting-lab)。浏览器版 PackingSolver 来自该项目的固定构建。请保留[组件来源、许可和可替换模块源码](https://kangjiam.github.io/nest-studio-cad/legal/index.html)及[样例数据声明](static/examples/NOTICE.txt)。
