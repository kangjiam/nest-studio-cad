import { expect, it } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { DEFAULT_SETTINGS, newPart, SOLVER_REVISION, type Document, type Result } from '../src/model';
import { normalizeDocument } from '../src/geometry/normalize';
import { validate } from '../src/geometry/validate';
import { solverInput } from '../src/import/sparrow';
import { exportProjectArchive, projectArchiveText, zip } from '../src/export/zip';

const readU16 = (view: DataView, offset: number) => view.getUint16(offset, true);
const readU32 = (view: DataView, offset: number) => view.getUint32(offset, true);

function entries(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), decoder = new TextDecoder();
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= 0; offset--) if (readU32(view, offset) === 0x06054b50) { eocd = offset; break; }
  expect(eocd).toBeGreaterThanOrEqual(0);
  const count = readU16(view, eocd + 10), centralOffset = readU32(view, eocd + 16), result = new Map<string, Uint8Array>();
  let offset = centralOffset;
  for (let index = 0; index < count; index++) {
    expect(readU32(view, offset)).toBe(0x02014b50);
    const nameLength = readU16(view, offset + 28), extraLength = readU16(view, offset + 30), commentLength = readU16(view, offset + 32);
    const size = readU32(view, offset + 24), localOffset = readU32(view, offset + 42);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    expect(readU32(view, localOffset)).toBe(0x04034b50);
    const localNameLength = readU16(view, localOffset + 26), localExtraLength = readU16(view, localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    result.set(name, bytes.slice(start, start + size));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return result;
}

it('writes deterministic UTF-8 store archives with safe relative names', () => {
  const first = zip([{ name: 'hello.txt', data: 'hello' }, { name: 'bytes.bin', data: new Uint8Array([0, 255]) }]);
  const second = zip([{ name: 'hello.txt', data: 'hello' }, { name: 'bytes.bin', data: new Uint8Array([0, 255]) }]);
  expect([...first]).toEqual([...second]);
  expect([...entries(first).keys()]).toEqual(['hello.txt', 'bytes.bin']);
  expect(new TextDecoder().decode(entries(first).get('hello.txt'))).toBe('hello');
  expect([...entries(first).get('bytes.bin')!]).toEqual([0, 255]);
  expect(() => zip([{ name: '../escape', data: '' }])).toThrow('相对路径');
  expect(() => zip([{ name: 'one', data: '' }, { name: 'one', data: '' }])).toThrow('文件名不能重复');
});

function fixture(): { document: Document; result: Result } {
  const part = { ...newPart([[0, 0], [10, 0], [10, 10], [0, 10]]), id: 'holed', holes: [[[2, 2], [2, 4], [4, 4], [4, 2]] as [number, number][]] };
  const document = normalizeDocument({ name: 'Archive plate', parts: [part], settings: { ...DEFAULT_SETTINGS, materialWidthMm: 20 } });
  const result: Result = { documentRevision: 7, solverRevision: SOLVER_REVISION, seed: '42', elapsedSeconds: 1, usedLengthMm: 10,
    placements: [{ partId: 'holed', copyIndex: 0, xMm: 0, yMm: 0, angleDeg: 0 }],
    validation: { status: 'pending', overlapAreaMm2: 0, maxBoundaryViolationMm: 0, minClearanceMm: null, errors: [] } };
  result.validation = validate(document, result);
  return { document, result };
}

it('packages project, checked outputs, hole-preserving exports, and dense CLI input', () => {
  const { document, result } = fixture();
  const projectOnly = entries(exportProjectArchive(document, 7));
  expect([...projectOnly.keys()]).toEqual(['project.sparrow-project.json', 'cli.json', 'README.txt']);
  const complete = entries(exportProjectArchive(document, 7, result));
  expect([...complete.keys()]).toEqual(['project.sparrow-project.json', 'cli.json', 'README.txt', 'layout.svg', 'layout.dxf']);
  const project = JSON.parse(new TextDecoder().decode(complete.get('project.sparrow-project.json')));
  const instance = JSON.parse(new TextDecoder().decode(complete.get('cli.json')));
  expect(project.result.placements).toHaveLength(1);
  expect(instance.items).toMatchObject([{ id: 0, demand: 1, shape: { type: 'simple_polygon' } }]);
  const decoder = new TextDecoder();
  for (const archive of [projectOnly, complete]) {
    const readme = decoder.decode(archive.get('README.txt'));
    expect(readme.split('\n')[0]).toBe('Nest Studio 项目文件');
    expect(readme).toContain('忽略孔洞轮廓');
    expect(readme).not.toMatch(/sparrowstudio\.app/i);
  }
  const svg = decoder.decode(complete.get('layout.svg'));
  expect(svg).toContain('fill-rule="evenodd"');
  const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(xml.getElementsByTagName('title')[0].textContent).toBe('Archive plate — Nest Studio');
  expect(xml.getElementsByTagName('a')).toHaveLength(0);
  const credits = Array.from(xml.getElementsByTagName('text')).filter(node => node.textContent === '由 Nest Studio 排样');
  expect(credits).toHaveLength(1);
  expect(credits[0].getElementsByTagName('*')).toHaveLength(0);
  expect(svg).not.toMatch(/sparrowstudio\.app/i);
  const dxf = decoder.decode(complete.get('layout.dxf'));
  expect(dxf).toContain('\nHOLES\n');
  expect(dxf).toContain('\n8\nSPARROW_INFO\n');
  expect(dxf).toContain('\n1\nnested with Nest Studio\n');
  expect(dxf).not.toMatch(/sparrowstudio\.app/i);
});

it('filters zero-demand shape types before assigning CLI IDs', () => {
  const { document } = fixture();
  const zero = { ...document.parts[0], id: 'zero', quantity: 0 }, active = { ...document.parts[0], id: 'active', quantity: 2 };
  const input = JSON.parse(solverInput({ ...document, parts: [zero, active] }));
  expect(input.items.map((item: { id: number; demand: number }) => [item.id, item.demand])).toEqual([[0, 2]]);
});

it('reopens checked and empty projects, and rejects damaged or unrelated archives', () => {
  const { document, result } = fixture();
  expect(JSON.parse(projectArchiveText(exportProjectArchive(document, 7, result))).result.placements).toEqual(result.placements);
  const empty = { ...document, parts: [], placements: [] };
  const archive = exportProjectArchive(empty, 7);
  expect(JSON.parse(projectArchiveText(archive)).parts).toEqual([]);
  expect(entries(archive).has('cli.json')).toBe(false);
  const damaged = archive.slice();
  damaged[60] ^= 1;
  expect(() => projectArchiveText(damaged)).toThrow('ZIP 校验和不匹配');
  const invalid = '项目 ZIP 无效。请打开由 Nest Studio 保存的压缩包。';
  expect(() => projectArchiveText(archive.slice(0, -10))).toThrow(invalid);
  expect(() => projectArchiveText(zip([{ name: 'other.txt', data: '' }]))).toThrow('此 ZIP 中没有 Nest Studio 项目。');
  expect(() => projectArchiveText(new Uint8Array())).toThrow(invalid);
  // Mark the first central-directory entry as deflated instead of stored.
  const repacked = archive.slice(), view = new DataView(repacked.buffer);
  const directory = readU32(view, repacked.length - 22 + 16);
  expect(readU32(view, directory)).toBe(0x02014b50);
  view.setUint16(directory + 10, 8, true);
  expect(() => projectArchiveText(repacked)).toThrow('请打开 Nest Studio 保存的原始 ZIP，或解压后打开 project.sparrow-project.json。');
});
