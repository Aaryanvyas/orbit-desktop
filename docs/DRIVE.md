# Drive on Windows

## Public reference and scope

The [Freefall overview](https://github.com/walidboulanouar/freefall#how-it-works) describes a native client communicating with a local planning service, a separate decision layer, incremental screen and voice input and gated execution. Its [interaction overview](https://github.com/walidboulanouar/freefall#features) includes a floating companion, background and guide modes, spoken responses, shortcuts, a demo, local speech support and timing reports. The [license](https://github.com/walidboulanouar/freefall/blob/main/LICENSE) is MIT. This comparison uses public documentation. Drive uses original code, UI, prompts and tests. No third-party code, assets or protocol definitions were imported.

Orbit keeps provider access in Electron's main process. A short-lived Windows helper owns UI Automation, the screen indicator and the native session. The renderer has no generic input, screenshot or shell interface. No local network listener or remote task interface is needed. Safety decisions are deterministic and independent of model confidence.

## Priorities after the five initial changes

| Order | Area | Gap and acceptance check |
| --- | --- | --- |
| 1 | Floating companion | Expand the capture indicator into a movable, accessible panel with the next target, explicit stop and a live session timer. Test occlusion, high contrast and keyboard access. |
| 2 | Visual guide | Draw a pointer and explain the target without dispatching any input. Test that guide sessions have no input capability. |
| 3 | Fast commands | Recognize a small local vocabulary for scrolling and navigation, including bounded repeat. Use the same parser, target checks, mode and confirmations. Compare with a provider round trip. |
| 4 | App-specific capture | Add a window picker, exclusions and audited profiles beyond the current three Windows apps. Refuse protected, unknown or changed windows. Test redaction per profile. |
| 5 | Streaming actions | Show incremental progress. Keep execution behind a complete, unambiguous response and a fresh observation. Test truncated streams, conflicting lines, cancellation and late responses. |
| 6 | Multiple monitors | Add explicit display selection and handle mixed scaling, negative origins, hot-plug and spanning windows. Test mapping and stop on topology changes. |
| 7 | Voice | Evaluate additional transcription providers, multilingual recognition, local speech and interruptible spoken replies. Keep recording exclusive to a deliberate hold. |
| 8 | Latency benchmarks | Measure median and p95 for capture, redaction, transport, inference, approval, dispatch, UI feedback and speech on synthetic workloads. Record durations only. Separate cold starts from warm runs. |

Background interaction, continuous listening, speculative execution and remote control are outside this rollout. Do not relax the foreground, privacy or approval boundaries to match another product.
