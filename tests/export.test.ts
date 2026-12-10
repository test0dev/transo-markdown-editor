import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { exportMarkdown, listExporters } from '../src/host/export/index.ts'
import { MarkdownWorkspaceManager } from '../src/host/workspace.ts'

const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
  'base64',
)

const SAMPLE_MARKDOWN = [
  '# PDB 1CRN 结构分析报告',
  '',
  '本报告覆盖 **表格**、*斜体*、~~删除线~~、==高亮==、H<sub>2</sub>O 与公式 $E=mc^2$，测试成本 $100。',
  '',
  '## 1. 核心数据表',
  '',
  '| 指标 | 数值 | 单位 |',
  '| :--- | :---: | ---: |',
  '| 分辨率 | 1.50 | Å |',
  '| 分子量 | 4.74 | kDa |',
  '| 残基数 | 46 | aa |',
  '',
  '## 2. 结论与任务',
  '',
  '- [x] 完成晶体结构解析',
  '- [ ] 补充溶剂分子统计',
  '',
  '> 引用：该条目是蛋白质晶体学经典基准结构。',
  '',
  '```python',
  'print("1CRN ready")',
  '```',
  '',
  '$$',
  '\\Delta G = \\Delta H - T \\Delta S',
  '$$',
  '',
  '![示例图](assets/pixel.png)',
  '',
].join('\n')

function readZipEntryNames(zip: Buffer): Set<string> {
  assert.equal(zip[0], 0x50, 'ZIP magic P')
  assert.equal(zip[1], 0x4b, 'ZIP magic K')
  let eocdOffset = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65558); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  assert.notEqual(eocdOffset, -1, 'ZIP EOCD not found')
  const totalEntries = zip.readUInt16LE(eocdOffset + 10)
  let offset = zip.readUInt32LE(eocdOffset + 16)
  const names = new Set<string>()
  for (let i = 0; i < totalEntries; i += 1) {
    assert.equal(zip.readUInt32LE(offset), 0x02014b50)
    const nameLen = zip.readUInt16LE(offset + 28)
    const extraLen = zip.readUInt16LE(offset + 30)
    const commentLen = zip.readUInt16LE(offset + 32)
    names.add(zip.subarray(offset + 46, offset + 46 + nameLen).toString('utf8'))
    offset += 46 + nameLen + extraLen + commentLen
  }
  return names
}

function readZipEntryText(zip: Buffer, targetName: string): string {
  let eocdOffset = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65558); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  assert.notEqual(eocdOffset, -1)
  const totalEntries = zip.readUInt16LE(eocdOffset + 10)
  let offset = zip.readUInt32LE(eocdOffset + 16)
  for (let i = 0; i < totalEntries; i += 1) {
    const compression = zip.readUInt16LE(offset + 10)
    const compressedSize = zip.readUInt32LE(offset + 20)
    const nameLen = zip.readUInt16LE(offset + 28)
    const extraLen = zip.readUInt16LE(offset + 30)
    const commentLen = zip.readUInt16LE(offset + 32)
    const localHeaderOffset = zip.readUInt32LE(offset + 42)
    const name = zip.subarray(offset + 46, offset + 46 + nameLen).toString('utf8')
    if (name === targetName) {
      const localNameLen = zip.readUInt16LE(localHeaderOffset + 26)
      const localExtraLen = zip.readUInt16LE(localHeaderOffset + 28)
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
      const raw = zip.subarray(dataStart, dataStart + compressedSize)
      return (compression === 8 ? inflateRawSync(raw) : raw).toString('utf8')
    }
    offset += 46 + nameLen + extraLen + commentLen
  }
  assert.fail(`ZIP entry not found: ${targetName}`)
}

const resolveImage = async (src: string) => {
  if (src === 'assets/pixel.png') {
    return { bytes: ONE_BY_ONE_PNG, mimeType: 'image/png' }
  }
  return undefined
}

