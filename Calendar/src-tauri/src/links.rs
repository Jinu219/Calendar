//! Opening links from memos in the default browser.
//!
//! The WebView must never navigate to a memo link itself (it would replace the
//! app), so the page asks for it here. Only plain web addresses are opened:
//! no other schemes (file:, ms-settings:, javascript:…) and nothing with
//! spaces or control characters.

const MAX_URL_LEN: usize = 2048;

fn is_web_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let rest = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"));

    matches!(rest, Some(host) if !host.is_empty() && !host.starts_with('/'))
        && url.len() <= MAX_URL_LEN
        && !url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '"')
}

/// Open an http(s) address in the default browser.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !is_web_url(&url) {
        return Err("http 또는 https 주소만 열 수 있어요".into());
    }
    open_in_browser(&url)
}

#[cfg(target_os = "windows")]
fn open_in_browser(url: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let target = HSTRING::from(url);
    // SAFETY: every string argument is a valid, NUL-terminated wide string that
    // outlives the call; the null window handle means "no owner window".
    let result = unsafe {
        ShellExecuteW(
            HWND::default(),
            w!("open"),
            &target,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };

    // ShellExecute reports success with a value above 32.
    let code = result.0 as isize;
    if code > 32 {
        Ok(())
    } else {
        Err(format!("브라우저를 열지 못했어요 (오류 {code})"))
    }
}

#[cfg(not(target_os = "windows"))]
fn open_in_browser(_url: &str) -> Result<(), String> {
    Err("이 운영체제에서는 링크를 열 수 없어요".into())
}

#[cfg(test)]
mod tests {
    use super::is_web_url;

    #[test]
    fn accepts_plain_web_addresses() {
        assert!(is_web_url("https://www.notion.so/page?x=1#top"));
        assert!(is_web_url("http://pknu.ac.kr"));
        assert!(is_web_url("HTTPS://Example.com/a,b(c)"));
    }

    #[test]
    fn rejects_other_schemes_and_odd_input() {
        assert!(!is_web_url("file:///C:/Windows/System32/cmd.exe"));
        assert!(!is_web_url("ms-settings:privacy"));
        assert!(!is_web_url("javascript:alert(1)"));
        assert!(!is_web_url("https://"));
        assert!(!is_web_url("https:///path"));
        assert!(!is_web_url("https://a.com/ b"));
        assert!(!is_web_url("https://a.com/\"x"));
        assert!(!is_web_url(&format!("https://a.com/{}", "a".repeat(3000))));
    }
}
