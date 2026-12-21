# Priority task — skill integrity remediation

**Priority:** urgent. Every skill currently in use is to be treated as untrusted until restored from its authoritative source.

## Why this matters

Applied skills are loaded as instructions. A corrupted, truncated or license-contaminated `SKILL.md` changes agent behaviour without any visible code change. If a skill was installed incorrectly or its source was corrupted, the agent is following bad instructions. That makes this a higher priority than feature work.

## Scope — installed skill roots found on this machine

| Root | SKILL.md files |
|---|---|
| `/home/vagrant/.agents/skills` | 20 |
| `/home/vagrant/.codex/skills` | 13 |
| `/home/vagrant/.codex/vendor_imports/skills/skills` | 39 |
| `/home/vagrant/.local/share/ripwire/skills` | 18 |
| `/home/vagrant/.local/share/muse/skills` | 41 |
| `/home/vagrant/.claude/skills` | 7 |
| `/home/vagrant/.config/opencode/skills` | 10 |
| `/home/vagrant/.codex/.tmp/plugins/plugins` | 548 |

About 1,648 `SKILL.md` files exist under `/home/vagrant` in total. The active roots above are the first pass; the plugin tree is the second pass.

## Verified findings so far

- No Apache-2.0 or MIT licence body text was found in `SKILL.md` files in the six primary active roots.
- Two files in the temporary plugin tree contain licence text where it does not belong:
  - `.codex/.tmp/plugins/plugins/twilio-developer-kit/skills/twilio-agent-connect/SKILL.md:549` — `MIT License - see repository LICENSE files for details.`
  - `.codex/.tmp/plugins/plugins/expo/skills/expo-cicd-workflows/SKILL.md:5` — `license: MIT License` in front matter.
- Two active skills end without normal terminal punctuation and may be cut off:
  - `.codex/skills/codex-with-chatgpt/SKILL.md` — ends mid table row.
  - `.local/share/muse/skills/bundled/built-in~v1/skills/taste/SKILL.md` — ends mid sentence.
- Several very short `SKILL.md` files exist (smallest 982 bytes). Short is not automatically corrupt, but each must be checked against its source.

These are the findings from a text scan, not proof that the rest are clean. Do not treat "no hits" as a PASS without a source comparison.

## Required work

1. **Inventory.** Produce a complete list of installed skills for every root above: name, path, byte size, front-matter `name`/`description`, and the source it claims to come from.
2. **Resolve authoritative sources.** For each skill, identify the canonical upstream source and the exact version/commit expected. Do not guess. If no source can be established, the skill is unrecoverable and must be quarantined, not repaired by hand.
3. **Compare against source.** Fetch the authoritative `SKILL.md` and compare bytes. Any mismatch — extra licence text, missing sections, truncation, differing description — is a corrupt install.
4. **Restore, do not hand-edit.** Reinstall each corrupt skill from its authoritative source. Licence text belongs in a `LICENSE`/`LICENSE.txt` file beside the skill, never inside `SKILL.md`. Preserve genuine user-authored local customisations only when they are explicitly identified and separately recorded.
5. **Validate every restored skill.** Check YAML front matter parses, `name` and `description` are present and non-empty, the body ends cleanly, and the file bytes match the source or the recorded local customisation.
6. **Quarantine what cannot be restored.** Move unrecoverable skills out of the active roots so they can no longer be loaded. Do not leave a half-restored skill active.
7. **Reconcile the registry.** Verify the set of skills actually exposed to the agent matches the set on disk, with no phantom entries and no missing entries. Remove stale registrations.
8. **Record provenance.** Write one report listing every skill, its disposition (`RESTORED`, `UNCHANGED_VERIFIED`, `QUARANTINED`), the source used, and the evidence (hash or byte comparison) for that disposition.

## Acceptance criteria

- Zero `SKILL.md` in an active root contains Apache-2.0 or MIT body text or a licence field in front matter.
- Zero `SKILL.md` in an active root ends mid-sentence or mid-row.
- Every active skill byte-matches its authoritative source, or has an explicitly recorded local customisation.
- Every unrecoverable skill is out of the active roots.
- The exposed skill list matches the installed skill set.
- The provenance report exists and covers every skill in scope.

## Constraints

- Do not edit a skill by hand to "look right." Restore from source, or quarantine.
- Do not install new skills, new dependencies or new plugins under the guise of repair.
- Do not change the Order repository source, canonical documents or WorkItem design as part of this task.
- Use the installed `.codex/skills/.system/skill-installer` and `skill-creator` skills where applicable to perform the reinstall and validation.
- Keep the work bounded: inventory and restore first, then validate; do not begin a broader skills-quality review until integrity is proven.