describe('Unified 6-format Markdown Export Engine', () => {
  it('registers all 6 P0 export formats', () => {
    assert.deepEqual(
      listExporters().map(e => e.format),
      ['md', 'docx', 'xlsx', 'pptx', 'pdf', 'html'],
    )
  })

  it('exports Markdown (.md) losslessly', async () => {
    const result = await exportMarkdown('md', SAMPLE_MARKDOWN, { title: '1CRN' })
    assert.equal(result.extension, '.md')
    assert.equal(result.buffer.toString('utf8'), SAMPLE_MARKDOWN)
  })

  it('exports standalone sanitized HTML (.html) with embedded images, tables, and math', async () => {
    const unsafeMd = `${SAMPLE_MARKDOWN}\n<script>alert("xss")</script>\n`
    const result = await exportMarkdown('html', unsafeMd, { title: '1CRN 报告', resolveImage })
    assert.equal(result.extension, '.html')
    const html = result.buffer.toString('utf8')
    assert.match(html, /^<!doctype html>/i)
    assert.match(html, /PDB 1CRN 结构分析报告/)
    assert.match(html, /<table>/)
    assert.match(html, /data:image\/png;base64,/)
    assert.match(html, /tme-math-inline/)
    assert.match(html, /tme-math-block/)
    assert.match(html, /\$100/)
    assert.doesNotMatch(html, /<script>/i)
  })

  it('exports Word (.docx) with OOXML tables, math, and media', async () => {
    const result = await exportMarkdown('docx', SAMPLE_MARKDOWN, { title: '1CRN', resolveImage })
    assert.equal(result.extension, '.docx')
    const names = readZipEntryNames(result.buffer)
    assert.ok(names.has('word/document.xml'))
    const xml = readZipEntryText(result.buffer, 'word/document.xml')
    assert.match(xml, /PDB 1CRN 结构分析报告/)
    assert.match(xml, /<w:tbl>/)
    assert.match(xml, /<m:oMath>/)
  })

  it('exports Excel (.xlsx) with dedicated table worksheets and document outline sheet', async () => {
    const result = await exportMarkdown('xlsx', SAMPLE_MARKDOWN, { title: '1CRN' })
    assert.equal(result.extension, '.xlsx')
    const names = readZipEntryNames(result.buffer)
    assert.ok(names.has('xl/workbook.xml'))
    assert.ok(names.has('xl/worksheets/sheet1.xml'))
    assert.ok(names.has('xl/worksheets/sheet2.xml'))
    const workbookXml = readZipEntryText(result.buffer, 'xl/workbook.xml')
    assert.match(workbookXml, /核心数据表/)
    assert.match(workbookXml, /文档结构/)
  })

  it('exports PowerPoint (.pptx) with cover, content slides, native tables, and embedded images', async () => {
    const result = await exportMarkdown('pptx', SAMPLE_MARKDOWN, { title: '1CRN', resolveImage })
    assert.equal(result.extension, '.pptx')
    const names = readZipEntryNames(result.buffer)
    assert.ok(names.has('ppt/presentation.xml'))
    assert.ok(names.has('ppt/slides/slide1.xml'))
    assert.ok(names.has('ppt/slides/slide2.xml'))
    assert.ok([...names].some(n => n.startsWith('ppt/media/')))
  })

  it('exports PDF (.pdf) via Electron/Chromium with valid %PDF header', async () => {
    const result = await exportMarkdown('pdf', SAMPLE_MARKDOWN, { title: '1CRN', resolveImage })
    assert.equal(result.extension, '.pdf')
    assert.equal(result.buffer.subarray(0, 5).toString('ascii'), '%PDF-')
    assert.ok(result.buffer.length > 2000, `Expected non-trivial PDF size, got ${result.buffer.length}`)
  })

  it('renders Mermaid fenced code blocks into offline vector SVGs in HTML and PDF exports', async () => {
    const mermaidMd = [
      '# 架构图测试',
      '',
      '```mermaid',
      'flowchart LR',
      '  A[Markdown AST] --> B[HTML Exporter]',
      '  B --> C[PDF Print]',
      '```',
      '',
    ].join('\n')
    const htmlRes = await exportMarkdown('html', mermaidMd, { title: 'Mermaid Test' })
    const html = htmlRes.buffer.toString('utf8')
    assert.match(html, /class="tme-mermaid-diagram"/)
    assert.match(html, /<svg\b/)
    assert.match(html, /Markdown AST/)

    const pdfRes = await exportMarkdown('pdf', mermaidMd, { title: 'Mermaid Test' })
    assert.equal(pdfRes.buffer.subarray(0, 5).toString('ascii'), '%PDF-')
    assert.ok(pdfRes.buffer.length > 3000)
  })

  it('saves .md sibling export as <stem>-export.md without overwriting the source document', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-md-sibling-'))
    const manager = new MarkdownWorkspaceManager()
    try {
      await writeFile(join(root, 'notes.md'), '# Original\n', 'utf8')
      const saved = await manager.saveExportedSibling(root, 'notes.md', '.md', Buffer.from('# Exported\n', 'utf8'))
      assert.equal(saved.path, 'notes-export.md')
      assert.equal(await readFile(join(root, 'notes.md'), 'utf8'), '# Original\n')
      assert.equal(await readFile(saved.absolutePath, 'utf8'), '# Exported\n')
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
