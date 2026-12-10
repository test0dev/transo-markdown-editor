export const PRINT_CSS = `
@page {
  size: A4;
  margin: 16mm 15mm 18mm 15mm;
}
@media print {
  html, body {
    background: #ffffff !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .tme-doc {
    max-width: none;
    padding: 0;
  }
  h1, h2, h3, h4, h5, h6 {
    break-after: avoid;
    page-break-after: avoid;
  }
  pre, blockquote, table, figure, img, .tme-math-block {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  thead {
    display: table-header-group;
  }
  tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  a {
    color: #1d4ed8;
  }
}
`.trim()
