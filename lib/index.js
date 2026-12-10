import { createHash, randomBytes } from "node:crypto";
import { watch } from "node:fs";
import { mkdir, readFile, readdir, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
// src/shared/protocol.ts
const PLUGIN_ID = "transo-markdown-editor";
const ROUTES = {
	files: "/api/transo-markdown-editor/files",
	read: "/api/transo-markdown-editor/read",
	write: "/api/transo-markdown-editor/write",
	asset: "/api/transo-markdown-editor/asset",
	uploadImage: "/api/transo-markdown-editor/upload-image",
	events: "/api/transo-markdown-editor/events"
};
// src/host/workspace.ts
const MAX_DEPTH = 8;
const MAX_FILES = 500;
const MAX_FILE_BYTES = 10485760;
const SELF_WRITE_TTL_MS = 6e3;
const WATCH_DEBOUNCE_MS = 120;
const IGNORED_DIRS = /* @__PURE__ */ new Set([
	".git",
	".hg",
	".svn",
	"node_modules",
	"dist",
	"build",
	"out",
	".next",
	".nuxt",
	".turbo",
	".cache",
	"coverage",
	"__pycache__",
	".venv",
	"venv",
	".idea",
	".vscode"
]);
const IMAGE_MIME = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".svg": "image/svg+xml",
	".avif": "image/avif",
	".bmp": "image/bmp",
	".ico": "image/x-icon"
};
const MIME_TO_EXT = {
	"image/png": ".png",
	"image/jpeg": ".jpg",
	"image/jpg": ".jpg",
	"image/gif": ".gif",
	"image/webp": ".webp",
	"image/svg+xml": ".svg",
	"image/avif": ".avif",
	"image/bmp": ".bmp"
};
const MAX_UPLOAD_IMAGE_BYTES = 8388608;
var WorkspaceError = class extends Error {
	code;
	status;
	currentVersion;
	constructor(code, message, status = 400, currentVersion) {
		super(message);
		this.name = "WorkspaceError";
		this.code = code;
		this.status = status;
		this.currentVersion = currentVersion;
	}
};
function isMarkdownPath(filePath) {
	const lower = filePath.toLowerCase();
	return lower.endsWith(".md") || lower.endsWith(".markdown");
}
function sha256Hex(content) {
	return createHash("sha256").update(content).digest("hex");
}
function toPosix(p) {
	return sep === "/" ? p : p.split(sep).join("/");
}
function isWithinRoot(rootReal, candidateReal) {
	if (candidateReal === rootReal) return true;
	const prefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
	return candidateReal.startsWith(prefix);
}
function sanitizeRelativeInput(input) {
	const trimmed = input.trim().replaceAll("\\", "/");
	if (trimmed === "" || trimmed.includes("\0")) throw new WorkspaceError("invalid-path", "File path is required", 400);
	const stripped = trimmed.replace(/^\/+/u, "");
	if (stripped === "" || stripped === "." || stripped === "..") throw new WorkspaceError("invalid-path", "Invalid file path", 400);
	return stripped;
}
/**
* Manages safe workspace-scoped Markdown file access, optimistic saves,
* self-write echo suppression, and external file-change notifications.
*/
var MarkdownWorkspaceManager = class {
	selfWrites = /* @__PURE__ */ new Map();
	watches = /* @__PURE__ */ new Map();
	selfWriteKey(rootReal, relPosix) {
		return `${rootReal}\0${relPosix}`;
	}
	recordSelfWrite(rootReal, relPosix, version) {
		const key = this.selfWriteKey(rootReal, relPosix);
		this.selfWrites.set(key, {
			version,
			expiresAt: Date.now() + SELF_WRITE_TTL_MS
		});
		this.pruneExpiredSelfWrites();
	}
	isSelfWriteEcho(rootReal, relPosix, diskVersion) {
		const key = this.selfWriteKey(rootReal, relPosix);
		const entry = this.selfWrites.get(key);
		if (entry === void 0) return false;
		if (Date.now() > entry.expiresAt) {
			this.selfWrites.delete(key);
			return false;
		}
		return entry.version === diskVersion;
	}
	pruneExpiredSelfWrites() {
		const now = Date.now();
		for (const [key, entry] of this.selfWrites) if (now > entry.expiresAt) this.selfWrites.delete(key);
	}
	async resolveRoot(workspaceRoot) {
		if (workspaceRoot.trim() === "") throw new WorkspaceError("no-workspace", "Session has no workspace directory", 404);
		try {
			const rootReal = await realpath(workspaceRoot);
			if (!(await stat(rootReal)).isDirectory()) throw new WorkspaceError("not-directory", "Workspace root is not a directory", 400);
			return rootReal;
		} catch (error) {
			if (error instanceof WorkspaceError) throw error;
			throw new WorkspaceError("workspace-unavailable", `Workspace directory is not accessible: ${workspaceRoot}`, 404);
		}
	}
	async resolveExistingFile(workspaceRoot, rawPath, requireMarkdown) {
		const rootReal = await this.resolveRoot(workspaceRoot);
		const clean = sanitizeRelativeInput(rawPath);
		if (isAbsolute(rawPath) && !isWithinRoot(rootReal, resolve(rawPath))) throw new WorkspaceError("outside-workspace", "Path is outside the workspace", 403);
		const candidate = isAbsolute(rawPath) ? resolve(rawPath) : resolve(rootReal, clean);
		if (!isWithinRoot(rootReal, candidate)) throw new WorkspaceError("outside-workspace", "Path escapes the workspace", 403);
		let absReal;
		try {
			absReal = await realpath(candidate);
		} catch {
			throw new WorkspaceError("not-found", `File not found: ${clean}`, 404);
		}
		if (!isWithinRoot(rootReal, absReal)) throw new WorkspaceError("outside-workspace", "Resolved symlink escapes the workspace", 403);
		if (!(await stat(absReal)).isFile()) throw new WorkspaceError("not-file", `Path is not a regular file: ${clean}`, 400);
		const relPosix = toPosix(relative(rootReal, absReal));
		if (requireMarkdown && !isMarkdownPath(relPosix)) throw new WorkspaceError("not-markdown", "Only .md and .markdown files are supported", 400);
		return {
			rootReal,
			absReal,
			relPosix
		};
	}
	async resolveWritableTarget(workspaceRoot, rawPath, create) {
		const rootReal = await this.resolveRoot(workspaceRoot);
		const clean = sanitizeRelativeInput(rawPath);
		if (!isMarkdownPath(clean)) throw new WorkspaceError("not-markdown", "File name must end with .md or .markdown", 400);
		const candidate = resolve(rootReal, clean);
		if (!isWithinRoot(rootReal, candidate)) throw new WorkspaceError("outside-workspace", "Path escapes the workspace", 403);
		try {
			const absReal = await realpath(candidate);
			if (!isWithinRoot(rootReal, absReal)) throw new WorkspaceError("outside-workspace", "Resolved symlink escapes the workspace", 403);
			if (!(await stat(absReal)).isFile()) throw new WorkspaceError("not-file", `Path is not a regular file: ${clean}`, 400);
			return {
				rootReal,
				targetAbs: absReal,
				relPosix: toPosix(relative(rootReal, absReal)),
				exists: true
			};
		} catch (error) {
			if (error instanceof WorkspaceError) throw error;
			if (!create) throw new WorkspaceError("not-found", `File not found: ${clean}`, 404);
			const parentDir = dirname(candidate);
			if (!isWithinRoot(rootReal, parentDir)) throw new WorkspaceError("outside-workspace", "Parent directory escapes the workspace", 403);
			await mkdir(parentDir, { recursive: true });
			const parentReal = await realpath(parentDir);
			if (!isWithinRoot(rootReal, parentReal)) throw new WorkspaceError("outside-workspace", "Resolved parent directory escapes the workspace", 403);
			const targetAbs = join(parentReal, basename(candidate));
			return {
				rootReal,
				targetAbs,
				relPosix: toPosix(relative(rootReal, targetAbs)),
				exists: false
			};
		}
	}
	/** List all .md / .markdown files inside the session workspace, sorted by most recently modified first. */
	async listMarkdownFiles(workspaceRoot) {
		const rootReal = await this.resolveRoot(workspaceRoot);
		const files = [];
		let truncated = false;
		const walk = async (dir, depth) => {
			if (depth > MAX_DEPTH || truncated) return;
			let entries;
			try {
				entries = await readdir(dir, { withFileTypes: true });
			} catch {
				return;
			}
			for (const entry of entries) {
				if (truncated) return;
				if (entry.name.startsWith(".") && entry.isDirectory()) continue;
				if (entry.isDirectory()) {
					if (IGNORED_DIRS.has(entry.name)) continue;
					await walk(join(dir, entry.name), depth + 1);
					continue;
				}
				if (!entry.isFile() || !isMarkdownPath(entry.name)) continue;
				const full = join(dir, entry.name);
				let info;
				try {
					info = await stat(full);
				} catch {
					continue;
				}
				const relPosix = toPosix(relative(rootReal, full));
				const dirPosix = dirname(relPosix);
				files.push({
					path: relPosix,
					name: entry.name,
					directory: dirPosix === "." ? "" : dirPosix,
					mtimeMs: info.mtimeMs,
					bytes: info.size
				});
				if (files.length >= MAX_FILES) {
					truncated = true;
					return;
				}
			}
		};
		await walk(rootReal, 0);
		files.sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path));
		return {
			workspaceRoot: rootReal,
			files,
			truncated
		};
	}
	/** Read a workspace Markdown file and compute its content version hash. */
	async readMarkdownFile(workspaceRoot, filePath) {
		const { absReal, relPosix } = await this.resolveExistingFile(workspaceRoot, filePath, true);
		const info = await stat(absReal);
		if (info.size > MAX_FILE_BYTES) throw new WorkspaceError("too-large", `File exceeds ${MAX_FILE_BYTES} bytes limit`, 413);
		const raw = await readFile(absReal);
		if (raw.includes(0)) throw new WorkspaceError("not-text", "File appears to be binary", 400);
		const content = new TextDecoder("utf-8", { fatal: false }).decode(raw);
		const version = sha256Hex(content);
		return {
			path: relPosix,
			absolutePath: absReal,
			name: basename(absReal),
			content,
			version,
			mtimeMs: info.mtimeMs,
			bytes: info.size
		};
	}
	/**
	* Write a Markdown file atomically with optimistic concurrency control.
	* Records the written content hash so our workspace watcher suppresses the self-save echo.
	*/
	async writeMarkdownFile(workspaceRoot, filePath, content, options = {}) {
		if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) throw new WorkspaceError("too-large", `Content exceeds ${MAX_FILE_BYTES} bytes limit`, 413);
		const { rootReal, targetAbs, relPosix, exists } = await this.resolveWritableTarget(workspaceRoot, filePath, options.create === true);
		if (exists && options.expectedVersion !== void 0) {
			const currentVersion = sha256Hex(await readFile(targetAbs, "utf8"));
			if (currentVersion !== options.expectedVersion) throw new WorkspaceError("conflict", "File was modified on disk since it was last loaded", 409, currentVersion);
		}
		if (exists && options.create === true && options.expectedVersion === void 0) throw new WorkspaceError("already-exists", `File already exists: ${relPosix}`, 409);
		const nextVersion = sha256Hex(content);
		this.recordSelfWrite(rootReal, relPosix, nextVersion);
		const tmpPath = join(dirname(targetAbs), `.${basename(targetAbs)}.${randomBytes(6).toString("hex")}.tmp`);
		try {
			await writeFile(tmpPath, content, "utf8");
			await rename(tmpPath, targetAbs);
		} catch {
			await unlink(tmpPath).catch(() => void 0);
			await writeFile(targetAbs, content, "utf8");
		}
		const info = await stat(targetAbs);
		this.recordSelfWrite(rootReal, relPosix, nextVersion);
		if (!exists) this.notifyTreeChanged(rootReal);
		return {
			path: relPosix,
			absolutePath: targetAbs,
			version: nextVersion,
			mtimeMs: info.mtimeMs,
			bytes: info.size
		};
	}
	/** Read a local image asset referenced relative to a Markdown file inside the workspace. */
	async readRelativeImage(workspaceRoot, baseMarkdownPath, src) {
		const { rootReal, absReal: mdAbs } = await this.resolveExistingFile(workspaceRoot, baseMarkdownPath, true);
		const decodedSrc = decodeURIComponent(src.split(/[?#]/u)[0] ?? "");
		if (decodedSrc.trim() === "" || decodedSrc.includes("\0")) throw new WorkspaceError("invalid-asset", "Invalid image source", 400);
		const candidate = decodedSrc.startsWith("/") ? resolve(rootReal, decodedSrc.replace(/^\/+/u, "")) : resolve(dirname(mdAbs), decodedSrc);
		if (!isWithinRoot(rootReal, candidate)) throw new WorkspaceError("outside-workspace", "Image escapes the workspace", 403);
		let imgReal;
		try {
			imgReal = await realpath(candidate);
		} catch {
			throw new WorkspaceError("not-found", "Image not found", 404);
		}
		if (!isWithinRoot(rootReal, imgReal)) throw new WorkspaceError("outside-workspace", "Image symlink escapes the workspace", 403);
		const mimeType = IMAGE_MIME[extname(imgReal).toLowerCase()];
		if (mimeType === void 0) throw new WorkspaceError("unsupported-asset", "Unsupported image format", 415);
		const info = await stat(imgReal);
		if (!info.isFile() || info.size > MAX_FILE_BYTES) throw new WorkspaceError("invalid-asset", "Image is unreadable or too large", 400);
		return {
			bytes: await readFile(imgReal),
			mimeType
		};
	}
	/** Save an uploaded image into `<dirname(mdFile)>/assets/` inside the workspace and return its relative path. */
	async saveRelativeImage(workspaceRoot, baseMarkdownPath, upload) {
		if (upload.bytes.byteLength === 0) throw new WorkspaceError("empty-image", "Image file is empty", 400);
		if (upload.bytes.byteLength > MAX_UPLOAD_IMAGE_BYTES) throw new WorkspaceError("too-large", `Image exceeds ${MAX_UPLOAD_IMAGE_BYTES / 1048576} MB limit`, 413);
		const normalizedMime = upload.mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
		const rawExt = extname(upload.fileName).toLowerCase();
		const ext = MIME_TO_EXT[normalizedMime] ?? (IMAGE_MIME[rawExt] !== void 0 ? rawExt : void 0);
		if (ext === void 0) throw new WorkspaceError("unsupported-asset", "Unsupported image format", 415);
		const resolvedMime = IMAGE_MIME[ext] ?? normalizedMime;
		const { rootReal, absReal: mdAbs } = await this.resolveExistingFile(workspaceRoot, baseMarkdownPath, true);
		const assetsDir = join(dirname(mdAbs), "assets");
		if (!isWithinRoot(rootReal, assetsDir)) throw new WorkspaceError("outside-workspace", "Assets directory escapes the workspace", 403);
		await mkdir(assetsDir, { recursive: true });
		const assetsReal = await realpath(assetsDir);
		if (!isWithinRoot(rootReal, assetsReal)) throw new WorkspaceError("outside-workspace", "Resolved assets directory escapes the workspace", 403);
		const storedName = `${basename(upload.fileName, extname(upload.fileName)).replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 48) || "image"}-${sha256Hex(upload.bytes).slice(0, 8)}${ext}`;
		const targetAbs = join(assetsReal, storedName);
		await writeFile(targetAbs, upload.bytes);
		return {
			relativeSrc: `assets/${storedName}`,
			absolutePath: targetAbs,
			bytes: upload.bytes.byteLength,
			mimeType: resolvedMime
		};
	}
	/**
	* Subscribe to external Markdown changes in `workspaceRoot`.
	* Self-writes made via `writeMarkdownFile` are suppressed cleanly.
	*/
	async subscribe(workspaceRoot, listener) {
		const rootReal = await this.resolveRoot(workspaceRoot);
		let entry = this.watches.get(rootReal);
		if (entry === void 0) {
			entry = {
				watcher: null,
				subscribers: /* @__PURE__ */ new Set(),
				pendingFiles: /* @__PURE__ */ new Set(),
				pendingTree: false,
				timer: void 0
			};
			this.watches.set(rootReal, entry);
			try {
				entry.watcher = watch(rootReal, { recursive: true }, (_eventType, filename) => {
					this.handleFsEvent(rootReal, filename);
				});
				entry.watcher.on("error", () => {});
			} catch {
				try {
					entry.watcher = watch(rootReal, (_eventType, filename) => {
						this.handleFsEvent(rootReal, filename);
					});
					entry.watcher.on("error", () => void 0);
				} catch {
					entry.watcher = null;
				}
			}
		}
		entry.subscribers.add(listener);
		return {
			workspaceRoot: rootReal,
			unsubscribe: () => {
				const current = this.watches.get(rootReal);
				if (current === void 0) return;
				current.subscribers.delete(listener);
				if (current.subscribers.size === 0) {
					if (current.timer !== void 0) clearTimeout(current.timer);
					current.watcher?.close();
					this.watches.delete(rootReal);
				}
			}
		};
	}
	notifyTreeChanged(rootReal) {
		const watched = this.watches.get(rootReal);
		if (watched === void 0) return;
		for (const sub of watched.subscribers) sub({ type: "tree-changed" });
	}
	handleFsEvent(rootReal, rawFilename) {
		const watched = this.watches.get(rootReal);
		if (watched === void 0 || rawFilename === null) return;
		const relPosix = toPosix(String(rawFilename)).replace(/^\/+/u, "");
		if (relPosix === "") return;
		if (relPosix.split("/").some((seg) => seg === "" || IGNORED_DIRS.has(seg) || seg.startsWith(".") && seg !== ".")) return;
		if (isMarkdownPath(relPosix)) {
			watched.pendingFiles.add(relPosix);
			watched.pendingTree = true;
		} else return;
		if (watched.timer !== void 0) clearTimeout(watched.timer);
		watched.timer = setTimeout(() => {
			watched.timer = void 0;
			this.flushWatchEvents(rootReal);
		}, WATCH_DEBOUNCE_MS);
	}
	async flushWatchEvents(rootReal) {
		const watched = this.watches.get(rootReal);
		if (watched === void 0) return;
		const files = [...watched.pendingFiles];
		const treeChanged = watched.pendingTree;
		watched.pendingFiles.clear();
		watched.pendingTree = false;
		let emittedExternal = false;
		for (const relPosix of files) {
			const full = join(rootReal, relPosix);
			try {
				const info = await stat(full);
				if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
				const version = sha256Hex(await readFile(full, "utf8"));
				if (this.isSelfWriteEcho(rootReal, relPosix, version)) continue;
				emittedExternal = true;
				const event = {
					type: "file-changed",
					path: relPosix,
					version,
					mtimeMs: info.mtimeMs,
					bytes: info.size
				};
				for (const sub of watched.subscribers) sub(event);
			} catch {
				emittedExternal = true;
			}
		}
		if (treeChanged && emittedExternal) for (const sub of watched.subscribers) sub({ type: "tree-changed" });
	}
	dispose() {
		for (const watched of this.watches.values()) {
			if (watched.timer !== void 0) clearTimeout(watched.timer);
			watched.watcher?.close();
		}
		this.watches.clear();
		this.selfWrites.clear();
	}
};
// src/host/routes.ts
const SSE_HEARTBEAT_MS = 15e3;
const encoder = new TextEncoder();
function json(payload, status = 200) {
	return Response.json(payload, {
		status,
		headers: { "cache-control": "no-store" }
	});
}
function errorResponse(error) {
	if (error instanceof WorkspaceError) return json({
		ok: false,
		error: {
			code: error.code,
			message: error.message,
			...error.currentVersion === void 0 ? {} : { currentVersion: error.currentVersion }
		}
	}, error.status);
	return json({
		ok: false,
		error: {
			code: "internal",
			message: error instanceof Error ? error.message : String(error)
		}
	}, 500);
}
function queryParam(request, name) {
	return new URL(request.url, "http://localhost").searchParams.get(name)?.trim() ?? "";
}
function sseResponse(requestSignal, pluginSignal, workspaceRoot, subscribe) {
	const combined = AbortSignal.any([requestSignal, pluginSignal]);
	let cleanup;
	const stream = new ReadableStream({
		start(controller) {
			let closed = false;
			let heartbeat;
			const close = () => {
				if (closed) return;
				closed = true;
				if (heartbeat !== void 0) clearInterval(heartbeat);
				cleanup?.();
				try {
					controller.close();
				} catch {}
			};
			const send = (event) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
				} catch {
					close();
				}
			};
			if (combined.aborted) {
				close();
				return;
			}
			combined.addEventListener("abort", close, { once: true });
			heartbeat = setInterval(() => {
				try {
					controller.enqueue(encoder.encode(": ping\n\n"));
				} catch {
					close();
				}
			}, SSE_HEARTBEAT_MS);
			heartbeat.unref();
			send({
				type: "hello",
				workspaceRoot
			});
			cleanup = subscribe(send);
		},
		cancel() {
			cleanup?.();
		}
	});
	return new Response(stream, {
		status: 200,
		headers: {
			"content-type": "text/event-stream; charset=utf-8",
			"cache-control": "no-cache, no-transform",
			connection: "keep-alive"
		}
	});
}
function registerRoutes(connection, deps) {
	const disposers = [];
	const requireWorkspace = async (sessionId) => {
		if (sessionId === "") throw new WorkspaceError("missing-session", "sessionId is required", 400);
		const root = await deps.resolveWorkspaceRoot(sessionId);
		if (root === void 0 || root.trim() === "") throw new WorkspaceError("no-workspace", "No workspace directory is bound to this session", 404);
		return root;
	};
	const mount = (path, methods, handler) => {
		disposers.push(connection.fetch.register({
			path,
			methods,
			requestBody: "buffered",
			fetch: async (request) => {
				try {
					return await handler(request);
				} catch (error) {
					return errorResponse(error);
				}
			}
		}));
	};
	mount(ROUTES.files, ["GET"], async (request) => {
		const workspaceRoot = await requireWorkspace(queryParam(request, "sessionId"));
		return json({
			ok: true,
			data: await deps.manager.listMarkdownFiles(workspaceRoot)
		});
	});
	mount(ROUTES.read, ["GET"], async (request) => {
		const workspaceRoot = await requireWorkspace(queryParam(request, "sessionId"));
		const filePath = queryParam(request, "path");
		return json({
			ok: true,
			data: await deps.manager.readMarkdownFile(workspaceRoot, filePath)
		});
	});
	mount(ROUTES.write, ["POST"], async (request) => {
		let body;
		try {
			body = await request.json();
		} catch {
			throw new WorkspaceError("invalid-json", "Request body must be valid JSON", 400);
		}
		if (typeof body.sessionId !== "string" || typeof body.path !== "string" || typeof body.content !== "string") throw new WorkspaceError("invalid-body", "sessionId, path, and content are required strings", 400);
		const workspaceRoot = await requireWorkspace(body.sessionId.trim());
		return json({
			ok: true,
			data: await deps.manager.writeMarkdownFile(workspaceRoot, body.path, body.content, {
				expectedVersion: typeof body.expectedVersion === "string" ? body.expectedVersion : void 0,
				create: body.create === true
			})
		});
	});
	mount(ROUTES.asset, ["GET"], async (request) => {
		const workspaceRoot = await requireWorkspace(queryParam(request, "sessionId"));
		const filePath = queryParam(request, "file");
		const src = queryParam(request, "src");
		const asset = await deps.manager.readRelativeImage(workspaceRoot, filePath, src);
		return new Response(Buffer.from(asset.bytes), {
			status: 200,
			headers: {
				"content-type": asset.mimeType,
				"cache-control": "no-cache"
			}
		});
	});
	mount(ROUTES.uploadImage, ["POST"], async (request) => {
		let body;
		try {
			body = await request.json();
		} catch {
			throw new WorkspaceError("invalid-json", "Request body must be valid JSON", 400);
		}
		if (typeof body.sessionId !== "string" || typeof body.filePath !== "string" || typeof body.fileName !== "string" || typeof body.mimeType !== "string" || typeof body.dataBase64 !== "string") throw new WorkspaceError("invalid-body", "sessionId, filePath, fileName, mimeType, and dataBase64 are required", 400);
		const workspaceRoot = await requireWorkspace(body.sessionId.trim());
		const cleanBase64 = body.dataBase64.replace(/^data:[^;]+;base64,/iu, "").trim();
		const bytes = Buffer.from(cleanBase64, "base64");
		return json({
			ok: true,
			data: await deps.manager.saveRelativeImage(workspaceRoot, body.filePath, {
				fileName: body.fileName,
				mimeType: body.mimeType,
				bytes
			})
		});
	});
	mount(ROUTES.events, ["GET"], async (request) => {
		const workspaceRoot = await requireWorkspace(queryParam(request, "sessionId"));
		let subscription;
		const listeners = /* @__PURE__ */ new Set();
		subscription = await deps.manager.subscribe(workspaceRoot, (event) => {
			for (const listener of listeners) listener(event);
		});
		return sseResponse(request.signal, deps.signal, subscription.workspaceRoot, (send) => {
			listeners.add(send);
			return () => {
				listeners.delete(send);
				subscription?.unsubscribe();
			};
		});
	});
	return () => {
		for (const dispose of disposers) Promise.resolve(dispose()).catch(() => void 0);
	};
}
// src/host/index.ts
const name = PLUGIN_ID;
async function resolveSessionWorkspaceRoot(ctx, sessionId) {
	const liveCwd = ctx.get("sessions")?.get?.(sessionId)?.header?.cwd;
	if (typeof liveCwd === "string" && liveCwd.trim() !== "") return liveCwd;
	const persistence = ctx.get("sessionPersistence");
	if (typeof persistence?.stat === "function") {
		const storedCwd = (await persistence.stat(sessionId).catch(() => void 0))?.header?.cwd;
		if (typeof storedCwd === "string" && storedCwd.trim() !== "") return storedCwd;
	}
	const sandboxPolicy = ctx.get("sandboxPolicy");
	if (typeof sandboxPolicy?.workspaceRoot === "string" && sandboxPolicy.workspaceRoot.trim() !== "") return sandboxPolicy.workspaceRoot;
}
function apply(ctx) {
	const logger = ctx.logger(PLUGIN_ID);
	const lifetime = new AbortController();
	const manager = new MarkdownWorkspaceManager();
	ctx.inject(["connection"], (connCtx) => {
		const connection = connCtx.get("connection");
		if (connection === void 0 || typeof connection.fetch?.register !== "function") return;
		connCtx.effect(() => registerRoutes(connection, {
			manager,
			resolveWorkspaceRoot: (sessionId) => resolveSessionWorkspaceRoot(ctx, sessionId),
			signal: lifetime.signal
		}), `${PLUGIN_ID}: routes`);
	});
	ctx.effect(() => () => {
		lifetime.abort();
		manager.dispose();
	}, `${PLUGIN_ID}: dispose`);
	logger.info("%s host mounted", PLUGIN_ID);
}
export { apply, name };
