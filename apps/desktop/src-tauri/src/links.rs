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

//! Opens the release notes of a version on GitHub in the user's browser.
//! Only this one address can be opened, and only for a version number, so the
//! page cannot use it to open anything else.

const RELEASES: &str = "https://github.com/ChonkieMonkie/headstart/releases/tag/v";

/// A version number such as 1.0.0 or 1.0.0-beta.1: digits, dots, letters and dashes.
fn valid_version(version: &str) -> bool {
    !version.is_empty()
        && version.len() <= 32
        && version.starts_with(|c: char| c.is_ascii_digit())
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

#[tauri::command]
pub fn open_release_notes(version: String) -> Result<(), String> {
    if !valid_version(&version) {
        return Err("Not a version number".into());
    }
    let url = format!("{RELEASES}{version}");
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("/usr/bin/open")
        .arg(&url)
        .spawn();
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("explorer").arg(&url).spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let result = std::process::Command::new("xdg-open").arg(&url).spawn();
    result
        .map(|_| ())
        .map_err(|error| format!("Could not open the release notes: {error}"))
}

#[cfg(test)]
mod tests {
    use super::valid_version;

    #[test]
    fn only_version_numbers_pass() {
        assert!(valid_version("1.0.0"));
        assert!(valid_version("1.0.0-beta.1"));
        assert!(!valid_version(""));
        assert!(!valid_version("v1.0.0"));
        assert!(!valid_version("1.0.0/../../evil"));
        assert!(!valid_version("1.0.0?x=1"));
        assert!(!valid_version("1 0"));
    }
}
