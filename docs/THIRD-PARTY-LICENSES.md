# 第三方组件与许可证清单（OnePage 0.2.0）

> 适用范围：`OnePage_0.2.0_x64-setup.exe` 安装后目录内的全部文件，以及前端/后端链接的库。
> 许可证全文归集在 `docs/licenses/`：`MIT.txt`、`Apache-2.0.txt`、`LGPL-2.1.txt`。
> 识别依据：上游项目公开许可证 + 随附 LICENSE 文件；带「待核」标记的条目为按文件来源推断，
> 发布前需与上游发布页逐版本核对（见文末「未核实项」）。

## 1. OCR 运行时（安装目录根 / tessdata）

| 文件 | 组件 | 许可证 | 全文 |
|---|---|---|---|
| `tesseract.exe`、`tesseract55.dll` | Tesseract OCR 5.5 | Apache-2.0 | `licenses/Apache-2.0.txt` |
| `leptonica-1.87.0.dll` | Leptonica 1.87 | BSD-2-Clause | `licenses/MIT.txt` 同结构（BSD-2 短文本见 §5） |
| `icudt78.dll`、`icuuc78.dll` | ICU 78 | Unicode License v3 | https://unicode.org/license.txt |
| `libcurl.dll` | libcurl | curl License（MIT 型） | https://curl.se/docs/copyright.html |
| `libcrypto-3-x64.dll` | OpenSSL 3 | Apache-2.0 | `licenses/Apache-2.0.txt` |
| `libssh2.dll` | libssh2 | BSD-3-Clause | §5 BSD-3 |
| `libpsl-5.dll`（`psl-5.dll`） | libpsl | MIT | `licenses/MIT.txt` |
| `libxml2.dll` | libxml2 | MIT | `licenses/MIT.txt` |
| `libpng16.dll` | libpng | libpng-2.0（BSD-3 型） | §5 BSD-3 |
| `jpeg8.dll` | libjpeg-turbo | BSD-3-Clause + IJG | §5 BSD-3 |
| `tiff.dll` | libtiff | libtiff（BSD-3 型） | §5 BSD-3 |
| `libwebp.dll`、`libwebpmux.dll`、`libsharpyuv.dll` | libwebp | BSD-3-Clause | §5 BSD-3 |
| `openjp2.dll` | OpenJPEG | BSD-2-Clause | §5 BSD-2 |
| `gif-7.dll` | giflib | MIT | `licenses/MIT.txt` |
| `Lerc.dll` | LERC | Apache-2.0 | `licenses/Apache-2.0.txt` |
| `zlib.dll` | zlib | Zlib | §5 Zlib |
| `deflate.dll` | libdeflate | MIT | `licenses/MIT.txt` |
| `zstd.dll` | Zstandard | BSD-3-Clause | §5 BSD-3 |
| `lz4.dll` | LZ4 | BSD-2-Clause | §5 BSD-2 |
| `libbz2.dll` | bzip2 | bzip2-1.0.6（BSD 型） | https://sourceware.org/bzip2/manual/manual.html |
| `liblzma.dll` | XZ Utils | 0BSD / Public Domain | https://tukaani.org/xz/ |
| `archive.dll` | libarchive | BSD-2-Clause | §5 BSD-2 |
| `charset.dll` | GNU libcharset（libiconv 附属库） | LGPL-2.1（动态链接，可替换） | `licenses/LGPL-2.1.txt` |
| `iconv.dll` | GNU libiconv | LGPL-2.1（动态链接，可替换） | `licenses/LGPL-2.1.txt` |
| `msvcp140.dll`、`msvcp140_1.dll`、`msvcp140_2.dll`、`concrt140.dll`、`vcruntime140.dll`、`vcruntime140_1.dll`、`ucrtbase.dll` | Microsoft Visual C++ 运行库 | Microsoft 可再发行组件许可 | https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist |
| `tessdata/chi_sim.traineddata`、`tessdata/eng.traineddata`、`tessdata/configs/**`、`tessdata/tessconfigs/**` | tessdata（Tesseract 语言数据） | Apache-2.0 | `licenses/Apache-2.0.txt` |

