// Headstart, a study companion that helps you get started, stay focused and keep going.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

// Copies of the database, in a "backups" folder next to it: one a day (the
// last seven are kept) and one before every update (the last two). SQLite
// itself writes the copy (`VACUUM INTO`, run by the UI), so it is always
// complete. This module only names, keeps and tidies the files.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

const FOLDER: &str = "backups";
/// The copy is written here first, so a half-written one never looks finished.
const UNFINISHED: &str = "unfinished.db";
const DAILY: &str = "headstart-";
const BEFORE_UPDATE: &str = "before-update-";
const KEEP_DAILY: usize = 7;
const KEEP_BEFORE_UPDATE: usize = 2;

/// The file for a backup: "2026-12-22" for a day, or a version such as "1.0.3".
fn file_name(label: &str) -> Option<String> {
    let safe = !label.is_empty()
        && label.len() <= 32
        && label.starts_with(|c: char| c.is_ascii_digit())
        && label
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !label.contains("..");
    let day = label.len() == 10
        && label.char_indices().all(|(i, c)| match i {
            4 | 7 => c == '-',
            _ => c.is_ascii_digit(),
        });
    safe.then(|| {
        let kind = if day { DAILY } else { BEFORE_UPDATE };
        format!("{kind}{label}.db")
    })
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join(FOLDER);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Removes the oldest copies of one kind, so at most `keep` are left.
fn tidy(dir: &Path, kind: &str, keep: usize) -> std::io::Result<()> {
    let mut copies: Vec<_> = fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with(kind) && name.ends_with(".db")
        })
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    copies.sort();
    let extra = copies.len().saturating_sub(keep);
    for (_, path) in copies.into_iter().take(extra) {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// Where to write the copy, or None when the day already has one.
#[tauri::command]
pub fn backup_start(app: AppHandle, label: String) -> Result<Option<String>, String> {
    let name = file_name(&label).ok_or("Not a day or a version")?;
    let dir = folder(&app)?;
    if name.starts_with(DAILY) && dir.join(&name).exists() {
        return Ok(None);
    }
    let unfinished = dir.join(UNFINISHED);
    if unfinished.exists() {
        fs::remove_file(&unfinished).map_err(|e| e.to_string())?;
    }
    Ok(Some(unfinished.to_string_lossy().into_owned()))
}

/// The copy is written: gives it its name and removes the oldest ones.
#[tauri::command]
pub fn backup_finish(app: AppHandle, label: String) -> Result<(), String> {
    let name = file_name(&label).ok_or("Not a day or a version")?;
    let dir = folder(&app)?;
    fs::rename(dir.join(UNFINISHED), dir.join(name)).map_err(|e| e.to_string())?;
    tidy(&dir, DAILY, KEEP_DAILY)
        .and_then(|()| tidy(&dir, BEFORE_UPDATE, KEEP_BEFORE_UPDATE))
        .map_err(|e| e.to_string())
}

/// Shows the backups folder in Finder, Explorer or the file manager.
#[tauri::command]
pub fn open_backups(app: AppHandle) -> Result<(), String> {
    let dir = folder(&app)?;
    #[cfg(target_os = "macos")]
    let program = "/usr/bin/open";
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open the folder: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_days_and_versions_only() {
        assert_eq!(
            file_name("2026-12-22").as_deref(),
            Some("headstart-2026-12-22.db")
        );
        assert_eq!(
            file_name("1.0.3").as_deref(),
            Some("before-update-1.0.3.db")
        );
        for bad in ["", "../x", "1/../../x", "1..", "x", "1 0"] {
            assert_eq!(file_name(bad), None, "{bad}");
        }
    }

    #[test]
    fn keeps_the_newest_of_each_kind() {
        let dir = std::env::temp_dir().join(format!("headstart-backup-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for day in 1..=9 {
            fs::write(dir.join(format!("headstart-2026-12-0{day}.db")), "x").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        fs::write(dir.join("before-update-1.0.2.db"), "x").unwrap();
        fs::write(dir.join("notes.txt"), "x").unwrap();
        tidy(&dir, DAILY, KEEP_DAILY).unwrap();
        let mut left: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(left.len(), 9);
        assert!(!left.contains(&"headstart-2026-12-02.db".to_string()));
        assert!(left.contains(&"headstart-2026-12-03.db".to_string()));
        assert!(left.contains(&"before-update-1.0.2.db".to_string()));
        assert!(left.contains(&"notes.txt".to_string()));
    }
}
