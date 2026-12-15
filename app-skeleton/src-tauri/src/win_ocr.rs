// Windows 自带 OCR（Windows.Media.Ocr）
//
// 为什么用它做课表识别的主引擎：
//   - 中文 Windows 10/11 默认带 zh-Hans 识别包，零模型体积、完全离线；
//   - 与 Tesseract chi_sim(fast) 相比，对彩色课程块里的小字、字序和中英混排明显更稳；
//   - 不需要给每个用户维护「课程名词表」。
//
// 不可用时（非中文 Windows / 未安装识别包 / 调用失败）返回 Err，
// 由 commands::ocr_image / ocr_region 自动回退到 Tesseract sidecar。

use windows::core::HSTRING;
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

/// 词级结果（坐标是传入图片的像素坐标）
pub struct WinOcrWord {
    pub text: String,
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

fn err(context: &str, error: impl std::fmt::Display) -> String {
    format!("WINDOWS_OCR_{context}: {error}")
}

/// 选择简体中文识别引擎；没有中文识别包时明确失败，避免用英文引擎硬识别中文。
fn create_engine() -> Result<OcrEngine, String> {
    for tag in ["zh-Hans-CN", "zh-Hans"] {
        if let Ok(language) = Language::CreateLanguage(&HSTRING::from(tag)) {
            if let Ok(engine) = OcrEngine::TryCreateFromLanguage(&language) {
                return Ok(engine);
            }
        }
    }
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()
        .map_err(|e| err("NO_CHINESE", e))?;
    let tag = engine
        .RecognizerLanguage()
        .map_err(|e| err("LANGUAGE", e))?
        .LanguageTag()
        .map_err(|e| err("LANGUAGE", e))?
        .to_string_lossy();
    if !tag.to_lowercase().starts_with("zh") {
        return Err(format!("WINDOWS_OCR_NO_CHINESE: {tag}"));
    }
    Ok(engine)
}

/// 识别任意图片字节（png/jpg 均可，由系统解码器决定）。
///
/// 返回整图文本（行间换行、词间空格）与词级坐标。中文每个字是一个词，
/// 现有 `parseCourseCell` / `groupByTop` 会按坐标聚行并去掉字间空格。
pub fn recognize_image_bytes(bytes: &[u8]) -> Result<(String, Vec<WinOcrWord>), String> {
    if bytes.is_empty() {
        return Err("WINDOWS_OCR_EMPTY_IMAGE: 空图片".into());
    }
    let stream = InMemoryRandomAccessStream::new().map_err(|e| err("STREAM", e))?;
    let writer = DataWriter::CreateDataWriter(&stream).map_err(|e| err("WRITER", e))?;
    writer.WriteBytes(bytes).map_err(|e| err("WRITE", e))?;
    writer
        .StoreAsync()
        .map_err(|e| err("WRITE", e))?
        .join()
        .map_err(|e| err("WRITE", e))?;
    let _ = writer.DetachStream();
    stream.Seek(0).map_err(|e| err("SEEK", e))?;

    let decoder = BitmapDecoder::CreateAsync(&stream)
        .map_err(|e| err("DECODE", e))?
        .join()
        .map_err(|e| err("DECODE", e))?;
    // OcrEngine 要求 Bgra8；显式转换，避免不同图片格式（灰度/索引色）识别失败
    let bitmap = decoder
        .GetSoftwareBitmapConvertedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied)
        .map_err(|e| err("BITMAP", e))?
        .join()
        .map_err(|e| err("BITMAP", e))?;

    let engine = create_engine()?;
    let result = engine
        .RecognizeAsync(&bitmap)
        .map_err(|e| err("RECOGNIZE", e))?
        .join()
        .map_err(|e| err("RECOGNIZE", e))?;

