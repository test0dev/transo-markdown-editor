# Full Markdown Coverage Test — PDB 1CRN &amp; Scientific Report

**条目标题**：WATER STRUCTURE OF A HYDROPHOBIC PROTEIN AT ATOMIC RESOLUTION. PENTAGON RINGS OF WATER MOLECULES IN CRYSTALS OF CRAMBIN

> 这是一份用于全量测试 Tiptap Markdown 编辑器渲染与往返序列化的综合文档，覆盖标题、行内格式、GFM 表格（含对齐与行内代码/公式）、LaTeX 行内与块级公式、嵌套列表、任务清单、多级引用、代码块、分隔线、图片、自动链接及化学上下标。

---

## 1. Headings Hierarchy (H1–H6)

### Level 3 Heading — 三级标题

#### Level 4 Heading — 四级标题

##### Level 5 Heading — 五级标题

###### Level 6 Heading — 六级标题

## 2. Inline Formatting, CJK &amp; Escaped Literals

普通段落包含 **粗体（Bold）**、*斜体（Italic）*、***粗斜体（Bold Italic）***、~~删除线（Strikethrough）~~、==高亮（Highlight）==、行内代码 `` `1CRN.pdb` ``，以及化学式上下标 H<sub>2</sub>O、Ca<sup>2+</sup>、1.81 Å<sup>3</sup>·Da<sup>-1</sup>。

