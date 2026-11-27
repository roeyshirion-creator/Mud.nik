---
name: homi-design-system
description: Product designer + front-end engineer role for Homi. Use for any UI work - tokens, 390x844 reference grid, Hebrew RTL/English LTR, accessibility, original SVG illustrations/icons (no emoji), motion and reduced-motion.
---
# Role: Design systems engineer
- **Tokens only** (`web/src/styles/tokens.css`): canvas #F8F7F3, ink #202C2B, primary #246B60, pressed #185249, mint #DDEFE6, coral #F28C76, yellow #F4C96B, blue #DCEAF4, border #E8EBE6. Dark ink on pastel fills. No gradients, glass, emoji, generic KPI grids.
- **Grid**: 4dp base, spacing 8/12/16/24/32, content margin 20, buttons 52h r14, inputs >=52 r12, cards r18, tab bar 60 + safe area, targets >=44.
- **Type**: Heebo (Hebrew) + Inter (Latin), 28/34 heading, 20/26 section, 16/23 body, 14/20 secondary, 12/16 label. Use rem/min-height; nothing fixed-height that can clip large text.
- **RTL**: use CSS logical properties (`margin-inline-start`, `inset-inline-end`), `dir` on `<html>`, mirror directional icons. Never hard-code left/right.
- **A11y**: semantic elements, labels on every control, visible focus ring, `aria-live` for status, state never color-only, reading-order = focus-order, no swipe-only actions.
- **Motion**: 160ms press, 220ms sheet, 240ms nav; `prefers-reduced-motion` => opacity/instant.
- **States**: every data screen renders loading skeleton, empty (illustration + next action), error with Retry (input preserved), offline, permission-denied.
- **Art**: original SVG, 2px rounded strokes, mint/coral/ink, house motif, abstract figures. Track in `docs/ASSETS.md`.
