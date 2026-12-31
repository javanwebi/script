# CRM Design System — Sanat Pish

**Version:** 1.0  
**Scope:** Shared UI primitives and semantic visual tokens. This document is the contract for subsequent page-level redesign.

## Visual principles

- Persian-first, complete RTL, Vazirmatn.
- White surfaces over a quiet neutral canvas.
- Brand orange is reserved for primary actions, active navigation and focused emphasis; it must not be used as a background for every card or status.
- Secondary ink is `#55565A`; body text uses a darker semantic text token for contrast.
- Status colors communicate meaning consistently: success, warning, danger and informational.
- Components must have visible hover, focus, active, disabled, loading and error states.
- Dense enterprise screens prioritize readable hierarchy, compact but comfortable controls, aligned numeric columns and predictable action placement.

## Semantic tokens

Defined in `src/index.css`:

| Token | Purpose |
|---|---|
| `--crm-brand`, `--crm-brand-hover`, `--crm-brand-soft` | Brand and primary emphasis |
| `--crm-ink`, `--crm-text`, `--crm-muted`, `--crm-subtle` | Text hierarchy |
| `--crm-canvas`, `--crm-surface`, `--crm-surface-raised`, `--crm-surface-muted` | Page and component surfaces |
| `--crm-border`, `--crm-border-strong`, `--crm-focus` | Borders and keyboard focus |
| `--crm-success*`, `--crm-warning*`, `--crm-danger*`, `--crm-info*` | Semantic status colors |
| `--crm-radius-*`, `--crm-shadow-*` | Shape and elevation |
| `--crm-space-page`, `--crm-control-height` | Responsive page and control sizing |

## Shared primitives

- `Button`: default, secondary, outline, ghost, danger and success variants; sm/default/lg/icon sizes.
- `Input` and `Select`: common height, border, focus ring, disabled and placeholder behavior.
- `Badge`: semantic variants for statuses, not decorative category coloring.
- `Card`: shared surface, border, radius and compact responsive spacing.
- `Table`: shared header/body rhythm, sticky header and scroll container. Each domain page must still define mobile-specific priority fields/cards; horizontal scrolling is not accepted as the only mobile strategy.
- `Tabs`: horizontal overflow-safe tab strip and a clear active surface.

## Page-level contract

Every redesigned operational page must include, where relevant:

1. Page title and concise purpose.
2. Primary action in a predictable location.
3. Work queue counts and meaningful status filters.
4. Search, sort and pagination with one owner per control (no duplicate toolbars).
5. Clear empty, loading, error, stale-data and permission-denied states.
6. Visible record status, owner, next action and blocker.
7. Details reachable without losing list context.
8. Responsive mobile layout with no accidental horizontal page overflow.
9. Keyboard focus and accessible names for icon-only controls.

## Current scope and non-claims

The first implementation establishes shared tokens and applies them to Button, Input, Select, Badge, Card, Table and Tabs primitives. It does **not** by itself complete the application shell, navigation, workflow UX, individual domain pages or browser acceptance. Those are separate phases and must be verified independently.