- 显式链接：[RCSB PDB 1CRN](https://www.rcsb.org/structure/1CRN)
- GFM 自动链接：[https://files.rcsb.org/download/1CRN.pdb](https://files.rcsb.org/download/1CRN.pdb)
- 货币字面量（不应被误判为公式）：试剂预算为 $100 至 $250，单次运行成本 $12.50。

## 3. GFM Tables

### 3.1 Key-Value Table (1CRN Entry Facts)


| 项目                 | 内容                                                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| PDB ID / 分类        | 1CRN；PLANT PROTEIN                                                                                                            |
| 实验方法               | X 射线衍射（X-RAY DIFFRACTION）                                                                                                     |
| 分辨率                | 1.50 Å                                                                                                                        |
| 来源物种               | *Crambe hispanica* subsp. *abyssinica*（NCBI TaxID 3721）                                                                       |
| 空间群                | P 1 2₁ 1（No. 4），Z = 2                                                                                                         |
| 晶胞参数               | a = 40.96 Å，b = 18.65 Å，c = 22.52 Å；α = γ = 90.00°，β = 90.77°                                                                 |
| 溶剂含量 / Matthews 系数 | 32.16 % / 1.81 Å³·Da⁻¹                                                                                                        |
| 主要文献               | Teeter MM. *Water structure of a hydrophobic protein at atomic resolution.* **Proc Natl Acad Sci USA** 1984;81(19):6014–6018. |
| 过滤表达式              | `` `chain == 'A' \| bfactor < 20` ``                                                                                          |


### 3.2 Aligned Scientific Comparison Table (with Inline Math)


| Ligand ID | Target Affinity         | $\Delta G^\circ$ (kcal/mol) | MW (Da) | Status      |
| :--------- | :-----------------------: | ---------------------------: | -------: | :-----------: |
| `ATV-01`  | $K_i = 1.4\,\text{nM}$  | -12.1                       | 558.64  | ==Lead==    |
| `ATV-02`  | $K_i = 8.9\,\text{nM}$  | -11.0                       | 572.67  | Active      |
| `ATV-03`  | $K_i > 10\,\mu\text{M}$ | -6.8                        | 544.61  | ~~Dropped~~ |


## 4. LaTeX Mathematics (Inline &amp; Display)

### 4.1 Inline Math

吉布斯自由能关系为 $\Delta G^\circ = \Delta H^\circ - T\Delta S^\circ = -RT \ln K_d$；同一行可包含多个公式：$a = 40.96\,\text{\AA}$ 与 $b = 18.65\,\text{\AA}$。同时也支持 TeX 行内定界符：$R_{\text{work}} = \frac{\sum ||F_o| - |F_c||}{\sum |F_o|}$。

### 4.2 Display Math (Multi-Line `$$...$$`)

$$
F(\mathbf{h}) = \sum_{j=1}^{N} f_j(\mathbf{h}) \exp\!\left(2\pi i \, \mathbf{h} \cdot \mathbf{x}_j\right) \exp\!\left(-B_j \frac{\sin^2 \theta}{\lambda^2}\right)
$$

$$
\begin{aligned}
\frac{\partial \rho}{\partial t} + \nabla \cdot (\rho \mathbf{v}) &= 0 \\
M &= \begin{pmatrix} a & b\cos\gamma & c\cos\beta \\ 0 & b\sin\gamma & c\frac{\cos\alpha - \cos\beta\cos\gamma}{\sin\gamma} \\ 0 & 0 & \frac{V}{ab\sin\gamma} \end{pmatrix}
\end{aligned}
$$

### 4.3 Single-Line Display &amp; TeX `\[...\]`

$$
V_M = \frac{V_{\text{cell}}}{Z \cdot M_w}
$$

$$
P(\theta \mid D) = \frac{P(D \mid \theta) P(\theta)}{P(D)}
$$

## 5. Lists &amp; Task Lists

### 5.1 Unordered &amp; Nested Lists

- 蛋白质二级结构
  - 2 段 α 螺旋（Ile7–Pro19、Glu23–Thr30）
  - 1 个 β 折叠（Thr1–Cys4 对 Cys32–Ile35）
- 二硫键网络
  - Cys3–Cys40
  - Cys4–Cys32
  - Cys16–Cys26

### 5.2 Ordered List

1. 下载官方坐标文件 `1CRN.pdb`
2. 核对 SHA-256 校验和与元数据
   1. 检查 `CRYST1` 晶胞参数
   2. 检查 `SEQRES` 与 `ATOM` 残基数一致
3. 生成结构总结报告

### 5.3 Task List

- [x] 验证 GFM 表格解析与往返序列化
- [x] 验证 KaTeX 行内与块级公式渲染
  - [x] 支持 `$...$` 与 `$$...$$`
  - [x] 支持 `\(...\)` 与 `\[...\]`
- [ ] 待补充交互式表格行列工具栏

## 6. Blockquotes

> Crambin 是来自埃塞俄比亚芥（*Crambe hispanica* subsp. *abyssinica*）种子的 46 残基小型疏水蛋白，分辨率为 $1.50\,\text{\AA}$。
>
> > 嵌套引用：该坐标文件仅包含 327 个蛋白原子，不含水分子或 `HETATM` 配体记录。

## 7. Fenced Code Blocks

```python
import hashlib
from pathlib import Path

def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()
```

```json
{
  "pdb_id": "1CRN",
  "resolution_angstrom": 1.5,
  "residues": 46,
  "atoms": 327,
  "disulfide_bonds": 3
}
```

```bash
curl -sSfL https://files.rcsb.org/download/1CRN.pdb -o 1CRN.pdb
```

## 8. Images

![Embedded SVG badge](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAiIGhlaWdodD0iMjgiPjxyZWN0IHdpZHRoPSIxMjAiIGhlaWdodD0iMjgiIHJ4PSI2IiBmaWxsPSIjMWY2ZjYzIi8+PHRleHQgeD0iNjAiIHk9IjE4IiBmaWxsPSIjZmZmIiBmb250LWZhbWlseT0ic2Fucy1zZXJpZiIgZm9udC1zaXplPSIxMiIgdGV4dC1hbmNob3I9Im1pZGRsZSI+MUNSTiAxLjUwIMOFPC90ZXh0Pjwvc3ZnPg==)

![Local relative figure](figures/crambin-water-pentagon.png)

