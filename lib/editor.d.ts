import { ReactNode, RefObject } from "react";
import { Editor, Editor as Editor$1, Extensions, Extensions as Extensions$1 } from "@tiptap/react";
import "@tiptap/pm/state";
import { Extension, Mark, Node as Node$1, ResizableNodeViewDirection } from "@tiptap/core";
import { Node as Node$2 } from "@tiptap/pm/model";
interface TiptapMarkdownEditorProps {
  readonly filePath: string;
  readonly content: string;
  /** Incremented only when disk content arrives externally (initial load or SSE external sync). */
  readonly externalRevision: number;
  readonly showToolbar: boolean;
  readonly canQuote: boolean;
  readonly resolveImage?: (source: string) => string | undefined;
  readonly onUploadImage?: (file: File) => Promise<string>;
  readonly onChange: (markdown: string) => void;
  readonly onQuoteToChat: (selectedText: string, instruction: string) => boolean;
  /** Additional Tiptap extensions merged into `createMarkdownExtensions`. */
  readonly extraExtensions?: Extensions$1;
  /** Invoked when the underlying Tiptap Editor instance becomes ready or is destroyed (`null`). */
  readonly onEditorReady?: (editor: Editor$1 | null) => void;
  /** Optional extra controls rendered at the end of the editor toolbar. */
  readonly toolbarSlot?: ReactNode;
  /** When true, renders a strict single-row compact formatting toolbar without wrapping. */
  readonly compactToolbar?: boolean;
}
declare function TiptapMarkdownEditor({ filePath, content, externalRevision, showToolbar, canQuote, resolveImage, onUploadImage, onChange, onQuoteToChat, extraExtensions, onEditorReady, toolbarSlot, compactToolbar }: TiptapMarkdownEditorProps): import("react").JSX.Element;
// Adapted from
// - https://katex.org/docs/options
// - https://katex.org/docs/api
// - https://katex.org/docs/error
// for v0.16.11 on 2024/12/01
// with some references from https://www.npmjs.com/package/@types/katex
/**
 * For the `trust` option in `KatexOptions`, a custom function
 * `handler(context)` can be provided to customize behavior depending on the
 * context (command, arguments e.g. a URL, etc.)
 * @see https://katex.org/docs/options
 */
type TrustContext = {
  command: "\\url";
  url: string;
  protocol?: string;
} | {
  command: "\\href";
  url: string;
  protocol?: string;
} | {
  command: "\\includegraphics";
  url: string;
  protocol?: string;
} | {
  command: "\\htmlClass";
  class: string;
} | {
  command: "\\htmlId";
  id: string;
} | {
  command: "\\htmlStyle";
  style: string;
} | {
  command: "\\htmlData";
  attributes: Record<string, string>;
};
type Catcodes = Record<string, number>;
interface Lexer {
  input: string;
  tokenRegex: RegExp;
  settings: Required<KatexOptions>;
  catcodes: Catcodes;
}
interface SourceLocation {
  start: number;
  end: number;
  lexer: Lexer;
}
interface Token {
  text: string;
  loc: SourceLocation | undefined;
  noexpand?: boolean;
  treatAsRelax?: boolean;
}
type StrictFunction = (errorCode: "unknownSymbol" | "unicodeTextInMathMode" | "mathVsTextUnits" | "commentAtEnd" | "htmlExtension" | "newLineInDisplayMode", errorMsg: string, token: Token) => boolean | "error" | "warn" | "ignore" | undefined;
/**
 * Options for `katex.render` and `katex.renderToString`.
 * @see https://katex.org/docs/options
 */
