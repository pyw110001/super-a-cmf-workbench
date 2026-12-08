# SUPER A 整鞋 CMF 工作台

[打开 GitHub Pages](https://pyw110001.github.io/super-a-cmf-workbench/)

工作台用于评审水雷折、三浦折、吉村折三款概念整鞋。默认打开「设计演进」，从折痕示意定位到 GH 零件、实际剖面和整鞋材质分区。「用这版做 CMF」沿用选中的几何和部位进入 A/B 编辑。三款共用鞋面和 280 × 105 mm 装配边界。

水雷折的腰窗有 1.00× 和 1.12× 两档 GH 零位移几何。在 Rhino 的同一测点 X = 47 mm、Y = −20 mm，净高为 4.532 mm 和 5.076 mm。切换几何时共用 A/B 配方。页面的「查看部位映射」显示 GH 零件、GLB 三角面范围和几何校验值。

「三款同色对照」统一配方、相机和光照，单款 A/B 可按分区调整颜色、织纹、覆膜和胶印。存档含几何、当前步骤和两套配方，可离线重开。CMF 评审支持导出对比 PNG 和用料 CSV。既有鞋底 CMF 与结构工作台项目按存档版号打开。

## 本地运行

使用 Node.js 24。构建生成可直接打开的单文件 HTML，内嵌工作台与模型。

```sh
npm ci
npm run dev
npm test
npm run build
```

构建文件位于 `dist/index.html`。推送到 `main` 后，GitHub Actions 运行测试和构建，并将 `dist` 发布到 Pages。

## 资产

| 构型 | 整鞋 | 分区表 |
| --- | --- | --- |
| 水雷折 | [GLB](src/cmf/assets/super-a-waterbomb-02.glb) | [JSON](src/cmf/assets/super-a-waterbomb-02.json) |
| 水雷折 1.12× | [GLB](src/cmf/assets/super-a-waterbomb-02-h112.glb) | [JSON](src/cmf/assets/super-a-waterbomb-02-h112.json) |
| 三浦折 | [GLB](src/cmf/assets/super-a-miura-01.glb) | [JSON](src/cmf/assets/super-a-miura-01.json) |
| 吉村折 | [GLB](src/cmf/assets/super-a-yoshimura-01.glb) | [JSON](src/cmf/assets/super-a-yoshimura-01.json) |

模型用于形态和工艺评审。折纸草图、实体调校和概念样件的核对口径见[工作台研究说明](docs/waterbomb-research.md)。
