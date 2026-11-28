use std::{thread, time::Duration};

#[cfg(not(target_os = "windows"))]
use std::{borrow::Cow, cell::RefCell};

use anyhow::{Context, Result, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use image::GenericImageView;

const MAX_ENCODED_BYTES: usize = 32 * 1024 * 1024;
const MAX_PIXELS: u64 = 4_500_000;

#[cfg(not(target_os = "windows"))]
thread_local! {
    // X11 owns clipboard data through the setting client. Retain that client for
    // the UI thread so copied cards remain available after this function returns.
    static CLIPBOARD: RefCell<Option<arboard::Clipboard>> = const { RefCell::new(None) };
}

fn decode_png(encoded: &str) -> Result<(Vec<u8>, image::RgbaImage)> {
    ensure!(
        !encoded.is_empty() && encoded.len() <= MAX_ENCODED_BYTES,
        "Invalid share-card image size"
    );
    let bytes = STANDARD
        .decode(encoded)
        .context("Invalid share-card image encoding")?;
    ensure!(
        bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "Share card must be PNG"
    );
    let image = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .context("Invalid share-card PNG")?;
    let (width, height) = image.dimensions();
    ensure!(
        width > 0 && height > 0 && u64::from(width) * u64::from(height) <= MAX_PIXELS,
        "Share-card dimensions are out of range"
    );
    Ok((bytes, image.into_rgba8()))
}

fn safe_filename(value: &str) -> String {
    let stem: String = value
        .trim_end_matches(".png")
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_'))
        .take(80)
        .collect();
    format!(
        "{}.png",
        if stem.is_empty() {
            "ClickPulse-card"
        } else {
            &stem
        }
    )
}

pub(super) fn save_png(encoded: &str, filename: &str) -> Result<bool> {
    let (bytes, _) = decode_png(encoded)?;
    let Some(path) = rfd::FileDialog::new()
        .add_filter("PNG image", &["png"])
        .set_file_name(safe_filename(filename))
        .save_file()
    else {
        return Ok(false);
    };
    std::fs::write(path, bytes).context("Could not save share card")?;
    Ok(true)
}

#[cfg(target_os = "windows")]
fn windows_dib(image: &image::RgbaImage) -> Vec<u8> {
    const HEADER_SIZE: usize = 40;
    let (width, height) = image.dimensions();
    let pixel_bytes = usize::try_from(u64::from(width) * u64::from(height) * 4)
        .expect("validated share-card dimensions fit in memory");
    let mut dib = Vec::with_capacity(HEADER_SIZE + pixel_bytes);
    dib.extend_from_slice(&(HEADER_SIZE as u32).to_le_bytes());
    dib.extend_from_slice(&(width as i32).to_le_bytes());
    dib.extend_from_slice(&(height as i32).to_le_bytes());
    dib.extend_from_slice(&1u16.to_le_bytes());
    dib.extend_from_slice(&32u16.to_le_bytes());
    dib.extend_from_slice(&0u32.to_le_bytes());
    dib.extend_from_slice(&(pixel_bytes as u32).to_le_bytes());
    dib.extend_from_slice(&[0; 16]);
    for row in image.rows().rev() {
        for pixel in row {
            let [red, green, blue, alpha] = pixel.0;
            dib.extend_from_slice(&[blue, green, red, alpha]);
        }
    }
    dib
}

#[cfg(target_os = "windows")]
pub(super) fn copy_png(encoded: &str, owner: clipboard_win::types::HWND) -> Result<()> {
    let (png, image) = decode_png(encoded)?;
    let png_format = clipboard_win::register_format("PNG")
        .context("Could not register the PNG clipboard format")?;
    let dib = windows_dib(&image);
    let mut last_error = None;
    for attempt in 0..3 {
        let result = (|| -> clipboard_win::SysResult<()> {
            let _clipboard = clipboard_win::Clipboard::new_attempts_for(owner, 5)?;
            clipboard_win::raw::empty()?;
            clipboard_win::raw::set_without_clear(png_format.get(), &png)?;
            clipboard_win::raw::set_without_clear(clipboard_win::formats::CF_DIB, &dib)
        })();
        match result {
            Ok(()) => return Ok(()),
            Err(error) => {
                last_error = Some(error);
                if attempt < 2 {
                    thread::sleep(Duration::from_millis(40));
                }
            }
        }
    }
    Err(last_error.expect("clipboard attempt failed")).context("Could not copy share card")
}

#[cfg(not(target_os = "windows"))]
pub(super) fn copy_png(encoded: &str) -> Result<()> {
    let (_, image) = decode_png(encoded)?;
    let (width, height) = image.dimensions();
    let pixels = image.into_raw();
    CLIPBOARD.with(|stored| {
        let mut last_error = None;
        for attempt in 0..3 {
            let result = {
                let mut stored = stored.borrow_mut();
                if stored.is_none() {
                    *stored =
                        Some(arboard::Clipboard::new().context("Could not open the clipboard")?);
                }
                stored
                    .as_mut()
                    .expect("clipboard initialized above")
                    .set_image(arboard::ImageData {
                        width: width as usize,
                        height: height as usize,
                        bytes: Cow::Borrowed(&pixels),
                    })
            };
            match result {
                Ok(()) => return Ok(()),
                Err(error) => {
                    last_error = Some(error);
                    *stored.borrow_mut() = None;
                    if attempt < 2 {
                        thread::sleep(Duration::from_millis(40));
                    }
                }
            }
        }
        Err(last_error.expect("clipboard attempt failed")).context("Could not copy share card")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filenames_are_bounded_and_cannot_escape_the_dialog_destination() {
        assert_eq!(
            safe_filename("ClickPulse-2026-11-17.png"),
            "ClickPulse-2026-11-17.png"
        );
        assert_eq!(safe_filename("../../secret.png"), "secret.png");
        assert_eq!(safe_filename("\u{4eca}\u{65e5}.png"), "ClickPulse-card.png");
    }

    #[test]
    fn decoder_rejects_non_png_and_oversized_payloads() {
        assert!(decode_png(&STANDARD.encode(b"not png")).is_err());
        assert!(decode_png(&"A".repeat(MAX_ENCODED_BYTES + 1)).is_err());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_dib_has_a_bottom_up_bgra_pixel_buffer() {
        let image = image::RgbaImage::from_raw(1, 2, vec![10, 20, 30, 40, 50, 60, 70, 80])
            .expect("valid test image");
        let dib = windows_dib(&image);
        assert_eq!(&dib[0..4], &40u32.to_le_bytes());
        assert_eq!(&dib[4..8], &1i32.to_le_bytes());
        assert_eq!(&dib[8..12], &2i32.to_le_bytes());
        assert_eq!(&dib[40..], &[70, 60, 50, 80, 30, 20, 10, 40]);
    }
}