interface KatexOptions {
  /**
   * If `true` the math will be rendered in display mode.
   * If `false` the math will be rendered in inline mode.
   * @see https://katex.org/docs/options
   *
   * @default false
   */
  displayMode?: boolean;
  /**
   * Determines the markup language of the output. The valid choices are:
   * - `html`: Outputs KaTeX in HTML only.
   * - `mathml`: Outputs KaTeX in MathML only.
   * - `htmlAndMathml`: Outputs HTML for visual rendering and includes MathML
   * for accessibility.
   *
   * @default "htmlAndMathml"
   */
  output?: "html" | "mathml" | "htmlAndMathml";
  /**
   * If `true`, display math has `\tag`s rendered on the left instead of the
   * right, like `\usepackage[leqno]{amsmath}` in LaTeX.
   *
   * @default false
   */
  leqno?: boolean;
  /**
   * If `true`, display math renders flush left with a `2em` left margin,
   * like `\documentclass[fleqn]` in LaTeX with the `amsmath` package.
   *
   * @default false
   */
  fleqn?: boolean;
  /**
   * If `true`, KaTeX will throw a `ParseError` when it encounters an
   * unsupported command or invalid LaTeX.
   * If `false`, KaTeX will render unsupported commands as text, and render
   * invalid LaTeX as its source code with hover text giving the error, in
   * the color given by `errorColor`.
   *
   * @default true
   */
  throwOnError?: boolean;
  /**
   * A color string given in the format `"#XXX"` or `"#XXXXXX"`. This option
   * determines the color that unsupported commands and invalid LaTeX are
   * rendered in when `throwOnError` is set to `false`.
   *
   * @default "#cc0000"
   */
  errorColor?: string;
  /**
   * A collection of custom macros.
   * @see https://katex.org/docs/options
   */
  macros?: Record<string, string | object | ((macroExpander: object) => string | object)>;
  /**
   * Specifies a minimum thickness, in ems, for fraction lines, `\sqrt` top
   * lines, `{array}` vertical lines, `\hline`, `\hdashline`, `\underline`,
   * `\overline`, and the borders of `\fbox`, `\boxed`, and `\fcolorbox`.
   * The usual value for these items is `0.04`, so for `minRuleThickness`
   * to be effective it should probably take a value slightly above `0.04`,
   * say `0.05` or `0.06`. Negative values will be ignored.
   */
  minRuleThickness?: number;
  /**
   * In early versions of both KaTeX (<0.8.0) and MathJax, the `\color`
   * function expected the content to be a function argument, as in
   * `\color{blue}{hello}`. In current KaTeX, `\color` is a switch, as in
   * `\color{blue}` hello. This matches LaTeX behavior. If you want the old
   * `\color` behavior, set option colorIsTextColor to true.
   */
  colorIsTextColor?: boolean;
  /**
   * All user-specified sizes, e.g. in `\rule{500em}{500em}`, will be capped
   * to `maxSize` ems. If set to `Infinity` (the default), users can make
   * elements and spaces arbitrarily large.
   *
   * @default Infinity
   */
  maxSize?: number;
  /**
   * Limit the number of macro expansions to the specified number, to prevent
   * e.g. infinite macro loops. `\edef` expansion counts all expanded tokens.
   * If set to `Infinity`, the macro expander will try to fully expand as in
   * LaTeX.
   *
   * @default 1000
   */
  maxExpand?: number;
  /**
   * If `false` or `"ignore"`, allow features that make writing LaTeX
   * convenient but are not actually supported by (Xe)LaTeX
   * (similar to MathJax).
   * If `true` or `"error"` (LaTeX faithfulness mode), throw an error for any
   * such transgressions.
   * If `"warn"` (the default), warn about such behavior via `console.warn`.
   * Provide a custom function `handler(errorCode, errorMsg, token)` to
   * customize behavior depending on the type of transgression (summarized by
   * the string code `errorCode` and detailed in `errorMsg`); this function
   * can also return `"ignore"`, `"error"`, or `"warn"` to use a built-in
   * behavior.
   * @see https://katex.org/docs/options
   *
   * @default "warn"
   */
  strict?: boolean | "ignore" | "warn" | "error" | StrictFunction;
  /**
   * If `false` (do not trust input), prevent any commands like
   * `\includegraphics` that could enable adverse behavior, rendering them
   * instead in `errorColor`.
   * If `true` (trust input), allow all such commands.
   * Provide a custom function `handler(context)` to customize behavior
   * depending on the context (command, arguments e.g. a URL, etc.).
   * @see https://katex.org/docs/options
   *
   * @default false
   */
  trust?: boolean | ((context: TrustContext) => boolean);
  /**
   * Run KaTeX code in the global group. As a consequence, macros defined at
   * the top level by `\def` and `\newcommand` are added to the macros
   * argument and can be used in subsequent render calls. In LaTeX,
   * constructs such as `\begin{equation}` and `$$` create a local group and
   * prevent definitions other than `\gdef` from becoming visible outside of
   * those blocks, so this is KaTeX's default behavior.
   *
   * @default false
   */
  globalGroup?: boolean;
}
//#region src/extensions/BlockMath.d.ts
/**
 * Configuration options for the BlockMath extension.
 */
