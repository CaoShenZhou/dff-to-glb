# MeshShift · DFF + TXD 转 GLB

将 GTA 人物 MOD 的 PC 版 RenderWare 网格和贴图合并为 GLB 2.0。可直接离线运行，文件不会上传。转换器和预览器打包在同一个 HTML 文件中。

## 快速开始

1. 使用新版 Chrome 或 Edge 打开 [dist/index.html](dist/index.html)。这个文件可以单独复制、改名并运行。
2. 把一组 `player.dff` 和 `player.txd` 一起拖入页面，也可以分开选择。请先解压 ZIP、7z 等压缩包。
3. 确认输出文件名和「保留骨骼与蒙皮」选项，点击「开始转换」。没有 TXD 时会导出无贴图模型。
4. 在预览区左键旋转、右键平移、滚轮缩放，双击可重置。点击「下载 GLB」保存文件。关闭页面前请保存结果。

## 批量转换

同名文件放在不同子目录中，拖入整个父文件夹，或点击「导入文件夹」。多组结果可在队列内切换预览、单独下载，或通过「打包下载 ZIP」保存所有成功的结果。

| 模型路径 | 贴图路径 | 输出示例 |
| --- | --- | --- |
| 人物/灰色/player.dff | 人物/灰色/player.txd | 灰色.glb |
| 人物/黑色/player.dff | 人物/黑色/player.txd | 黑色.glb |
| 道具/helmet.dff | 道具/helmet.txd | helmet.glb |

每个目录独立匹配，优先使用同名 TXD。仅有一份 TXD 时，允许目录内多个 DFF 共用。出现多个不能确定的候选时跳过该组。重名输出自动加数字后缀。转换队列在内存中保存，已有结果达到 768 MB 时不再转换后续任务，大批量请分次导入。

## 支持范围

- PC 版 RenderWare Clump、Frame List、非原生 Geometry、材质、Bin Mesh、Skin 和 HAnim。导出第一套 UV、法线、顶点色、材质、骨骼层级和每顶点最多四个权重。
- D3D8 / D3D9 纹理字典，常用 DXT1、DXT3、DXT5、部分未压缩和调色板格式。使用最高分辨率贴图，转换成内嵌 PNG。透明贴图采用 Alpha Mask。
- 针对站立角色，将最长轴转成 Y 轴并让脚底落在地面。横向展开的角色、道具或车辆可能需要在建模软件中调整朝向。
- 不包含动画、碰撞体、游戏专用着色器、额外 UV 通道、主机原生网格和压缩包解压。贴图缺失时请根据提示核对材质名。
- 3D 预览需要 WebGL 2。关闭硬件加速导致预览不可用时仍可下载转换结果。

## 开发

使用 Node.js 22 构建与测试，无需安装 npm 依赖。修改代码后从项目目录执行以下命令。

```sh
node build.cjs
node test/smoke.cjs
```

也可以向测试脚本传入一个或多个包含 `player.dff` 与 `player.txd` 的本地目录，检查骨骼绑定、权重和导出回读。

```sh
node test/smoke.cjs "/path/to/model-a" "/path/to/model-b"
```

| 源码 | 职责 |
| --- | --- |
| src/rw.js | RenderWare 数据块、网格、骨架与纹理解码 |
| src/convert.js | 坐标转换、材质匹配、蒙皮和 GLB 组装 |
| src/pack.js | PNG 编码、GLB 写入、ZIP 打包 |
| src/pair.js | 拖放、目录扫描与自动配对 |
| src/glb.js、src/render.js、src/preview.js | GLB 回读和 WebGL 预览 |
| src/ui.js、src/icons.js、src/page.html、src/style.css | 页面和交互 |

## 许可

采用 [MIT 许可证](LICENSE)。预览模块复用 [GLB Viewer](https://github.com/CaoShenZhou/glb-viewer) 的 MIT 代码。仓库不包含用户模型或游戏贴图。
