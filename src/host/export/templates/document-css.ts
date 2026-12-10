export const DOCUMENT_CSS = `
:root {
  color-scheme: light;
}
* {
  box-sizing: border-box;
}
html, body {
  margin: 0;
  padding: 0;
  background: #ffffff;
  color: #18181b;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 14.5px;
  line-height: 1.72;
  -webkit-font-smoothing: antialiased;
}
.tme-doc {
  max-width: 820px;
  margin: 0 auto;
  padding: 40px 36px 56px;
}
h1, h2, h3, h4, h5, h6 {
  margin: 1.45em 0 0.55em;
  font-weight: 700;
  line-height: 1.3;
  color: #0f172a;
}
h1 {
  font-size: 1.9em;
  padding-bottom: 0.35em;
  border-bottom: 1.5px solid #e2e8f0;
  margin-top: 0;
}
h2 {
  font-size: 1.45em;
  padding-bottom: 0.2em;
  border-bottom: 1px solid #f1f5f9;
}
h3 { font-size: 1.2em; }
h4 { font-size: 1.05em; }
p {
  margin: 0.65em 0;
}
a {
  color: #2563eb;
  text-decoration: underline;
  text-underline-offset: 2px;
}
strong { font-weight: 650; }
mark {
  background: #fef08a;
  padding: 0.08em 0.25em;
  border-radius: 3px;
}
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  font-size: 0.88em;
  background: #f1f5f9;
  color: #0f172a;
  padding: 0.14em 0.38em;
  border-radius: 4px;
}
pre {
  margin: 1em 0;
  padding: 14px 16px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  overflow-x: auto;
  line-height: 1.55;
}
pre code {
  background: transparent;
  padding: 0;
  border-radius: 0;
  font-size: 0.86em;
  color: #1e293b;
}
blockquote {
  margin: 1em 0;
  padding: 10px 16px;
  border-left: 4px solid #2563eb;
  background: #f8fafc;
  border-radius: 0 6px 6px 0;
  color: #334155;
}
blockquote > :first-child { margin-top: 0; }
blockquote > :last-child { margin-bottom: 0; }
ul, ol {
  margin: 0.65em 0;
  padding-left: 1.65em;
}
li {
  margin: 0.25em 0;
}
li input[type="checkbox"] {
  margin-right: 0.45em;
  accent-color: #2563eb;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 1.1em 0;
  font-size: 0.92em;
}
th, td {
  border: 1px solid #cbd5e1;
  padding: 8px 12px;
  vertical-align: top;
}
thead th {
  background: #f1f5f9;
  font-weight: 650;
  color: #0f172a;
}
tbody tr:nth-child(even) {
  background: #fafafa;
}
hr {
  border: none;
  border-top: 1px solid #cbd5e1;
  margin: 1.5em 0;
}
img {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
  display: block;
  margin: 0.9em 0;
}
.tme-math-inline {
  font-family: "Cambria Math", "STIX Two Math", "Times New Roman", serif;
  font-style: italic;
  background: #f8fafc;
  padding: 0.05em 0.3em;
  border-radius: 4px;
  color: #0f172a;
}
.tme-math-block {
  margin: 1em 0;
  padding: 12px 16px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  text-align: center;
  font-family: "Cambria Math", "STIX Two Math", "Times New Roman", serif;
  font-size: 1.08em;
  color: #0f172a;
  overflow-x: auto;
}
.tme-mermaid-diagram {
  margin: 1.1em 0;
  padding: 14px 16px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  display: flex;
  justify-content: center;
  overflow-x: auto;
  break-inside: avoid;
  page-break-inside: avoid;
}
.tme-mermaid-diagram svg {
  max-width: 100%;
  height: auto;
}
`.trim()
