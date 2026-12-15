# 图标占位

logo 完成后放入：

- icon.ico（Windows 安装包与窗口图标）
- 32x32.png、128x128.png、128x128@2x.png

并在 src-tauri/tauri.conf.json 的 bundle.icon 中登记，例如 ["icons/32x32.png", "icons/128x128.png", "icons/icon.ico"]。
当前 icon 为空数组，dev 可运行；正式打包前必须补齐，否则 NSIS 打包可能报错。