type BlockMathOptions = {
  /**
   * KaTeX specific options
   * @see https://katex.org/docs/options.html
   * @example
   * ```ts
   * katexOptions: {
   *   displayMode: true,
   *   throwOnError: false,
   * },
   */
  katexOptions?: KatexOptions;
  /**
   * Optional click handler for block math nodes.
   * Called when a user clicks on a block math expression in the editor.
   *
   * @param node - The ProseMirror node representing the block math element
   * @param pos - The position of the node within the document
   * @example
   * ```ts
   * onClick: (node, pos) => {
   *   console.log('Block math clicked:', node.attrs.latex, 'at position:', pos)
   * },
   * ```
   */
  onClick?: (node: Node$2, pos: number) => void;
};
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    insertBlockMath: {
      /**
       * Inserts a math block node with LaTeX string.
       * @param options - Options for inserting block math.
       * @returns ReturnType
       */
      insertBlockMath: (options: {
        latex: string;
        pos?: number;
      }) => ReturnType;
      /**
       * Deletes a block math node.
       * @returns ReturnType
       */
      deleteBlockMath: (options?: {
        pos?: number;
      }) => ReturnType;
      /**
       * Update block math node with optional LaTeX string.
       * @param options - Options for updating block math.
       * @returns ReturnType
       */
      updateBlockMath: (options?: {
        latex: string;
        pos?: number;
      }) => ReturnType;
    };
  }
}
//#endregion
//#region src/extensions/InlineMath.d.ts
/**
 * Configuration options for the InlineMath extension.
 */
