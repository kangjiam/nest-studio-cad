# 第三方组件与源码

Nest Studio CAD 基于 Sparrow Studio 的网页编辑器开发。以下许可适用于各自的上游组件。

| 组件 | 版本及用途 | 随附许可与源码 |
| --- | --- | --- |
| [Sparrow Studio](https://github.com/JeroenGar/sparrow-studio/tree/c0bb9e8671defc5c25a02feb91789601a08f2e75/web) | Jeroen Gardeyn，2026。以 web 版编辑器为基础，增加算法选择、进程通信、几何复核、恢复与测试 | [MIT](licenses/editor-MIT.txt)，前端及桥接源码在 web 目录 |
| [Sparrow](https://github.com/JeroenGar/sparrow/tree/7f0e10f946f70a86138d3938548a13ee46464f39) | 复用原版四套 WASM 构建 | [MIT](licenses/sparrow-MIT.txt)，[npm、Rust 及依赖声明](web/public/THIRD_PARTY_NOTICES.txt)，[样例来源](web/public/examples/NOTICE.txt) |
| jagua-rs 0.8.3 | 未修改的上游 Rust 几何库 | [MPL 2.0](licenses/MPL-2.0.txt)，[对应源码](licenses/jagua-rs-0.8.3-source.zip) |
| @tarikjabiri/dxf 2.9.0 和 d3-path 3.1.0 | 前端依赖，补充上游清单 | [MIT 和 ISC 文本](web/public/ADDITIONAL_NOTICES.txt) |
| [ACadSharp](https://github.com/DomCR/ACadSharp) 与 .NET | 在浏览器执行 DWG 转换和回读校验 | [组件说明](static/legal/cad-MIT.txt)、[.NET 许可](static/legal/dotnet-LICENSE.txt)、[.NET 第三方声明](static/legal/dotnet-NOTICES.txt)、[转换源码](dwgweb/ReportDwg.cs) |
| [SVGnest](https://github.com/Jack000/SVGnest/tree/1248dc21efd3f90d1aa52ba5785e27e5217ed2c9) 和 [deepnest-next](https://github.com/deepnest-next/deepnest/tree/6cbe75fdfa5c828c249bf9d2bd182cb7b402ac55) | 适配放置核心与逐件角度，两者使用 SVGnest 遗传搜索 | [来源、修改和许可](static/legal/svgdeep.zip)、[求解接口](web/src/browser/genetic.js) |
| [PackingSolver](https://github.com/fontanf/packingsolver/tree/649fd65233ee93f50b69871f197779ace46db9f5) | Florian Fontan，2020。浏览器资源来自 [Cutting Lab 的固定构建](https://github.com/accopo/cutting-lab/tree/5d290641b0270e255afb4d5d95ced61be5cef03f/static/vendor/packingsolver) | [MIT](engines/packingsolver/LICENSE)、[依赖与许可](static/legal/packing-licenses.zip) |
| [libnest2d](https://github.com/tamasmeszaros/libnest2d) | 浏览器使用可替换的独立模块，本机使用 python-libnest2d 绑定 | [LGPL 3](static/legal/libnest2d-LGPL.txt)、[浏览器模块源码](static/legal/libnest2d-source.zip)、[替换说明](static/legal/index.html) |
| [2D-Irregular-Packing-Algorithm](https://github.com/seanys/2D-Irregular-Packing-Algorithm/tree/a2b9494be9b811e56dce5058fe29ff2a134e8403) | Sean Yang 和 Prinway，2021。适配 BottomLeftFill 和 NFPAssistant，本机使用 pyclipper 进行整数几何计算 | [MIT](native/irregular/LICENSE)、[Clipper 许可](native/irregular/CLIPPER-LICENSE.txt)、[浏览器模块源码](static/legal/irregular-source.zip) |

## 首次启动时下载的组件

源码 ZIP 不包含 Python 解释器或本机 Python 二进制依赖。Windows 启动脚本按需获取 [CPython 嵌入式发行版](https://www.python.org/downloads/windows/)及下列包。文件来源、版本和 SHA-256 见 [runtime-lock.json](runtime-lock.json)。各项目保留各自的版权、许可和源码说明。

- [spyrrow 0.10.0](https://pypi.org/project/spyrrow/0.10.0/) 和 [PackingSolver 0.1.1521](https://pypi.org/project/packingsolver/0.1.1521/) 提供 Rust 和 C++ 求解器接口。
- [python-libnest2d 0.1.3](https://pypi.org/project/python-libnest2d/0.1.3/) 和 [pyclipper 1.4.0](https://pypi.org/project/pyclipper/1.4.0/) 用于排样与几何计算。
- [MiniRacer 0.14.1](https://pypi.org/project/mini-racer/0.14.1/) 和 [QuickJS-NG 0.18.0.2](https://pypi.org/project/quickjs-ng/0.18.0.2/) 在本机进程中运行与编辑器共用的代码。

更多依赖见[浏览器组件和许可](static/legal/index.html)、[前端与 Rust 依赖声明](static/THIRD_PARTY_NOTICES.txt)和[原始算例说明](static/examples/NOTICE.txt)。
