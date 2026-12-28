import type { Document, Result } from '../model';
import { solverInput } from '../import/sparrow';
import { exportProject } from '../import/project';
import { exportSVG } from './svg';
import { STUDIO_NAME } from '../labels';

import {zip,type ZipEntry} from '../zip';
export {zip,projectArchiveText} from '../zip';

const ARCHIVE_README = `${STUDIO_NAME} 项目文件

在 Studio 的项目菜单中选择“打开项目”，即可加载此 ZIP 压缩包。也可以解压后打开 project.sparrow-project.json，继续编辑项目。项目文件保留孔洞轮廓。

如果已有通过复核的排样方案，压缩包内还会提供 layout.svg 和 layout.dxf。两种格式均保留孔洞。

cli.json 供 Sparrow 命令行求解器使用。项目中没有需要排样的零件时，压缩包会省略该文件。
命令行导入器按 simple_polygon 读取零件，只处理外轮廓，忽略孔洞轮廓。要保留孔洞，请使用 Studio 项目文件，或查看已通过复核的 SVG、DXF 文件。
`;

/** Package the editable project, CLI input, and optional checked-result exports. */
export function exportProjectArchive(document: Document, revision: number, result?: Result): Uint8Array {
  const entries: ZipEntry[] = [
    { name: 'project.sparrow-project.json', data: exportProject(document, revision, result) },
    ...(document.parts.some(part => part.quantity > 0) ? [{ name: 'cli.json', data: solverInput(document) }] : []),
    { name: 'README.txt', data: ARCHIVE_README },
  ];
  if (result) {
    const bundle = exportSVG(document, result);
    entries.push({ name: 'layout.svg', data: bundle.svg }, { name: 'layout.dxf', data: bundle.dxf });
  }
  const archive = zip(entries);
  if (archive.byteLength > 25 * 1024 * 1024) throw Error('项目压缩包超过 25 MiB，请精简项目后再保存。');
  return archive;
}
