# Coordinate the SwiftCart pilot with Paperclip

[ops/paperclip](../ops/paperclip) is an optional [Paperclip](https://github.com/paperclipai/paperclip) company package. It assigns the eight milestones in [the delivery plan](plan.md) as review and implementation tasks. SwiftCart runs independently of Paperclip. The agent roles have no shopper, store or payment credentials.

| Order | Assigned role | Deliverable |
| --- | --- | --- |
| 01 | Pilot lead | Journey and exceptions |
| 02 | Store API | Reviewed API contract |
| 03–06, in parallel after 02 | Store API, Shopper experience, Payment integrity, Staff tools | Branch isolation, mobile basket, payment verification and exit controls |
| 07, after all four | Pilot QA | End-to-end rehearsal with reproducible results |
| 08 | Pilot lead | Recommendation for the merchant |

## Preview and activate

Use a trusted self-hosted Paperclip instance that supports bundle schema 7 and a matching CLI. The CLI sends the package to the selected instance, including during preview. Check the configured instance first. From the repository root, run this command.

```sh
paperclipai company import ./ops/paperclip --target new --include company,agents,projects,tasks --dry-run
```

Expect **SwiftCart**, six agents, one project and eight tasks. Check for import errors, missing adapters and name conflicts. The [import guide](https://github.com/paperclipai/paperclip/blob/master/docs/guides/board-operator/importing-and-exporting.md) covers version-specific options.

To create a new company, run the same command without `--dry-run` and review the confirmation. This creates another company on every import. The package sets tasks to backlog and disables timer, assignment and automation wakeups. Configure spend limits, the local Codex adapter and its authentication before requesting a run. Keep provider and production secrets outside agent workspaces.

Attach the Mart-payment- checkout to the SwiftCart pilot project, confirm the agent working directory and permissions, then select task 01 and invoke the pilot lead manually. Move only unblocked tasks into active work. Coordinate edits to shared files through the contract owner. Record test evidence, open risks and the merchant's decision in Paperclip. A payment pilot requires separate human approval.

## Validation scope

The upstream [manifest parser](https://github.com/paperclipai/paperclip/blob/master/server/src/services/company-portability.ts) ran in isolation. Its output and the inline import payload passed the corresponding `@paperclipai/shared` 2026.1214.0 schemas. Checks covered reporting lines, assignments, dependency order and disabled wakeups. Live instance import and adapter execution remain untested.
