use crate::version::is_newer;

const FILE: &str = "CHANGELOG.md";
const BREAKING: &str = "- **Breaking:**";

/// The sections of a changelog, as the version in the heading and the text with its heading.
fn sections(text: &str) -> impl Iterator<Item = (&str, &str)> {
    text.split("\n## ").skip(1).map(|section| {
        let version = section.lines().next().unwrap_or("").trim();
        (version, section.trim_end())
    })
}

/// The entries after the version `from`, with a first line that counts the breaking ones. A heading
/// that names no version, such as `Unreleased`, has the version 0.0.0, so it is never in a range.
fn changes_since(text: &str, from: &str) -> String {
    let newer: Vec<&str> = sections(text)
        .filter(|(version, _)| is_newer(version, from))
        .map(|(_, section)| section)
        .collect();
    if newer.is_empty() {
        return format!("no changes after imp {from}");
    }
    let breaking = newer
        .iter()
        .flat_map(|section| section.lines())
        .filter(|line| line.starts_with(BREAKING))
        .count();
    let summary = match breaking {
        0 => "none is breaking".to_string(),
        1 => "1 is breaking: change the app for it, then run imp lint and imp test".to_string(),
        count => format!(
            "{count} are breaking: change the app for each one, then run imp lint and imp test"
        ),
    };
    let entries: String = newer
        .iter()
        .map(|section| format!("\n\n## {section}"))
        .collect();
    format!("changes after imp {from} - {summary}{entries}")
}

/// What `imp changelog [version]` prints.
pub fn changelog(from: Option<&str>) -> String {
    let text = crate::embedded::expect_text(FILE);
    match from {
        Some(version) => changes_since(text, version),
        None => text.trim_end().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::specifiers::EXACT_VERSION;
    use crate::version::VERSION;

    const SAMPLE: &str = "# Changelog\n\n## Unreleased\n\n- Next.\n\n## 0.1.10\n\n- **Breaking:** `a` is now `b`.\n- More.\n\n## 0.1.9\n\n- Nine.\n\n## 0.1.8\n\n- **Breaking:** Eight.\n";

    #[test]
    fn prints_only_the_released_versions_after_the_given_one() {
        assert_eq!(
            changes_since(SAMPLE, "0.1.8"),
            "changes after imp 0.1.8 - 1 is breaking: change the app for it, then run imp lint and imp test\n\n## 0.1.10\n\n- **Breaking:** `a` is now `b`.\n- More.\n\n## 0.1.9\n\n- Nine."
        );
        assert!(changes_since(SAMPLE, "0.1.7").contains(" - 2 are breaking"));
        assert_eq!(
            changes_since(SAMPLE, "0.1.10"),
            "no changes after imp 0.1.10"
        );
    }

    /// A release with no entry would leave the agent of an app without the reason of a break.
    #[test]
    fn the_changelog_names_the_version_of_this_binary() {
        let text = crate::embedded::expect_text(FILE);
        let all: Vec<(&str, &str)> = sections(text).collect();
        assert!(
            all.iter().any(|(version, _)| *version == VERSION),
            "CHANGELOG.md has no section '## {VERSION}' - rename '## Unreleased' in the release commit"
        );
        let released = match all.first() {
            Some(("Unreleased", _)) => &all[1..],
            _ => &all[..],
        };
        for (version, section) in released {
            assert!(
                EXACT_VERSION.is_match(version),
                "'## {version}' is not a version"
            );
            assert!(
                section.contains("\n- "),
                "'## {version}' of CHANGELOG.md has no entry"
            );
        }
        for pair in released.windows(2) {
            assert!(
                is_newer(pair[0].0, pair[1].0),
                "'## {}' must come before '## {}' in CHANGELOG.md",
                pair[1].0,
                pair[0].0
            );
        }
    }
}
