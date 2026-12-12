# Modernization visual direction — decision record

12 December 2026. This is a design target for the local feature branch, not a claim of completed implementation. Refero live search was unavailable because the connected subscription is inactive. Research inputs are the two user reference images, the live public/admin pages, the local rendered preview, existing TPA assets, and the Refero skill's bundled typography, color and interaction guidance.

## Design brief

Designing the public site, member portal and operational staff platform for a multidisciplinary professional association on the web. Visitors need immediate confidence and a clear reason to participate; members need useful self-service; staff need fast, accurate work. The brand must feel established and ambitious. Existing publishing, permissions and state boundaries remain intact. Real counts and content take precedence over decorative data.

## Directions considered

| Direction | Defining move | Evaluation |
| --- | --- | --- |
| Formal institution | Navy/gold canvas, editorial headings, ceremonial imagery | Credible, but risks repeating the existing conservative and spacious portal |
| Chromatic operations | Dark canvas, several colored metric panels, glowing accents | Distinct at first glance, but the rendered local Overview shows weak hierarchy and color competition |
| Civic signal **selected** | Porcelain work surface, near-black navigation, disciplined teal signal, warm brass identity detail, crisp data typography | Preserves the reference's precision while giving TPA its own brand and room for dense real workflows |

## Reference lock

**Primary source:** the user-provided dashboard images. Preserve the slim dark navigation rail, very light working canvas, compact statistic typography, generous but controlled chart/content space, and direct drill-down behavior. The images are a quality benchmark, not a layout to copy.

**Secondary source:** the live TPA public site and its Kolkata/association imagery. Preserve the human, cross-disciplinary story and real published content. The public experience can be more expressive than the staff system.

**Craft source:** Refero's bundled typography/color/craft references. Use a tight product type scale, high contrast, semantic accents, visible keyboard focus and reduced-motion support. Do not wrap every section in a colorful card.

**Role rules:** ink and porcelain form the structural canvas; teal marks active navigation and analytical focus; brass is reserved for TPA identity and selective milestones; red/amber/green represent actual state only. Decorative glow and large background gradients do not carry data. Keep genuine editorial images in the public media role, not in forms or tables.

**Media:** keep the current approved logo and published media. Public hero imagery may use existing licensed association assets after provenance review; admin screens use real charts or records, never illustrative fake statistics.

**Reject:** six unrelated card colors, oversized radius, faux chart trends, generic preview panels as substitutes for real workspaces, and forced light mode that ignores saved appearance preferences.

## Decision ledger

| Decision | Evidence | Why |
| --- | --- | --- |
| Light operational canvas with white data surfaces | User references; current dark preview comparison | Increases legibility and makes status color meaningful |
| Persistent narrow rail, expanding on hover and keyboard focus | User references; local hover screenshot | Keeps navigation reachable while preserving data width |
| Dense numerals and slim dividers for Overview | User references; live operational counts | Supports scanning without pretending counts are trends |
| Module-specific layouts behind shared controls and tokens | Live protected workspaces; local generic preview gap | Events, member review, publishing and finance are different tasks |
| Existing light/dark/system preference remains functional | `appearance.ts`; portal tests | Respects user setting and avoids a visual-only override |
| Public and member views share type/color grammar, with different composition | Product audiences and live routes | One product identity without forcing admin density onto visitors |

## Visual acceptance criteria

At desktop and phone widths, compare actual functional routes against this lock. The main heading and first useful action should be visible without excessive vertical space. Navigation must not overlap content in collapsed, hover, focus or narrow states. Status must be legible without color. Form labels, tables and dialogs need consistent type, focus and spacing. Every chart must identify its source, period and empty state. Capture screenshots and record route-level results before claiming a module complete.
