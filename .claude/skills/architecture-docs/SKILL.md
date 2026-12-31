---
name: architecture-docs
description: Write ARCHITECTURE.md files for hyperfrontend libraries. Use when creating architecture documentation, documenting design decisions, adding system overview diagrams, or explaining module composition and data flow.
---

# Architecture Docs

Create ARCHITECTURE.md at `libs/<name>/ARCHITECTURE.md`.

It explains **how** a system is designed and why; usage belongs in README.md, and the exports are listed by the API reference the docs site generates.

Open with one paragraph before the first section (most documents start "How @hyperfrontend/<name> …"). The docs site takes its leading whole sentences that fit in 160 characters as the architecture page's search result and link-card description, so the opening sentence names what the document explains in 70 to 160 characters and reads alone. The build fails past either bound.

---

## Sections

Use the sections the design needs, in this order. A small library may need three; a section with nothing to say is left out.

1. **System Overview**: a Mermaid flowchart and brief prose.
2. **Design Principles**: a numbered list, each principle with the constraint it answers; ✅/❌ code examples where a principle is easier to show than to state.
3. **Module Composition**: one row per export entry point (`.`, `./<subpath>`), with what it is responsible for and what it depends on. Not one row per file: file tables and prose import graphs drift with every refactor and repeat what the source shows.
4. **Data Flow**: a sequence diagram for each operation whose order matters.
5. **Core Interfaces**: only the contracts the design hinges on, abbreviated to the members the prose discusses, each linked to its API reference anchor (`https://www.hyperfrontend.dev/docs/libraries/<name>/#api-<Name>` for the root entry, `.../<name>/<subpath>/#api-<Name>` for a subpath). Never paste a full declaration: the reference renders it from the source.
6. **Operator contracts**: bounds, exit codes, wire formats, file layouts and other facts with no other home.
7. **Links**: the README and any guide that applies the design.

## Product documents

`libs/workspace`, `libs/forge` and `libs/features` are the three products. The site sets their architecture as designed pages and draws a figure in place of each Mermaid diagram, while GitHub keeps the diagram. Adding, removing or moving a diagram in one of them fails the docs-site build until its figure is drawn or moved to match: the figures and the section each one belongs to are listed in `PRODUCT_ARCHITECTURE_FIGURES` (`apps/docs-site/src/lib/product-architecture.ts`).

## What stays out

- Installation, usage walkthroughs and project directory trees.
- How the design came about: decisions by number, plans, phases, migrations and what the code used to do. State the design as it is and the reason it holds.
- House terms nobody outside the repository would know, unless defined at first use.
- Figures someone must remember to update; link to where the value is declared instead.

---

## Checklist

- [ ] Opening paragraph's first sentence is 70 to 160 characters and reads alone
- [ ] Every section present says something the reader needs; empty ones are gone
- [ ] Module Composition is at entry-point level
- [ ] Interfaces are abbreviated and linked to the API reference
- [ ] Every claim checked against the source
- [ ] Mermaid diagrams use `theme: base`
- [ ] No installation, usage content or directory tree
