import type {Part} from '../model';

// Translate errors at the worker boundary.
const messages: Record<string,string> = {
  'Invalid duration or oversized input':'排样时限无效或输入文件过大。',
  'Invalid strip dimensions or demand':'材料尺寸或零件需求数量无效。',
  'Invalid solver preset':'求解器预设无效。',
  'Unknown local algorithm.':'无法识别本机排样算法。',
  'Invalid strip width or clearance.':'材料幅宽或零件间距无效。',
  'Material width must exceed the two edge allowances.':'材料幅宽必须大于两侧留边之和。',
  'Invalid stop condition.':'停止条件无效。',
  'Invalid seed.':'随机种子无效。',
  'Invalid part count.':'零件种类数量无效。',
  'Invalid quantity or outline.':'零件数量或轮廓无效。',
  'Too many copies or vertices.':'零件数量或顶点总数超过上限。',
  'Invalid point.':'顶点坐标无效。',
  'Choose 1–3600 finite angles per part.':'每种零件可设置 1 至 3,600 个角度，且角度必须为有限数。',
  'Unknown rotation rule.':'无法识别旋转规则。',
  'Unexpected engine output length.':'求解器返回的数据长度异常。',
  'Invalid engine response.':'求解器返回的数据无效。',
  'The local engine stopped unexpectedly. Check the drawing or reduce its complexity.':
    '本机求解器意外停止，请检查或简化图纸。',
  'Request too large.':'排样请求过大，请减少零件或顶点数量。',
  'This run is already active or Studio is closing.':'该任务已在运行，或 Studio 正在关闭。',
  'Run cancelled before startup.':'任务已在启动前取消。',
  'Another run is still finishing. Try again in a moment.':'上一个排样任务尚未结束，请稍后重试。',
  'Search time limit reached before a complete layout was found.':'时限内未找到完整排样方案。',
  'Unknown SVG/Deepnest engine.':'无法识别 SVGnest 或 deepnest-next 求解器。',
  'Invalid material width or spacing.':'材料幅宽或零件间距无效。',
  'Expected 1–500 copies.':'零件总数必须为 1 至 500 件。',
  'Invalid part contour.':'零件轮廓无效。',
  'Invalid part coordinates.':'零件坐标无效。',
  'Too many vertices.':'顶点数量超过上限。',
  'Invalid part size.':'零件尺寸无效。',
  'Geometry libraries failed to load.':'无法加载几何计算库。',
  'Unexpected reflection or part identifier.':'求解器返回了镜像翻转或未知的零件标识。',
  'No complete layout. Check the material width, rotation rules or time limit.':
    '未找到完整排样方案，请检查材料幅宽、旋转规则或排样时限。',
  'The part is too small or degenerate for libnest2d.':'零件过小或轮廓退化，libnest2d 无法处理。',
  'No active parts supplied to libnest2d.':'没有可供 libnest2d 排样的零件。',
  'libnest2d timed out before placing all copies. Increase the time limit.':'时限内未能放置全部零件，请延长时限。',
  'libnest2d returned a forbidden rotation.':'排样方案中存在不允许的旋转角度。',
  'libnest2d returned a layout wider than the material.':'排样方案超出材料幅宽。',
  'libnest2d requires more than the Studio limit of 100000 mm.':'用料长度超过 Studio 的 100,000 mm 上限。',
  "A contour is too small at this solver's precision.":'轮廓太小，超出当前求解器的计算精度。',
  'Could not construct a no-fit polygon for these shapes.':'无法为这些零件生成临界多边形（NFP）。',
  'Time limit reached while evaluating allowed angles.':'检查允许角度时达到排样时限。',
  'Time limit reached while evaluating free rotation.':'检查自由旋转角度时达到排样时限。',
  'Invalid material settings.':'材料设置无效。',
  'Expected 1-500 demanded copies.':'零件总数必须为 1 至 500 件。',
  '2D-Irregular-Packing-Algorithm could not finish a layout within the length and time limits.':
    '未能在用料长度上限和排样时限内找到完整排样方案。',
  'Invalid input to 2D-Irregular-Packing-Algorithm.':'此算法的输入数据无效。',
  'Failed to fetch':'无法加载求解器资源，请检查网络连接并刷新页面。',
  'unreachable':'求解器意外中断，请检查材料设置和零件轮廓。',
};

export function engineMessage(error:unknown, parts:Part[] = []):string {
  const text = error instanceof Error ? error.message : String(error);
  if (Object.hasOwn(messages,text)) return messages[text];
  const readError = 'Could not read engine output: ';
  if (text.startsWith(readError)) {
    const reason = text.slice(readError.length);
    return '无法读取求解器输出。' + (Object.hasOwn(messages,reason) ? messages[reason] : reason);
  }
  // Local engines number only active part types, starting from zero.
  const part = text.match(/^(?:No valid initial placement could be constructed for item |libnest2d could not place part |Part )(\d+)(?:\.| cannot fit| is wider than the material)/);
  if (part) {
    const name = parts.filter(p=>p.quantity>0)[Number(part[1])]?.name ?? '零件 ' + part[1];
    return `无法放置“${name}”。请检查零件尺寸、允许角度、材料幅宽和零件间距。`;
  }
  if (/^No complete layout found for (svgnest|deepnest-next)\./.test(text))
    return '未找到完整排样方案，请检查材料幅宽、旋转规则或排样时限。';
  if (/^Failed to fetch dynamically imported module/.test(text)) return messages['Failed to fetch'];
  return /[\u3400-\u9fff]/.test(text) ? text : '求解失败。' + text;
}
