import {algorithms} from '../algorithms';
import {STUDIO_NAME} from '../labels';
import {exportSVG} from '../export/svg';
import {exportProject} from '../import/project';
import {zip, type ZipEntry} from '../zip';
import {areaOf, efficiency, eligible, job, rankOf, rankRows, type Batch, type Row} from './model';

const headings = [
  'Engine','Status','Limit (s)','Elapsed (s)','Utilization (%)','Length (mm)',
  'Rank','Seed','Copies','Material width (mm)','Clearance (mm)','Net area (mm²)',
  'Best found (s)','Solver revision','Project file','SVG file','Notes',
];
// Keep summary.csv stable for automated readers of previous exports.
const chineseHeadings = [
  '算法','状态','时限（秒）','实际用时（秒）','材料利用率（%）','用料长度（mm）',
  '排名','随机种子','件数','材料幅宽（mm）','间距（mm）','净面积（mm²）',
  '找到最佳方案的用时（秒）','求解器版本','项目文件','SVG 文件','备注',
];
const statusText: Record<Row['status'],string> = {
  waiting:'等待',running:'排样中',checking:'校验中',complete:'已完成',limit:'达到时限',
  failed:'运行失败',stopped:'已停止并保留方案',cancelled:'已停止且无合格方案',skipped:'已跳过',
};

function csvCell(value: string | number): string {
  if (typeof value === 'number') return String(value);
  // A solver message may contain user-supplied text. Keep it on one line and
  // prevent spreadsheet programs from interpreting it as a formula.
  const text = value.replace(/[\r\n\t]+/g, ' ').replace(/^\s*[=+@-]/, match => "'"+match);
  return /[",]/.test(text) ? '"' + text.replaceAll('"','""') + '"' : text;
}

export function comparisonArchive(batch: Batch, rows: Row[]): Uint8Array {
  const {doc, seconds, seed, revision} = batch;
  const {materialWidthMm: width, clearanceMm: clearance, solverPreset} = doc.settings;
  const copies = doc.parts.reduce((sum, part) => sum + part.quantity, 0);
  const area = areaOf(doc);
  const ranked = rankRows(rows);
  const files: ZipEntry[] = [];
  const lines = [headings.join(',')];
  const chineseLines = [chineseHeadings.join(',')];
  const summary: string[] = [];

  for (const row of rows) {
    const {engine, status, elapsed} = row;
    const name = algorithms[engine];
    const result = eligible(row) ? row.result : undefined;
    const rank = rankOf(row, ranked);
    const utilization = result ? efficiency(area, width, result).toFixed(6) : '';
    const length = result?.usedLengthMm.toFixed(6) ?? '';
    const notes = row.reason ? [row.reason] : [];
    let projectFile = '', svgFile = '';
    if (result) {
      if (result.seed !== seed || result.documentRevision !== revision)
        throw Error(`${name} 的排样结果不属于本次对比。`);
      const project = {...job(batch, engine), placements: result.placements};
      projectFile = engine + '.sparrow-project.json';
      files.push({name: projectFile, data: exportProject(project, revision, result)});
      // A preview failure must not discard this or any other editable project.
      try {
        const {svg} = exportSVG(project, result);
        svgFile = engine + '.svg';
        files.push({name: svgFile, data: svg});
      } catch (error) {
        notes.push(`SVG 未能生成，工程文件已保留。${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const metrics = [
      seconds, elapsed.toFixed(6), utilization, length, rank || '', seed, copies,
      width, clearance, area.toFixed(6), result?.elapsedSeconds.toFixed(6) ?? '',
      result?.solverRevision ?? '', projectFile, svgFile, notes.join(' '),
    ];
    lines.push([name,status,...metrics].map(csvCell).join(','));
    chineseLines.push([name,statusText[status],...metrics].map(csvCell).join(','));
    summary.push([
      name, statusText[status], `${elapsed.toFixed(3)} 秒`,
      ...(result ? [`第 ${rank} 名`, `${length} mm`, `${utilization}%`] : ['未计入排名']),
      ...notes,
    ].join('  ·  '));
  }

  const readme = [
    `${STUDIO_NAME} 排样对比`, '',
    `项目「${doc.name}」  ·  版本 ${revision}  ·  ${copies} 件`,
    `材料幅宽 ${width} mm，零件间距与四边留量均为 ${clearance} mm。零件总净面积为 ${area.toFixed(6)} mm²。`,
    `各引擎使用同一组零件、数量和旋转限制，每个引擎限时 ${seconds} 秒，共用种子 ${seed}。`,
    `Sparrow 的搜索预设为${solverPreset==='fast'?'快速':'标准'}，线程设置为${batch.threads ?? '自动'}。各引擎使用种子的方式可能不同。`, '',
    '本次结果', ...summary, '',
    '如何读表',
    '请打开“排样对比.csv”查看运行状态、指标和文件名。summary.csv 保留原有字段，供程序读取。',
    '六种算法同时启动，共用时限。实际用时从本轮统一起点计到各引擎结束、停止或达到时限，包含初始化，不含结束后的几何复核和导出。',
    '找到最佳方案的用时从启动计到收到所保留的方案。相同的种子和时限仍可能因硬件、线程和调度差异产生不同结果。',
    '利用率等于零件总净面积除以幅宽和用料长度的乘积。净面积按各零件外轮廓面积扣除孔面积，再乘以件数求和。孔内不放置其他零件。',
    '仅通过复核的完整方案参加排名。按用料长度从短到长排名，长度差不超过 0.000001 mm 的方案视为并列。',
    '手动停止时会保留已通过校验的最佳方案。缺少有效方案时，利用率、长度和排名留空。', '',
    '解压后，在工作台的项目菜单选择“打开项目”，打开对应的 .sparrow-project.json 文件继续编辑。SVG 用于查看排样图。',
  ];
  return zip([
    {name:'排样对比.csv', data:'\uFEFF' + chineseLines.join('\r\n') + '\r\n'},
    {name:'summary.csv', data:'\uFEFF' + lines.join('\r\n') + '\r\n'},
    {name:'README.txt', data:readme.join('\r\n') + '\r\n'},
    ...files,
  ]);
}