type InlineMathOptions = {
  /**
   * KaTeX specific options
   * @see https://katex.org/docs/options.html
   * @example
   * ```ts
   * katexOptions: {
   *   displayMode: false,
   *   throwOnError: false,
   *   macros: {
   *     '\\RR': '\\mathbb{R}',
   *     '\\ZZ': '\\mathbb{Z}'
   *   }
   * }
   * ```
   */
  katexOptions?: KatexOptions;
  /**
   * Optional click handler for inline math nodes.
   * Called when a user clicks on an inline math expression in the editor.
   *
   * @param node - The ProseMirror node representing the inline math element
   * @param pos - The position of the node within the document
   * @example
   * ```ts
   * onClick: (node, pos) => {
   *   console.log('Inline math clicked:', node.attrs.latex, 'at position:', pos)
   * }
   * ```
   */
  onClick?: (node: Node$2, pos: number) => void;
};
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inlineMath: {
      /**
       * Insert a inline math node with LaTeX string.
       * @param options - Options for inserting inline math.
       * @returns ReturnType
       */
      insertInlineMath: (options: {
        latex: string;
        pos?: number;
      }) => ReturnType;
      /**
       * Delete an inline math node.
       * @returns ReturnType
       */
      deleteInlineMath: (options?: {
        pos?: number;
      }) => ReturnType;
      /**
       * Update inline math node with optional LaTeX string.
       * @param options - Options for updating inline math.
       * @returns ReturnType
       */
      updateInlineMath: (options?: {
        latex?: string;
        pos?: number;
      }) => ReturnType;
    };
  }
}
//#region src/subscript.d.ts
interface SubscriptExtensionOptions {
  /**
   * HTML attributes to add to the subscript element.
   * @default {}
   * @example { class: 'foo' }
   */
  HTMLAttributes: Record<string, any>;
}
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    subscript: {
      /**
       * Set a subscript mark
       * @example editor.commands.setSubscript()
       */
      setSubscript: () => ReturnType;
      /**
       * Toggle a subscript mark
       * @example editor.commands.toggleSubscript()
       */
      toggleSubscript: () => ReturnType;
      /**
       * Unset a subscript mark
       * @example editor.commands.unsetSubscript()
       */
      unsetSubscript: () => ReturnType;
    };
  }
}
//#region src/superscript.d.ts
interface SuperscriptExtensionOptions {
  /**
   * HTML attributes to add to the superscript element.
   * @default {}
   * @example { class: 'foo' }
   */
  HTMLAttributes: Record<string, any>;
}
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    superscript: {
      /**
       * Set a superscript mark
       * @example editor.commands.setSuperscript()
       */
      setSuperscript: () => ReturnType;
      /**
       * Toggle a superscript mark
       * @example editor.commands.toggleSuperscript()
       */
      toggleSuperscript: () => ReturnType;
      /**
       * Unset a superscript mark
       *  @example editor.commands.unsetSuperscript()
       */
      unsetSuperscript: () => ReturnType;
    };
  }
}
//#region src/horizontal-rule.d.ts
interface HorizontalRuleOptions {
  /**
   * The HTML attributes for a horizontal rule node.
   * @default {}
   * @example { class: 'foo' }
   */
  HTMLAttributes: Record<string, any>;
  /**
   * The default type to insert after the horizontal rule.
   * @default "paragraph"
   * @example "heading"
   */
  nextNodeType: string;
}
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    horizontalRule: {
      /**
       * Add a horizontal rule
       * @example editor.commands.setHorizontalRule()
       */
      setHorizontalRule: () => ReturnType;
    };
  }
}
/** Block LaTeX math (`$$...$$` and `\[...\]`) rendered with KaTeX in display mode. */
declare const MarkdownBlockMath: import("@tiptap/core").Node<BlockMathOptions, any>;
/** Inline LaTeX math (`$...$` and `\(...\)`) without false-positive currency matching. */
declare const MarkdownInlineMath: import("@tiptap/core").Node<InlineMathOptions, any>;
/** Subscript mark with lossless HTML-tag Markdown serialization (`<sub>...</sub>`). */
declare const MarkdownSubscript: import("@tiptap/core").Mark<SubscriptExtensionOptions, any>;
/** Superscript mark with lossless HTML-tag Markdown serialization (`<sup>...</sup>`). */
declare const MarkdownSuperscript: import("@tiptap/core").Mark<SuperscriptExtensionOptions, any>;
/** Named-import HorizontalRule extension (avoids CJS default-interop issues). */
declare const MarkdownHorizontalRule: import("@tiptap/core").Node<HorizontalRuleOptions, any>;
interface MarkdownExtensionOptions {
  readonly placeholder?: string;
  readonly resolveImage?: (source: string) => string | undefined;
  readonly uploadImage?: (file: File) => Promise<string>;
  readonly onMathClick?: (kind: 'inline' | 'block', node: Node$2, pos: number) => void;
  readonly extraExtensions?: Extensions$1;
}
declare function createMarkdownExtensions({ placeholder, resolveImage, uploadImage, onMathClick, extraExtensions }?: MarkdownExtensionOptions): Extensions$1;
interface SelectionQuotePopoverProps {
  readonly editor: Editor$1 | null;
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly filePath: string;
  readonly markdownSource: string;
  readonly canQuote: boolean;
  readonly onQuoteToChat: (selectedText: string, instruction: string) => boolean;
}
declare function SelectionQuotePopover({ editor, containerRef, filePath, markdownSource, canQuote, onQuoteToChat }: SelectionQuotePopoverProps): import("react").JSX.Element | null;
//#region src/image.d.ts
interface ImageOptions {
  /**
   * Controls if the image node should be inline or not.
   * @default false
   * @example true
   */
  inline: boolean;
  /**
   * Controls if base64 images are allowed. Enable this if you want to allow
   * base64 image urls in the `src` attribute.
   * @default false
   * @example true
   */
  allowBase64: boolean;
  /**
   * HTML attributes to add to the image element.
   * @default {}
   * @example { class: 'foo' }
   */
  HTMLAttributes: Record<string, any>;
  /**
   * Controls if the image should be resizable and how the resize is configured.
   * @default false
   * @example { directions: { top: true, right: true, bottom: true, left: true, topLeft: true, topRight: true, bottomLeft: true, bottomRight: true }, minWidth: 100, minHeight: 100 }
   */
  resize: {
    enabled: boolean;
    directions?: ResizableNodeViewDirection[];
    minWidth?: number;
    minHeight?: number;
    alwaysPreserveAspectRatio?: boolean;
  } | false;
}
interface SetImageOptions {
  src: string;
  alt?: string;
  title?: string;
  width?: number;
  height?: number;
}
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    image: {
      /**
       * Add an image
       * @param options The image attributes
       * @example
       * editor
       *   .commands
       *   .setImage({ src: 'https://tiptap.dev/logo.png', alt: 'tiptap', title: 'tiptap logo' })
       */
      setImage: (options: SetImageOptions) => ReturnType;
    };
  }
}
/** A display-only resolver; the editor retains authored image destinations in its document. */
declare const ImageSourceContext: import("react").Context<((source: string) => string | undefined) | undefined>;
/** Change only the displayed image URL, leaving Markdown serialization unchanged. */
declare const ResolvedImage: import("@tiptap/core").Node<ImageOptions & {
  resolveImage?: ((source: string) => string | undefined) | undefined;
}, any>;
/** Native DSH composer QuoteSummary shape (matches @deepseek-ai/dsh-client-ui-primitives). */
interface QuoteSummary {
  readonly label: string;
  readonly title: string;
  readonly detail?: string;
  readonly body: string;
}
/** Standard session-scoped composer action face provided by DSH ui-conversation. */
interface SessionInputActionsLike {
  insertQuote(text: string, summary?: QuoteSummary): boolean;
  captureInsertion(): {
    start: number;
    end: number;
    draftRev: number;
  };
  insertText(text: string, span: {
    start: number;
    end: number;
    draftRev: number;
  }): boolean;
}
interface LineRange {
  readonly start: number;
  readonly end: number;
}
interface SelectionQuoteDraft {
  readonly quoteText: string;
  readonly summary: QuoteSummary;
  readonly instruction: string;
  readonly lineRange: LineRange | undefined;
}
/**
 * Locate the 1-based line range of `selectedText` inside the raw Markdown `source`.
 * Tries exact substring search first, then falls back to markdown-stripped line matching.
 */
