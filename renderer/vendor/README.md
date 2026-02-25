# Live2D Cubism 4 运行时（本地引用，不依赖 CDN）

本程序仅支持 **Cubism 4** 模型。请将以下文件放入本目录，以便应用**离线运行**、无跨域风险：

| 文件名 | 用途 | 下载方式 |
|--------|------|----------|
| `live2dcubismcore.min.js` | Cubism 4 核心运行时 | 浏览器打开 [Live2D 官方](https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js) 另存为本目录下该文件名；或从 [Cubism SDK for Web](https://www.live2d.com/download/cubism-sdk/download-web/) 解压后从包内获取 |

放置完成后，`renderer/index.html` 会从本目录加载该脚本，不再请求 CDN。
