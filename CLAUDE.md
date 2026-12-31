# calendar

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues for `yushakareem/calendar`. Issues must never contain real events or secrets. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels are used unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Implementation workflow

- Delegate ticket implementation to background agents: Sonnet 5.6 (`model: "sonnet"`) at medium effort (`effort: "medium"`).
- Run tickets in parallel when none of them blocks another. Give each agent one ticket and its own git worktree and branch.
- Pass each agent the ticket and spec issue numbers. Ask it to follow the `implement` skill.
- The main session merges finished branches in dependency order and runs the full test suite after each merge.
- Tickets labelled `ready-for-human` are never delegated.
