fn main() {
    // BUG-013 构建期防线（位置 1）：裸 `cargo build --release` 产出的 exe
    // 内嵌前端资产 0/N（tauri-build 的 frontendDist 嵌入需经 tauri CLI 触发
    // vite build + 资产嵌入流程），启动时回退 build.devUrl → 白屏。
    // 此处检测 release 构建并显式报警 + 落 BUILD_UNSAFE 标记；
    // scripts/build-release.ps1（tauri CLI 入口）构建成功后会清除该标记。
    let profile = std::env::var("PROFILE").unwrap_or_default();
    if profile == "release" {
        println!(
            "cargo:warning=[BUILD_UNSAFE] 裸 cargo build --release 产物前端资产可能未内嵌（白屏风险）。正式 release 请用 scripts/build-release.ps1（pnpm tauri build --no-bundle）。"
        );
        let marker = std::path::Path::new(&std::env::var("OUT_DIR").unwrap_or_default())
            .ancestors()
            .nth(3)
            .map(|p| p.join("BUILD_UNSAFE"));
        if let Some(m) = marker {
            let _ = std::fs::write(&m, "bare cargo build --release: frontend assets not embedded");
        }
    }
    tauri_build::build()
}