declare function findLineRangeInMarkdown(source: string, selectedText: string): LineRange | undefined;
declare function formatLineRange(range: LineRange | undefined): string | undefined;
/**
 * Build a native DSH Quote payload + optional composer instruction text
 * from a Markdown editor selection.
 */
declare function buildSelectionQuoteDraft(params: {
  readonly filePath: string;
  readonly markdownSource: string;
  readonly selectedText: string;
  readonly instruction?: string;
}): SelectionQuoteDraft;
/**
 * Insert the selection as a native DSH quote chip into the main session composer
 * without auto-submitting, so the user can review/edit and send manually.
 */
declare function insertSelectionQuoteIntoChat(inputActions: SessionInputActionsLike | undefined, draft: SelectionQuoteDraft): boolean;
export { type Editor, type Extensions, ImageSourceContext, type LineRange, MarkdownBlockMath, type MarkdownExtensionOptions, MarkdownHorizontalRule, MarkdownInlineMath, MarkdownSubscript, MarkdownSuperscript, type QuoteSummary, ResolvedImage, type SelectionQuoteDraft, SelectionQuotePopover, type SelectionQuotePopoverProps, type SessionInputActionsLike, TiptapMarkdownEditor, type TiptapMarkdownEditorProps, buildSelectionQuoteDraft, createMarkdownExtensions, findLineRangeInMarkdown, formatLineRange, insertSelectionQuoteIntoChat };