import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { markdownToDocxBuffer } from '../src/host/export-docx.ts'
import { MarkdownWorkspaceManager, WorkspaceError } from '../src/host/workspace.ts'

const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
  'base64',
)

const SAMPLE_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160"><rect width="320" height="160" fill="#eef2ff"/><text x="20" y="90" font-size="24">Diagram</text></svg>',
  'utf8',
)

/** Minimal ZIP entry reader using Node's built-in zlib so tests need zero extra dependencies. */
function readZipEntries(zip: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>()
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65558); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  assert.notEqual(eocdOffset, -1, 'ZIP EOCD record not found')

  const totalEntries = zip.readUInt16LE(eocdOffset + 10)
  const centralDirOffset = zip.readUInt32LE(eocdOffset + 16)

  let offset = centralDirOffset
  for (let i = 0; i < totalEntries; i += 1) {
    assert.equal(zip.readUInt32LE(offset), 0x02014b50, 'Central directory signature mismatch')
    const compression = zip.readUInt16LE(offset + 10)
    const compressedSize = zip.readUInt32LE(offset + 20)
    const nameLen = zip.readUInt16LE(offset + 28)
    const extraLen = zip.readUInt16LE(offset + 30)
    const commentLen = zip.readUInt16LE(offset + 32)
    const localHeaderOffset = zip.readUInt32LE(offset + 42)
    const name = zip.subarray(offset + 46, offset + 46 + nameLen).toString('utf8')

    // Read local file header to find actual data start
    assert.equal(zip.readUInt32LE(localHeaderOffset), 0x04034b50, 'Local file header signature mismatch')
    const localNameLen = zip.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = zip.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const rawData = zip.subarray(dataStart, dataStart + compressedSize)

    const content = compression === 0
      ? Buffer.from(rawData)
      : compression === 8
        ? inflateRawSync(rawData)
        : rawData
    entries.set(name, content)
    offset += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

describe('markdownToDocxBuffer', () => {
  it('converts headings, inline styles, tables, lists, code, math, currency, and images into a valid .docx', async () => {
    const markdown = [
      '# 结构分析报告 1CRN',
      '',
      '## 1. 文本样式与公式',
      '',
      '包含 **加粗**、*斜体*、~~删除线~~、<u>下划线</u>、==高亮==、`inline_code`、H<sub>2</sub>O、Ca<sup>2+</sup> 与 [RCSB](https://www.rcsb.org/structure/1CRN)。',
      '',
      '价格对比：单次测试成本约 $100 到 $250，行内公式 $E = mc^2$ 与 $\\alpha + \\beta \\le \\gamma$。',
      '',
      '$$',
      '\\Delta G = \\Delta H - T \\Delta S',
      '$$',
      '',
      '## 2. GFM 表格',
      '',
      '| 指标 | 数值 | 说明 |',
      '| :--- | :---: | ---: |',
      '| 分辨率 | 1.50 Å | X-ray |',
      '| 分子量 | 4.74 kDa | Crambin |',
      '',
      '## 3. 列表与任务',
      '',
      '- [x] 已完成结构解析',
      '- [ ] 待补充实验数据',
      '  - 子条目说明',
      '',
      '1. 第一步',
      '2. 第二步',
      '',
      '> 引用说明：导出结果需保留结构与排版。',
      '',
      '```python',
      'price = "$100"',
      'print(price)',
      '```',
      '',
      '---',
      '',
      '![PNG 示例](assets/pixel.png)',
      '',
      '![SVG 示例](assets/diagram.svg)',
      '',
    ].join('\n')

    const buffer = await markdownToDocxBuffer(markdown, {
      title: '1CRN_结构总结报告',
      resolveImage: async (src) => {
        if (src === 'assets/pixel.png') {
          return { bytes: ONE_BY_ONE_PNG, mimeType: 'image/png' }
        }
        if (src === 'assets/diagram.svg') {
          return { bytes: SAMPLE_SVG, mimeType: 'image/svg+xml' }
        }
        return undefined
      },
    })

    // Valid ZIP header (PK\x03\x04)
    assert.equal(buffer[0], 0x50)
    assert.equal(buffer[1], 0x4b)
    assert.equal(buffer[2], 0x03)
    assert.equal(buffer[3], 0x04)

    const entries = readZipEntries(buffer)
    assert.ok(entries.has('[Content_Types].xml'))
    assert.ok(entries.has('word/document.xml'))

    const documentXml = entries.get('word/document.xml')!.toString('utf8')
    assert.match(documentXml, /结构分析报告 1CRN/)
    assert.match(documentXml, /\$100/)
    assert.match(documentXml, /\$250/)
    assert.match(documentXml, /<w:tbl>/)
    assert.match(documentXml, /1\.50 Å/)
    assert.match(documentXml, /<m:oMath>/)
    assert.match(documentXml, /Δ\s*G = Δ\s*H - T Δ\s*S/)
    assert.match(documentXml, /w:val="subscript"/)
    assert.match(documentXml, /w:val="superscript"/)
    assert.match(documentXml, /<w:hyperlink/)
    assert.match(documentXml, /☑/)
    assert.match(documentXml, /☐/)
    assert.match(documentXml, /price\s*=\s*(?:"|&quot;)\$100(?:"|&quot;)/)

    const mediaFiles = [...entries.keys()].filter(name => name.startsWith('word/media/'))
    assert.ok(mediaFiles.length >= 2, `Expected embedded PNG + SVG media files, got: ${mediaFiles.join(', ')}`)
  })

  it('converts examples/workspace/full-markdown-coverage.md cleanly', async () => {
    const repoRoot = fileURLToPath(new URL('..', import.meta.url))
    const coveragePath = resolve(repoRoot, 'examples/workspace/full-markdown-coverage.md')
    const markdown = await readFile(coveragePath, 'utf8')
    const buffer = await markdownToDocxBuffer(markdown, { title: 'full-markdown-coverage' })
    const entries = readZipEntries(buffer)
    const documentXml = entries.get('word/document.xml')!.toString('utf8')
    assert.ok(buffer.length > 5000)
    assert.match(documentXml, /<w:tbl>/)
    assert.match(documentXml, /<m:oMath>/)
  })
})

describe('MarkdownWorkspaceManager.saveExportedSibling', () => {
  it('saves sibling .docx next to the source markdown file and blocks traversal', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-docx-'))
    const manager = new MarkdownWorkspaceManager()
    try {
      await mkdir(join(root, 'reports'), { recursive: true })
      await writeFile(join(root, 'reports', '1CRN_总结.md'), '# 1CRN\n', 'utf8')

      const docx = await markdownToDocxBuffer('# 1CRN\n\n正文内容', { title: '1CRN_总结' })
      const saved = await manager.saveExportedSibling(root, 'reports/1CRN_总结.md', '.docx', docx)

      assert.equal(saved.path, 'reports/1CRN_总结.docx')
      assert.equal(saved.bytes, docx.length)
      const onDisk = await readFile(saved.absolutePath)
      assert.equal(onDisk.compare(docx), 0)

      await assert.rejects(
        () => manager.saveExportedSibling(root, '../escape.md', '.docx', docx),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'outside-workspace' && error.status === 403,
      )
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })
})
