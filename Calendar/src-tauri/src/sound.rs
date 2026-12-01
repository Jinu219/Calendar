//! The reminder chime, played by the app itself.
//!
//! A Windows toast plays its own sound on the volume mixer's "System Sounds"
//! channel, which people often mute to silence error dings — and then calendar
//! reminders go quiet too. So reminders are sent as silent toasts and the
//! chime is played here, on the Calendar app's own audio session (PlaySound
//! without SND_SYSTEM): it follows the "Calendar" slider in the mixer.
//!
//! Do Not Disturb still means quiet: a reminder skips the chime while it is
//! on. The settings preview ("들어보기") always plays, since the user asked.

/// Play the reminder chime. Returns false when it was skipped for Do Not Disturb.
#[tauri::command]
pub fn play_reminder_sound(preview: bool) -> Result<bool, String> {
    if !preview && quiet_hours_active() {
        return Ok(false);
    }
    play_chime()?;
    Ok(true)
}

#[cfg(target_os = "windows")]
fn play_chime() -> Result<(), String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::Media::Audio::{
        PlaySoundW, SND_ALIAS, SND_ASYNC, SND_FILENAME, SND_NODEFAULT,
    };

    // The user's own choice for "Calendar reminder" in the Sound control panel
    // first (an empty choice there plays nothing, on purpose)…
    // SAFETY: the alias is a static NUL-terminated wide string; no module handle.
    let by_alias = unsafe {
        PlaySoundW(
            w!("Notification.Reminder"),
            HMODULE::default(),
            SND_ALIAS | SND_ASYNC | SND_NODEFAULT,
        )
    };
    if by_alias.as_bool() {
        return Ok(());
    }

    // …and Windows' calendar chime when that sound event isn't registered.
    let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
    let file = HSTRING::from(format!(r"{windir}\Media\Windows Notify Calendar.wav"));
    // SAFETY: `file` is a valid NUL-terminated wide string for the whole call;
    // PlaySound copies the name before returning when playing asynchronously.
    let by_file = unsafe {
        PlaySoundW(
            &file,
            HMODULE::default(),
            SND_FILENAME | SND_ASYNC | SND_NODEFAULT,
        )
    };
    if by_file.as_bool() {
        Ok(())
    } else {
        Err("알림 소리를 재생하지 못했어요".into())
    }
}

#[cfg(not(target_os = "windows"))]
fn play_chime() -> Result<(), String> {
    Ok(())
}

/// Whether Windows' Do Not Disturb (or an automatic focus rule: full screen,
/// gaming, presenting) is on. Read from the shell's quiet-hours state; when it
/// can't be read, reminders ring as usual.
#[cfg(target_os = "windows")]
fn quiet_hours_active() -> bool {
    use std::ffi::c_void;

    // WNF_SHEL_QUIETHOURS_ACTIVE_PROFILE_CHANGED: 0 = off, otherwise the
    // active profile (priority only, alarms only).
    const QUIET_HOURS_PROFILE: u64 = 0x0D83_063E_A3BF_1C75;

    #[link(name = "ntdll", kind = "raw-dylib")]
    extern "system" {
        fn NtQueryWnfStateData(
            state_name: *const u64,
            type_id: *const c_void,
            explicit_scope: *const c_void,
            change_stamp: *mut u32,
            buffer: *mut c_void,
            buffer_size: *mut u32,
        ) -> i32;
    }

    let state = QUIET_HOURS_PROFILE;
    let mut stamp = 0u32;
    let mut profile = 0u32;
    let mut size = std::mem::size_of::<u32>() as u32;
    // SAFETY: every pointer refers to a live local of the stated size; the
    // call writes at most `size` bytes into `profile`.
    let status = unsafe {
        NtQueryWnfStateData(
            &state,
            std::ptr::null(),
            std::ptr::null(),
            &mut stamp,
            (&mut profile as *mut u32).cast(),
            &mut size,
        )
    };

    status >= 0 && size >= 4 && profile != 0
}

#[cfg(not(target_os = "windows"))]
fn quiet_hours_active() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_hours_can_be_read_without_crashing() {
        // The value depends on the machine; reading it must simply work.
        let _ = quiet_hours_active();
    }
}
