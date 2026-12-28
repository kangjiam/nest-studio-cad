import type {Diagnostics} from '../workers/useSolver';
import {localRequest} from '../algorithms';
import type {ZipEntry} from '../zip';
import wrapper from '../../wasm/src/lib.rs?raw';
import manifest from '../../wasm/Cargo.toml?raw';
import buildScript from '../../scripts/build-wasm.mjs?raw';
import lockfile from '../../wasm/Cargo.lock?raw';

export function reproductionFiles(diagnostics:Diagnostics|undefined):ZipEntry[] {
  const job=diagnostics?.runDocument;
  if(job?.settings.algorithm && job.settings.algorithm!=='sparrow' && diagnostics) {
    return [
      {name:'reproduction/README.txt',data:
        'Studio 本机引擎为 '+job.settings.algorithm+'\n构建版本为 '+diagnostics.solverRevision+
        '\n输入文件保存本机排样请求，单位为 mm。排样时按零件的整个外轮廓预留空间。自动模式的时限为 30 秒。Studio 按项目中的原始几何信息复核结果。\n'},
      {name:'reproduction/input.json',data:JSON.stringify(localRequest(job,diagnostics.seed),null,2)},
    ];
  }
  const attempts=diagnostics?.attempts??[];
  return [
    {name:'reproduction/README.txt',data:`这些文件记录运行时传给求解器的参数。之后对项目的编辑不会改变记录。
${attempts.length?'每次尝试都记录了 Sparrow 的原始输入、随机种子、接口参数和实际采用的 Rust 配置。':'本次会话尚未记录求解器调用。打开项目时不会恢复之前的运行历史。'}
请使用 Cargo.toml 和 Cargo.lock 指定的 Sparrow 版本及依赖，并配合随附的 Studio 接口源码。
Sparrow 原生命令行工具只提供部分 Studio 设置，仅传入 input.json 无法复现相同的运行配置。

导入器使用 Sparrow 默认的多边形简化和狭窄凹陷处理参数，并应用项目指定的间距。
随机种子采用十进制 u64，通过 Xoshiro256PlusPlus::seed_from_u64 初始化。读取 JSON 时请保留字符串类型，避免精度损失。
通常情况下，optimize 使用探索和压缩阶段的配置，从无初始方案的状态开始搜索。
“跳至压缩阶段”通过终止信号结束探索，optimize 会沿用当前状态和随机数生成器进入压缩阶段。此操作需要共享内存，无需重启求解器。
自动模式忽略各阶段的时限。定时模式按各阶段分配的时间运行。手动停止会立即终止工作线程。diagnostics.json 记录运行用时、阶段变化和停止原因。

求解器输入仅包含外轮廓。原始孔洞和各件的标识对应关系保存在 diagnostics.json 的 runDocument 项目数据中。
本压缩包可还原输入和配置。WASM、原生程序、CPU 与 SIMD 实现的差异，以及线程调度、运行时限和手动停止或跳转的时机，都可能使复现结果略有不同。
`},
    ...attempts.flatMap((attempt,index)=>{
      const {input,configuration,...request}=attempt;
      const prefix=`reproduction/attempt-${index+1}/`;
      return [
        {name:prefix+'input.json',data:input},
        {name:prefix+'request.json',data:JSON.stringify(request,null,2)},
        {name:prefix+'effective-config.txt',data:configuration??'运行结束前未能确定实际配置。'},
      ];
    }),
    {name:'reproduction/studio-wrapper.rs',data:wrapper},
    {name:'reproduction/Cargo.toml',data:manifest},
    {name:'reproduction/Cargo.lock',data:lockfile},
    {name:'reproduction/build-wasm.mjs',data:buildScript},
  ];
}
