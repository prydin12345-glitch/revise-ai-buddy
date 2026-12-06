
- Vite pre-bundles and dedupes React, React Router and React Query (vite.config.ts) — a mid-session dependency re-optimisation otherwise loads two copies and blanks the preview.

- Mark-cap gate (_shared/mark-cap-gate.ts) never runs when a saved layout (blueprint or saved profile plan, any subject) exists — saved layouts are authoritative.