    let lines = result.Lines().map_err(|e| err("LINES", e))?;
    let line_count = lines.Size().map_err(|e| err("LINES", e))?;
    let mut text = String::new();
    let mut words: Vec<WinOcrWord> = Vec::new();
    for line_index in 0..line_count {
        let line = lines.GetAt(line_index).map_err(|e| err("LINE", e))?;
        let line_words = line.Words().map_err(|e| err("WORDS", e))?;
        let word_count = line_words.Size().map_err(|e| err("WORDS", e))?;
        let mut parts: Vec<String> = Vec::new();
        for word_index in 0..word_count {
            let word = line_words.GetAt(word_index).map_err(|e| err("WORD", e))?;
            let value = word.Text().map_err(|e| err("WORD", e))?.to_string_lossy();
            let rect = word.BoundingRect().map_err(|e| err("WORD", e))?;
            words.push(WinOcrWord {
                text: value.clone(),
                left: rect.X.round() as i32,
                top: rect.Y.round() as i32,
                width: rect.Width.round() as i32,
                height: rect.Height.round() as i32,
            });
            parts.push(value);
        }
        if !parts.is_empty() {
            text.push_str(&parts.join(" "));
            text.push('\n');
        }
    }
    Ok((text, words))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 诊断：手机课表 App 左侧「节次数字」窄条单独 OCR，看 1..11 能否读出。
    #[test]
    fn probe_mobile_section_axis() {
        use image::GenericImageView;
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..").join("..").join("fixtures").join("ocr-samples").join("new-table-20261126.jpg");
        if !path.exists() { eprintln!("skip: fixture missing"); return; }
        let img = image::open(&path).expect("open");
        let (w, h) = img.dimensions();
        let cw = 72u32.min(w);
        let ch = h.saturating_sub(520);
        let crop = img.crop_imm(0, 600, cw, h.saturating_sub(700));
        let scaled = image::imageops::resize(&crop, cw * 4, crop.height() * 4, image::imageops::FilterType::CatmullRom);
        let mut png: Vec<u8> = Vec::new();
        scaled.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).expect("encode");
        match recognize_image_bytes(&png) {
            Ok((text, _)) => eprintln!(
                "[axis] {}",
                text.lines().filter(|line| !line.trim().is_empty()).collect::<Vec<_>>().join(" | ")
            ),
            Err(e) => eprintln!("[axis] ERR {e}"),
        }
    }

    /// 用仓库里保留的真实课表截图做端到端验证（图片不入库，缺失时自动跳过）。
    #[test]
    fn windows_ocr_reads_real_course_fixture() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("course-table-2.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing at {}", path.display());
            return;
        }
        let bytes = std::fs::read(&path).expect("read fixture");
        let (text, words) = match recognize_image_bytes(&bytes) {
            Ok(result) => result,
            Err(e) => {
                eprintln!("skip: Windows OCR unavailable: {e}");
                return;
            }
        };
        let compact: String = text.chars().filter(|c| !c.is_whitespace()).collect();
        assert!(compact.contains("信号与系统"), "缺课程名：{compact}");
        assert!(compact.contains("甲"), "缺括号后缀：{compact}");
        assert!(compact.contains("杜铁钧"), "缺教师姓名：{compact}");
        assert!(!words.is_empty(), "词坐标为空");

        // 打印时间行/列头附近的分词，用于校准 inferGrid（Windows OCR 可能把 08:05 拆成多个词）
        let probes: Vec<String> = words
            .iter()
            .filter(|w| w.top < 300)
            .map(|w| format!("'{}'@({},{} {}x{})", w.text, w.left, w.top, w.width, w.height))
            .collect();
        eprintln!("[win-ocr probes] {}", probes.join(" | "));
    }

    /// 诊断：手机课表的表头星期/日期词坐标，用于校准列推断。
    #[test]
    fn probe_mobile_header_words() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..").join("..").join("fixtures").join("ocr-samples").join("new-table-20261126.jpg");
        if !path.exists() { eprintln!("skip: fixture missing"); return; }
        let bytes = std::fs::read(&path).expect("read");
        let (_, words) = match recognize_image_bytes(&bytes) {
            Ok(result) => result,
            Err(e) => { eprintln!("skip: {e}"); return; }
        };
        for w in words.iter().filter(|w| w.top < 400 && w.left > 100) {
            eprintln!("'{}'@({},{} {}x{})", w.text, w.left, w.top, w.width, w.height);
        }
    }
}