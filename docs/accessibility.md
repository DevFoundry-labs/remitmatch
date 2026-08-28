# Accessibility

RemitMatch targets **WCAG 2.2 AA** for the core workflow (import, review, exception, approval,
export) to the practical extent testable.

## What is implemented

- **Keyboard operable** — all actions are native buttons, links, inputs, and selects; a
  "Skip to main content" link is the first focusable element.
- **Visible focus** — a high-contrast focus outline on every interactive element
  (`:focus-visible`).
- **Semantic structure** — landmarks (`banner`, `navigation`, `main`), headings, and real
  tables with `<caption>`, `scope`ed headers, and row headers.
- **Labels** — every input has an associated `<label>` (visible or `sr-only`), including each
  amount field in the allocation editor.
- **Error association** — field errors use `role="alert"` and are linked via `aria-describedby`;
  inputs set `aria-invalid` when invalid.
- **Status changes announced** — the running allocation residual is an `aria-live="polite"`
  region; import results and approvals announce via `role="status"`.
- **Contrast** — text and state badges use palette values chosen for AA contrast.

## Automated checks

Component tests assert the accessible label per amount input, `role="alert"` error announcement,
and `aria-invalid` state in `apps/web/src/components/AllocationEditor.test.tsx`.

## Manual keyboard checks (documented)

The import, review (edit + approve), exception, and export flows are operable with keyboard only:
tabbing reaches every control in logical order, the skip link works, selects and inputs are
reachable, and the save/approve buttons are reachable and correctly disabled when an allocation
is invalid.

## Known gaps

Full screen-reader transcripts and an automated axe sweep across every screen are planned; the
current release covers the core workbench component and the semantic/labelling patterns above.
