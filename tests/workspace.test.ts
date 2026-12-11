import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { buildAssetImageUrl, resolveWorkspaceAssetPath } from '../src/client/api.ts'
import { MarkdownWorkspaceManager, WorkspaceError } from '../src/host/workspace.ts'
import type { MarkdownSseEvent } from '../src/shared/protocol.ts'

describe('MarkdownWorkspaceManager', () => {
  it('lists, reads, creates, and writes markdown files with optimistic concurrency', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-test-'))
    const manager = new MarkdownWorkspaceManager()
    try {
      await mkdir(join(root, 'docs'), { recursive: true })
      await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
      await writeFile(join(root, 'README.md'), '# Root\n\nHello', 'utf8')
      await writeFile(join(root, 'docs', 'report.md'), '# Report\n\n| A | B |\n| - | - |\n| 1 | 2 |\n', 'utf8')
      await writeFile(join(root, 'node_modules', 'pkg', 'ignored.md'), '# Ignored', 'utf8')

      const listed = await manager.listMarkdownFiles(root)
      assert.deepEqual(
        listed.files.map(f => f.path).sort(),
        ['README.md', 'docs/report.md'],
      )

      const read = await manager.readMarkdownFile(root, 'docs/report.md')
      assert.equal(read.name, 'report.md')
      assert.match(read.content, /\| A \| B \|/)

      const saved = await manager.writeMarkdownFile(root, 'docs/report.md', '# Report v2\n', {
        expectedVersion: read.version,
      })
      assert.notEqual(saved.version, read.version)

      // Stale expectedVersion triggers 409 conflict
      await assert.rejects(
        () =>
          manager.writeMarkdownFile(root, 'docs/report.md', '# Stale write\n', {
            expectedVersion: read.version,
          }),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'conflict' && error.status === 409,
      )

      // Create new file inside nested folder
      const created = await manager.writeMarkdownFile(root, 'notes/todo.md', '# Todo\n', { create: true })
      assert.equal(created.path, 'notes/todo.md')
      const readCreated = await manager.readMarkdownFile(root, 'notes/todo.md')
      assert.equal(readCreated.content, '# Todo\n')
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('rejects path traversal and non-markdown files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-sec-'))
    const manager = new MarkdownWorkspaceManager()
    try {
      await writeFile(join(root, 'secret.txt'), 'secret', 'utf8')
      await assert.rejects(
        () => manager.readMarkdownFile(root, '../etc/passwd'),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'outside-workspace',
      )
      await assert.rejects(
        () => manager.readMarkdownFile(root, 'secret.txt'),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'not-markdown',
      )
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('saves uploaded images into relative assets/ and serves them back safely', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-img-'))
    const manager = new MarkdownWorkspaceManager()
    try {
      await mkdir(join(root, 'docs'), { recursive: true })
      await writeFile(join(root, 'docs', 'note.md'), '# Note\n', 'utf8')
      const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      const saved = await manager.saveRelativeImage(root, 'docs/note.md', {
        fileName: 'figure 1.png',
        mimeType: 'image/png',
        bytes: pngBytes,
      })
      assert.match(saved.relativeSrc, /^assets\/figure-1-[0-9a-f]{8}\.png$/u)
      assert.equal(saved.mimeType, 'image/png')

      const loaded = await manager.readRelativeImage(root, 'docs/note.md', saved.relativeSrc)
      assert.equal(loaded.mimeType, 'image/png')
      assert.deepEqual(Buffer.from(loaded.bytes), Buffer.from(pngBytes))
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('suppresses self-write echoes while forwarding external edits over watch subscription', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-watch-'))
    const manager = new MarkdownWorkspaceManager()
    const events: MarkdownSseEvent[] = []
    try {
      await writeFile(join(root, 'doc.md'), '# Initial\n', 'utf8')
      const sub = await manager.subscribe(root, (ev) => { events.push(ev) })
      try {
        // Self-write via manager -> should NOT emit file-changed
        const read = await manager.readMarkdownFile(root, 'doc.md')
        await manager.writeMarkdownFile(root, 'doc.md', '# Self Edit\n', { expectedVersion: read.version })
        await new Promise(resolve => setTimeout(resolve, 350))
        assert.equal(events.filter(e => e.type === 'file-changed').length, 0)

        // External write directly on disk -> MUST emit file-changed
        await writeFile(join(root, 'doc.md'), '# External Agent Edit\n', 'utf8')
        await new Promise(resolve => setTimeout(resolve, 400))
        const changed = events.filter(e => e.type === 'file-changed')
        assert.ok(changed.length >= 1, 'Expected external file-changed event')
        assert.equal(changed[0]?.path, 'doc.md')
      } finally {
        sub.unsubscribe()
      }
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('renames and deletes markdown files safely while blocking duplicates and path traversal', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-rename-'))
    const manager = new MarkdownWorkspaceManager()
    try {
      await mkdir(join(root, 'docs'), { recursive: true })
      await writeFile(join(root, 'docs', 'draft.md'), '# Draft\n', 'utf8')
      await writeFile(join(root, 'docs', 'existing.md'), '# Existing\n', 'utf8')

      // Rename conflict -> 409
      await assert.rejects(
        () => manager.renameMarkdownFile(root, 'docs/draft.md', 'docs/existing.md'),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'already-exists' && error.status === 409,
      )

      // Path traversal -> 403
      await assert.rejects(
        () => manager.renameMarkdownFile(root, 'docs/draft.md', '../escape.md'),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'outside-workspace' && error.status === 403,
      )

      // Successful rename
      const renamed = await manager.renameMarkdownFile(root, 'docs/draft.md', 'docs/final.md')
      assert.equal(renamed.fromPath, 'docs/draft.md')
      assert.equal(renamed.path, 'docs/final.md')
      assert.equal(renamed.name, 'final.md')
      const content = await manager.readMarkdownFile(root, 'docs/final.md')
      assert.equal(content.content, '# Draft\n')

      // Delete path traversal -> 403
      await assert.rejects(
        () => manager.deleteMarkdownFile(root, '../escape.md'),
        (error: unknown) => error instanceof WorkspaceError && error.code === 'outside-workspace' && error.status === 403,
      )

      // Successful delete
      const deleted = await manager.deleteMarkdownFile(root, 'docs/final.md')
      assert.equal(deleted.path, 'docs/final.md')
      const listed = await manager.listMarkdownFiles(root)
      assert.deepEqual(listed.files.map(f => f.path), ['docs/existing.md'])
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('emits asset-changed with distinct content versions when referenced SVG is atomically updated', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tme-asset-watch-'))
    const manager = new MarkdownWorkspaceManager()
    const events: MarkdownSseEvent[] = []
    try {
      await mkdir(join(root, 'outputs'), { recursive: true })
      await writeFile(join(root, 'sample_returns_10.md'), '![Chart](outputs/sample_returns_10.svg)\n', 'utf8')
      const svgPath = join(root, 'outputs', 'sample_returns_10.svg')
      await writeFile(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><text>405.11</text></svg>', 'utf8')

      const sub = await manager.subscribe(root, (ev) => { events.push(ev) })
      try {
        // Let macOS FSEvents settle any delayed events from fixture creation
        await new Promise(resolve => setTimeout(resolve, 250))
        events.length = 0

        // Atomic write pattern used by transo-editable-chart (write .tmp then rename over .svg)
        const tmp1 = `${svgPath}.1111.tmp`
        await writeFile(tmp1, '<svg xmlns="http://www.w3.org/2000/svg"><text>230.00</text></svg>', 'utf8')
        await rename(tmp1, svgPath)
        await new Promise(resolve => setTimeout(resolve, 400))

        const firstEvents = events.filter(
          (e): e is Extract<MarkdownSseEvent, { type: 'asset-changed' }> => e.type === 'asset-changed',
        )
        assert.ok(firstEvents.length >= 1, 'Expected asset-changed event after atomic SVG update')
        assert.equal(firstEvents.at(-1)?.path, 'outputs/sample_returns_10.svg')
        assert.equal(events.filter(e => e.type === 'tree-changed').length, 0, 'Asset update must not emit tree-changed')
        assert.equal(
          firstEvents.some(e => e.path.endsWith('.tmp')),
          false,
          'Temporary .tmp files must be ignored',
        )
        const v1 = firstEvents.at(-1)!.version

        // Equal-byte-length edit must still produce a distinct version hash
        const tmp2 = `${svgPath}.2222.tmp`
        await writeFile(tmp2, '<svg xmlns="http://www.w3.org/2000/svg"><text>340.00</text></svg>', 'utf8')
        await rename(tmp2, svgPath)
        await new Promise(resolve => setTimeout(resolve, 400))

        const allEvents = events.filter(
          (e): e is Extract<MarkdownSseEvent, { type: 'asset-changed' }> => e.type === 'asset-changed',
        )
        const v2 = allEvents.at(-1)!.version
        assert.notEqual(v2, v1, 'Content hash version must change even when byte length is identical')

        const loaded = await manager.readRelativeImage(root, 'sample_returns_10.md', 'outputs/sample_returns_10.svg')
        assert.equal(loaded.mimeType, 'image/svg+xml')
        assert.match(Buffer.from(loaded.bytes).toString('utf8'), /340\.00/)
      } finally {
        sub.unsubscribe()
      }
    } finally {
      manager.dispose()
      await rm(root, { recursive: true, force: true })
    }
  })

  it('resolves relative, root-relative, encoded, and versioned asset image URLs consistently', () => {
    assert.equal(resolveWorkspaceAssetPath('sample_returns_10.md', 'outputs/sample_returns_10.svg'), 'outputs/sample_returns_10.svg')
    assert.equal(resolveWorkspaceAssetPath('sample_returns_10.md', './outputs/sample_returns_10.svg'), 'outputs/sample_returns_10.svg')
    assert.equal(resolveWorkspaceAssetPath('reports/q1/summary.md', '../charts/outputs/trend.svg'), 'reports/charts/outputs/trend.svg')
    assert.equal(resolveWorkspaceAssetPath('reports/q1/summary.md', '../../outputs/trend.svg'), 'outputs/trend.svg')
    assert.equal(resolveWorkspaceAssetPath('reports/q1/summary.md', '/outputs/trend.svg'), 'outputs/trend.svg')
    assert.equal(resolveWorkspaceAssetPath('sample_returns_10.md', 'outputs/chart%20%E5%9B%BE.svg?raw=1#top'), 'outputs/chart 图.svg')
    assert.equal(resolveWorkspaceAssetPath('reports/q1/summary.md', '../../../escape.svg'), undefined)
    assert.equal(resolveWorkspaceAssetPath('sample_returns_10.md', 'https://example.com/a.svg'), undefined)
    assert.equal(resolveWorkspaceAssetPath('sample_returns_10.md', 'data:image/svg+xml;base64,PHN2Zz4='), undefined)

    const url = buildAssetImageUrl('sess-1', 'sample_returns_10.md', 'outputs/sample_returns_10.svg', 'abc123')
    assert.ok(url?.includes('&v=abc123'))
    assert.equal(buildAssetImageUrl('sess-1', 'sample_returns_10.md', 'https://example.com/a.svg', 'abc123'), 'https://example.com/a.svg')
  })
})
