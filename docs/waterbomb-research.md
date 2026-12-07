# Water Bomb 鞋底研究资料

## 设计阶段与核对路线

「折纸草图」使用 v2 共边芯层，沿已有折展分支核对折面和鞋底越界。展开 SVG 或 FOLD 可以直接载入 Origami Simulator。应变图的红色表示距离约束的偏差。判断折展受阻时，结合目标折角是否可达、折面相交和释放路径观察。[Origami Simulator 作者说明](https://amandaghassaei.com/projects/origami_simulator/)

「实体调校」承接 v3 块状中底。v4 的方位角相对原摆位绕竖直轴调整。分区角提供默认值，单块角可覆盖。旋转后，上下连接台沿承托层三角面重新取样。界面的内移读数记录安装时为保留边缘与邻块间隙所用的平面位移。压缩比较固定同一加载中心及目标 4 mm 下压。

下一轮先补折展分支的自交诊断，再安排基准块与旋转块的同材料平压。记录压头、速度、位移、加载和卸载力，以及孔壁接触时的侧视形态。Rhino + Kangaroo 2 适合快速复核找形、体积约束和接触。用实测材料和单块曲线标定有限元模型，再用独立的整底实测验证。[Kangaroo 2 作者示例](https://www.grasshopper3d.com/group/kangaroo/page/kangaroo2-additional-examples) · [FEBio](https://febio.org/)

## 块状中底与原型边界

安踏公开资料将 H1 描述为可见开孔的六折痕 Water Bomb 错列构型。官方侧壁图展示了连接上下边带的折面和三角形斜面，外底图提供了外底与中底开窗的装配参照。工作台以此为依据布置两排带贯通窗口的实体块体，内部中央支撑带、承托界面和堆叠尺寸采用概念样件参数。[安踏 H1 发布资料](https://www.prnewswire.com/news-releases/anta-fold-showcases-structural-innovation-at-paris-design-week-302881946.html) · [安踏官方侧墙与外底照片](https://sg.anta.com/products/anta-fold-men)

首轮样件使用 280 × 105 mm 鞋形、4 mm 留边、后跟 32 mm 与前掌 24 mm 堆叠、3 mm 橡胶外底。每侧沿后跟、中足、前掌放置 2、2、3 块。单块 STL 在压接面外侧找平，导出几何保留真实窗口和斜肋。上、下承托层与块体连接台采用相同的坐标和三角剖分。

压缩采用固定外底和给定的上承托层位移。单块采用平行压接面，整底局部工况以直径 50 mm 的圆区施加竖向位移，并在邻近区域过渡。两段斜肋的中心线沿几何路径内收，有限厚度网格给出孔壁或邻块首次接触位置。局部最小孔喉净距取作用区内的目标分区。比较工况的目标位移为 4 mm，遇到几何限位保留实际位移。

力学标定从同批材料的压缩曲线、单块加载和卸载曲线、侧视变形记录开始。按实测压头、支承、速度和连接条件建立有限元模型，先校准单块，再用独立的整底测量核对位移与力。可用 FEBio 搭建大变形与接触试件。[FEBio 非线性有限元工具](https://febio.org/)

## 铺排与运动学

- 安踏公开资料描述 H1 采用错列的经典六折痕单元，可作为排列方式参考。实际鞋底的内部截面、连接方式和材料参数需要对应样件或原始几何支持。[ANTA FOLD 发布资料](https://www.prnewswire.com/news-releases/anta-fold-showcases-structural-innovation-at-paris-design-week-302881946.html)
- Chen 等人分析了六折痕 Water Bomb 的共边兼容条件、对称折展分支和厚板约束。v2 工作台采用相邻排镜像的周期构造，共用折展参数，用于平面芯层与分区渐变几何。[Symmetric Waterbomb Origami](https://pmc.ncbi.nlm.nih.gov/articles/PMC4950188/)
- Chudoba 等人给出了从单元几何推导整片折纸壳的解析方法，可用于对照单元与整体几何的关系。论文的薄壳构造和本项目的压板边界各有独立假设。[Waterbomb 芯层运动学研究](https://zenodo.org/records/6759486)

## 可复用工具

### Origami Simulator 与 FOLD

MIT 授权。原项目包含连续 Waterbomb 的 SVG 样例，可用于核对山谷折和展开关系，FOLD 用于交换具有共享顶点、折边和折角的数据。作者对自由折叠的演示观察到了卷曲，压板、支承和鞋形留边因此作为本项目的安装条件单独定义。[官方 Waterbomb 样例](https://github.com/amandaghassaei/OrigamiSimulator/blob/903ef27afcec7113390659935ae884798ed27188/assets/Tessellations/waterbomb.svg) · [项目演示](https://amandaghassaei.com/projects/origami_simulator/) · [FOLD 规范](https://github.com/edemaine/fold/blob/main/doc/spec.md)

### Crane

Rhino / Grasshopper 折纸设计工具。论文演示了约束找形、刚性折叠和厚板铰链，适合探索制样截面与板件连接。论文所列 GitHub 入口在调研时未能复核，以下使用作者页面作为参考。[Crane 作者项目页](https://narumi.me/crane/)

### SWOMPS 与 MERLIN2

适合下一阶段的离线试件对照。SWOMPS 有柔性折痕、板间接触和位移控制，MERLIN2 可用杆铰简化描述折面和折痕。输出的力学量依赖所输入的材料、连接和加载条件。[SWOMPS 代码与文档](https://github.com/zzhuyii/OrigamiSimulator) · [MERLIN2 作者资料](https://paulino.scholar.princeton.edu/software/origami-mechanics)

## 连接、试件与标定

- Bai 等人的管状胞元试验比较了折角、壁厚和层数等参数，用于建立载荷与位移的关系。可借鉴试件变量和准静态压缩方法，报告的力与吸能值对应论文中的结构、材料和工况。[Water Bomb 胞元压缩试验](https://doi.org/10.1016/j.taml.2024.100509)
- 连接材料的研究考察了相邻单元之间的薄片材料如何改变初始峰值力、吸能和负刚度。它提供了连接件标定项目，适用对象是研究中采用的管状折纸试件。[相邻单元连接材料研究](https://doi.org/10.1016/j.istruc.2025.108658)
- 实物对照需要芯层截面与厚度、折痕和上下底层的连接方式、材料曲线，以及同工况的单块和整底压缩数据。记录压板尺寸和速度、支承及摩擦条件，并测量高度变化、首个接触位置和加载卸载曲线。应先用单块样件标定，再用整底试验核对。

## v2 共边模型的核对口径

覆盖率为初始折面俯视投影占留边内可用区域的比例。分区密度通过改变展开纵向半列距实现，跨分区作两个相邻半列宽度的渐变。零厚度刚性折面的共边长度贯穿整个几何分支。压缩引起的横向滑移及外底越界在视窗内分别显示。模板比较使用共同的 4 mm 自由下压量。
