# OCR sidecar 占位（Tesseract 5）

计划随应用打包，不要求用户安装：

1. 下载 Tesseract 5 Windows 版（含 chi_sim.traineddata）；
2. 放入 src-tauri/binaries/，并命名为 tesseract-x86_64-pc-windows-msvc.exe（Tauri sidecar 命名规则）；
3. 语言包放入 src-tauri/resources/tessdata/（chi_sim.traineddata、eng.traineddata）；
4. 在 tauri.conf.json 的 bundle.externalBin 与 bundle.resources 中登记；
5. zfk 在 ocr_image 命令中用 resource_dir 定位 sidecar 与 tessdata 后调用。

体积预期：约 +20~30MB（安装包）。