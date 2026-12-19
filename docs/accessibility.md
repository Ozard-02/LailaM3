# Accessibility notes

> Status: **living reference** · Last verified 2026-11-29.

## What is implemented

- Every interactive control has an accessible name (`IconButton`, nav items,
  player controls, queue actions, playlist toggles).
- Display/large-title/title text is exposed as a heading (`Text` adds
  `accessibilityRole="header"` automatically). On web, page and large titles
  map to level 1 and title variants (sections and sheets) to level 2.
- Web keyboard shortcuts:
  - `/` focuses Library search;
  - Space toggles playback outside inputs/buttons;
  - ArrowLeft/ArrowRight seek 5 s;
  - Escape closes sheets/player or modal routes;
  - Alt+↑/↓ reorders the queue.
- `:focus-visible` draws a 2 px outline on buttons and inputs; the TextInput
  `outline: none` override was removed.
- Progress bars expose an adjustable role, a label ("Playback position",
  "Download progress") and the current value.
- `prefers-reduced-motion` disables Reanimated press/marquee/skeleton motion and
  CSS animations.
- The offline banner and status states are text, not colour-only.
- Queue reorder has a keyboard fallback; no drag-only operation is required.

## Verified in E2E

- `/` focuses the Library search field.
- Space pauses playback after a neutral click.
- Escape closes the player.
- Tab reaches a control with a visible focus ring and an accessible name.
- The player exposes a slider named "Playback position".
- Page titles are `h1` (level 1) and section headers `h2` (level 2) on web.

## Known gaps / manual audit

- Screen-reader pass with TalkBack (Android) and Firefox/NVDA or Orca is still
  manual.
- Text contrast is enforced by `tests/theme/contrast.test.ts`: primary,
  secondary and tertiary text must meet WCAG AA (4.5:1) on the background,
  surface and elevated tokens in both themes. Custom accent presets are still
  corrected by `accentPair`; extreme custom hex values should be checked by eye.
- Focus order inside long virtualised lists is not explicitly managed.
- The mini-player drag transition has no keyboard equivalent for opening the
  player; tapping/Enter on the pill still works.
