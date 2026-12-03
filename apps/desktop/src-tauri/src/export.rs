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

// Saving the Stats export. The CSV files are written into one new folder that
// the user names in the system save dialog; nothing else on disk is touched.
// The PDF is the page's own print layout, through the system print dialog,
// where "Save as PDF" is one click.

use serde::Deserialize;
use std::path::PathBuf;
use tauri::{AppHandle, Webview};
use tauri_plugin_dialog::DialogExt;

/// The only files an export may write.
const NAMES: [&str; 5] = [
    "sessions.csv",
    "reviews.csv",
    "tasks.csv",
    "weeks.csv",
    "summary.csv",
];
const MAX_BYTES: usize = 64 * 1024 * 1024;

#[derive(Deserialize)]
pub struct ExportFile {
    name: String,
    text: String,
}

/// Asks where to save, makes the folder and writes the files. Returns the
/// folder, or None when the user cancelled.
#[tauri::command]
pub async fn save_export(
    app: AppHandle,
    folder: String,
    files: Vec<ExportFile>,
) -> Result<Option<String>, String> {
    if files.is_empty() || files.iter().any(|f| !NAMES.contains(&f.name.as_str())) {
        return Err("Unknown export file".into());
    }
    if files.iter().map(|f| f.text.len()).sum::<usize>() > MAX_BYTES {
        return Err("The export is too large".into());
    }
    let clean: String = folder
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(80)
        .collect();
    let dialog = app
        .dialog()
        .file()
        .set_title("Save the CSV files in a new folder")
        .set_file_name(if clean.is_empty() {
            "headstart-export"
        } else {
            &clean
        });
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|e| e.to_string())?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let dir: PathBuf = picked.into_path().map_err(|e| e.to_string())?;
    if dir.exists() && !dir.is_dir() {
        return Err("A file with that name is already there. Pick another name.".into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for file in &files {
        std::fs::write(dir.join(&file.name), file.text.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(Some(dir.to_string_lossy().into_owned()))
}

/// Opens the system print dialog for the page (macOS needs this; elsewhere
/// the page can call window.print itself).
#[tauri::command]
pub fn print_page(webview: Webview) -> Result<(), String> {
    webview.print().map_err(|e| e.to_string())
}
