# 第三方组件与许可声明

## ParseHub

平台适配器及提取器部分逻辑改写自 https://github.com/z-mio/ParseHub ，本次迁移参考发行版为 2.3.15。相关源文件与 `internal/extractor/LICENSE.parsehub` 保留原 MIT 声明；哔哩哔哩保持既有原生实现。

MIT License

Copyright (c) 2024 梓澪

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Xhshow

小红书激活签名的 Go 实现改写自 https://github.com/cloxl/xhshow 的 0.2.0 发行包；不在运行时安装该 Python 库。

MIT License

Copyright (c) 2024 Cloxl

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## SecuritySm

小黑盒设备配置实现参考了 ParseHub 对 SecuritySm 的适配。上游代码与许可固定于：
https://github.com/YueHen14/skyland-auto-sign/tree/6e7115b5580377c842f50f05b0fa39ab079c17b1

MIT License

Copyright (c) 2023 xxyz30

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## 前端管理控制台组件

内置管理控制台（`web/` 编译并嵌入至 `internal/ui/dist/`，随二进制与 Docker 镜像 `/usr/local/share/doc/multiparse/THIRD_PARTY_NOTICES.md` 一同分发）包含以下开源运行时依赖，均遵循各自原始许可证：

- **React (`react@19.3.1`) / React DOM (`react-dom@19.3.1`) / Scheduler (`scheduler@0.28.0`)** — MIT License
- **Lucide React (`lucide-react@0.511.0`)** — ISC License（含源自 Feather Icons 的 MIT 许可部分）
- **Vite / `@vitejs/plugin-react` / TypeScript**（构建期工具链，MIT / Apache-2.0 License，不随最终运行时镜像分发）

### React / React DOM / Scheduler (MIT License)

MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### Lucide React (ISC License)

ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

### Feather Icons Portions in Lucide (MIT License)

The MIT License (MIT)

Copyright (c) 2013-2023 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Go 与系统依赖

Go 模块的精确版本见 `go.mod`、`go.sum`，包括 goquery、Gorilla WebSocket、html-to-markdown、tls-client/fhttp、modernc SQLite、golang.org/x 系列及传递依赖。各模块许可随原始模块分发，并由构建工具收集到镜像文档目录 `/usr/local/share/doc/multiparse/`。

`fhttp v0.7.3` 的源码声明使用 Go BSD 许可，但发行模块与该版本仓库均缺少独立 `LICENSE`。构建器从 `scripts/licenses/supplemental/` 随附其源码明确引用的 Go 许可原文及来源记录；仅匹配该精确模块版本，其他缺失许可证的模块仍使构建失败。这是对既有声明的补发，不为未声明的新贡献推定额外授权。

FFmpeg、Alpine Linux（`alpine:3.24`）、Python、Deno 及镜像内系统软件包分别适用各自原始许可证，完整已安装软件包、许可证及精确 `aports` 提交记录于镜像内 `/usr/local/share/doc/multiparse/alpine-packages.txt` 与 `alpine-packages.tsv`；同版本 GitHub Release 随附经 `APKBUILD` SHA-512 校验的 GPL/LGPL/AGPL 软件包完整对应源码归档（`multi-platform-parse-v*-alpine-gpl-sources.tar.gz` 与 `alpine-source-manifest.json`）。原生 Go 静态构建不代表整个 Docker 镜像采用单一许可证。重新分发二进制或镜像时，应随附相关声明并满足对应组件的源代码提供等义务。

## yt-dlp、EJS、Deno 与 Python 运行时

YouTube、Facebook、Snapchat 三个平台后端使用固定的 yt-dlp `2026.10.26.220202.dev0` 与 yt-dlp-ejs `0.8.0`；Alpine 容器镜像使用 `musllinux_1_2_x86_64` 锁定 wheel 及 Alpine 官方软件源提供的 `python3` 与 `deno`（`2.7.4`，`/usr/bin/deno`），Ubuntu CI 环境使用 `manylinux` 锁定 wheel 及 Deno `2.9.8`。固定附件、SHA-256、上游地址和默认依赖见 `scripts/ytdlp-runtime.lock.json`；构建时核验，运行时不自动下载组件。

应用镜像的 `/usr/local/share/doc/multiparse/ytdlp-runtime/` 保存 Python 包清单、原始 wheel 许可元数据、EJS 内嵌 meriyah ISC / astring MIT 许可，以及与 Alpine Deno `2.7.4` 实际内嵌 `.dep-v0` 依赖树逐项核验匹配的 `deno.LICENSE` 与第三方 Rust/原生组件许可归档 `deno-2.7.4-alpine-third-party.tar.gz`。各 Python 组件分别遵循自身许可证，包括 Mutagen 的 GPL、certifi 的 MPL 以及 requests、urllib3、websockets、Brotli、pycryptodomex 等原始许可。Mutagen 同版本对应源码随镜像存放于该目录的 `python-sources/`。不能将整个运行时统一声明为本项目自有代码或 MIT。
