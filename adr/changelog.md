# Changelog - `CHANGELOG.md` in the binary, printed by `imp update`

## Context

Before 1.0 any release can rename or remove a prop, an export or a config key, see
`release-policy.md`. The docs, the skills and the ADRs describe only the current design. So after an
update, the agent of an app finds the new name, and nothing that connects it to the old one. Some
breaks are visible to `imp lint`, such as an unknown prop. A changed default, a theme token or a
message key is not.

The source of the entries can be the commit messages, the release page on GitHub, or a file. A commit
message is written for a maintainer and mixes CI and tests with the API. A release page needs the
network and has a rate limit.

## Decision

- **`CHANGELOG.md` at the root of the repository holds one section per release**, the newest first.
  Each change that an app can see has an entry. An entry that can need a change in an app starts with
  `**Breaking:**`, and names the old form and the new form. It is the one file that names an old
  design. `AGENTS.md` holds the rules for an entry.
- **The binary embeds the file.** So the changes need no request, and the checksum of the release
  covers them.
- **`imp changelog <version>` prints the sections after that version**, and a first line that counts
  the breaking entries. With no version it prints the whole file. It reads a version as an exact
  version only.
- **`imp update` runs `imp changelog <old pin>` with the version that it just pinned.** The running
  binary is the old one, and it cannot know the changes after itself. With no old pin, the range
  starts at the version of the running binary. An update to an older version prints no changes,
  because an older binary does not hold them.
- **A change goes under `## Unreleased`**, and the release commit renames that heading. imp never
  prints that section in a range. A unit test fails when the version of the binary has no section, when a section is
  empty, and when the sections are out of order. CI runs it before a release.
- **The format is the Markdown of the file, without a machine format.** The reader is an agent or a
  person, as for the output of `imp test`.

## Consequences

- An agent that runs `imp update` gets the old names and the new names in the output of that command,
  and the generated `/imp` skill tells it to act on them.
- An entry depends on the person who makes the change. The test sees a missing section, not a missing
  entry.
- The file grows by about 0.5 kB per release in the binary. An update over many versions prints many
  lines, and the count in the first line says whether they matter.