> LGPL 说明：`iconv.dll` / `charset.dll` 以独立 DLL 形式分发，未静态链接进 `student-workbench.exe`，
> 用户可自行替换同 ABI 的 DLL 版本；本产品未修改上述库源码。

## 2. 前端依赖（打包进 exe 的 dist 资产）

| 包 | 版本 | 许可证 |
|---|---|---|
| react / react-dom | 18.x | MIT（`licenses/MIT.txt`） |
| xlsx（SheetJS CE） | 0.18.5 | Apache-2.0（`licenses/Apache-2.0.txt`） |
| lucide-react | 0.400.x | ISC（§5 ISC） |
| zod | 3.x | MIT |
| zustand | 4.x | MIT |
| vite / vitest / TypeScript | 5.x / 2.x / 5.x | MIT / MIT / Apache-2.0（仅构建期，不入产物） |

## 3. Rust 依赖（静态链接进 exe）

| crate | 许可证 |
|---|---|
| tauri 2.x、tauri-build、tauri-plugin-{sql,notification,global-shortcut,autostart,single-instance,fs,dialog,shell,log,clipboard-manager,http,store} | MIT OR Apache-2.0 |
| serde、serde_json | MIT OR Apache-2.0 |
| sqlx 0.8（sqlite, runtime-tokio） | MIT OR Apache-2.0 |
| keyring 3（windows-native） | MIT OR Apache-2.0 |
| 传递依赖（tokio、hyper、rustls、webview2-com 等） | 以 MIT / Apache-2.0 / BSD 为主，逐包清单见 `cargo metadata --format-version 1` |

> 传递依赖的逐包许可证核对方式（可复现）：
> `cargo metadata --format-version 1 > artifacts/phase2/cargo-metadata.json`，再按 `license` 字段汇总。
> 本次未逐包生成汇总表，列入未核实项。

## 4. 附录 · 短许可证全文

### MIT（`licenses/MIT.txt` 为 React 随附版本，其余 MIT 组件版权人不同，条款一致）

### BSD-2-Clause
```
Redistribution and use in source and binary forms, with or without modification, are permitted
provided that the following conditions are met:
1. Redistributions of source code must retain the above copyright notice, this list of conditions
   and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of
   conditions and the following disclaimer in the documentation and/or other materials provided
   with the distribution.
THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT
OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### BSD-3-Clause
```
Redistribution and use in source and binary forms, with or without modification, are permitted
provided that the following conditions are met:
1. Redistributions of source code must retain the above copyright notice, this list of conditions
   and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of
   conditions and the following disclaimer in the documentation and/or other materials provided
   with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to
   endorse or promote products derived from this software without specific prior written
   permission.
THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
IMPLIED WARRANTIES ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES.
```

### ISC
```
Permission to use, copy, modify, and/or distribute this software for any purpose with or without
fee is hereby granted, provided that the above copyright notice and this permission notice appear
in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS.
```

### Zlib
```
This software is provided 'as-is', without any express or implied warranty. In no event will the
authors be held liable for any damages arising from the use of this software. Permission is
granted to anyone to use this software for any purpose, including commercial applications, and to
alter it and redistribute it freely, subject to the following restrictions:
1. The origin of this software must not be misrepresented.
2. Altered source versions must be plainly marked as such.
3. This notice may not be removed or altered from any source distribution.
```

## 5. 未核实项（发布前必须补）

1. `libiconv` / `libcharset` 的实际来源版本（GNU 官方构建 vs 第三方 win-iconv 构建）未核对，
   若为 win-iconv 则许可证为 MIT 而非 LGPL-2.1 —— 当前按最严格（LGPL-2.1）披露。
2. Rust 传递依赖未逐包生成 license 汇总表（命令见 §3），仅核对直接依赖。
3. `png`/`tiff`/`jpeg` 等库的具体上游版本号未从 DLL 元数据读取，按 Tesseract 5.5 官方发行版依赖推断。
4. Microsoft VC++ 运行库的再分发授权依据为 Microsoft 可再分发条款，未逐文件引用 EULA 原文。
