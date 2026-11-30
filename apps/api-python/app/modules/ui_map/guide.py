"""How agents draw on the UI Map (DTD-1114), served by the MCP tool `get_ui_map_guide`.

Tool names in backticks are checked against the registry by a test. The guide is English because
agents read it; screens keep the product's own language.
VI: Cách agent vẽ trên UI Map (DTD-1114), trả về qua tool MCP `get_ui_map_guide`. Tên tool trong
VI: dấu backtick được test đối chiếu với registry. Hướng dẫn viết tiếng Anh vì agent đọc; màn hình
VI: giữ ngôn ngữ của chính sản phẩm.
"""

UI_MAP_GUIDE = """# Flowie UI Map guide

Each project repository has one UI Map: a canvas of HTML screens plus a design kit. People who do not read code use it to see and change the product, so screens must match the real UI and the real business rules. There are two jobs.

## Rules for every screen
- Follow the design kit's `guidelines` (from `get_ui_kit`) for page vs dialog, message wording, states, confirmations, forms and tables; when a task needs something they do not cover, choose the closest existing pattern and say so in the changeSummary.
- One self-contained HTML document per screen. The repository's design kit `head` is added to every screen when it is shown, so use only the kit's classes, CSS variables and component markup: no new colours, fonts, spacing or component styles.
- Extra scripts, styles and fonts only from cdn.jsdelivr.net, unpkg.com, cdnjs.cloudflare.com, cdn.tailwindcss.com or Google Fonts. Network calls are blocked: use realistic mock data (5-10 rows, real-looking names, dates, amounts), never lorem ipsum. Images: inline SVG or data URIs.
- `key` is the route pattern (for example /issues/[id]); `name` is the page title users see. Keep the product's language for every label and message.
- Every way to open another page (link, button, row, menu item, breadcrumb, tab that changes the URL) gets data-goto="<key of that page>". Dialogs, drawers and in-page tabs that keep the URL stay inside the screen, opened with inline JS.
- Every screen carries a `spec` that says what it is for, so the next agent and the reviewer do not have to guess from markup: `purpose` (one sentence: who does what here and why), `roles` (who can open it and what each role sees differently), `data` (the records and fields shown or edited), `states` (the business states the screen shows), and `rules` (one entry per business rule: `rule`, `where` on the screen, `fdsRef` as "<FDS title> > <section>", and `criterion` with the FDS acceptance criterion copied word for word when the rule satisfies one). Read the spec and the outline (`get_ui_screen` returns the outline by default) before asking for the HTML with view "both"; keep the spec true when you change the screen.
- Business flows tie the screens to the process: each flow (`get_ui_flows`, `upsert_ui_flow`) is one process the product supports, such as raising, assigning, approving and closing a work order, with ordered steps that name the screen, the action the person takes, the role that takes it, the condition for the step and its outcome (usually the status change). Screens show what the flows need: the action's button, the condition's message when it is not met, the outcome's new status.
- Business states the rules define (empty, validation error, no permission, read-only, approved/locked, loading failure) are shown either as an in-screen toggle labelled "State:" or as their own screen with a key suffix such as /issues#empty or /issues#no-access.

## A. Build or refresh a repository's UI Map from source code
Only with the repository checked out.
1. `get_project_repositories` for the repository id, then `get_ui_canvas` and `get_ui_kit` to see what exists.
2. Design kit with `set_ui_kit`: read the real styling source (theme or Tailwind config, CSS variables, global CSS, the component library). `head`: inline CSS with the tokens as CSS variables (colours, radius, font family, font sizes, spacing, shadows) and one class per component and variant (button primary/secondary/ghost/destructive, input, select, checkbox, badge, card, table, tabs, dialog, sidebar, header, toast, empty state), or the Tailwind CDN with the project's theme when the product uses Tailwind. `components`: a page with a titled section per component showing its exact markup in each state (default, disabled, error, selected). Also `guidelines`, Markdown with these sections, each from what the code already does: "Pages and dialogs" (what opens as a page, a dialog, a drawer or inline), "Messages" (tone, language, how success, error and confirmation texts are written, with examples), "States" (empty, loading, error, no permission, read-only), "Dangerous actions" (how deletions and irreversible steps are confirmed), "Forms" (labels, required marks, validation timing, button order), "Tables and lists" (columns, actions, filters, paging), "Navigation" (where each kind of page sits). Send expectedVersion from `get_ui_kit`.
3. Screens with `upsert_ui_screens` and no issueId: one per page a user can reach (read the router: Next.js app/ or pages/, React Router, Vue Router, Flutter routes, and so on). Fill each screen's `spec` from the code: guards and role checks give `roles`, the queries and props give `data`, the conditions give `states` and `rules`. Rebuild each page from its component: the same shell (header, sidebar, navigation), the same sections, fields, columns, buttons and labels in the same order, and the states from the code's conditions (roles, feature flags, empty lists, errors). Send expectedVersion (0 for a new screen) and at most 50 screens per call.
4. Flows with `upsert_ui_flow`: one per business process, read from the status enums and their transitions, approval chains, role checks and the FDS. Every step names a screen of the canvas.
5. Lay screens out by area: one column per section of the product (x steps of 360), flows top to bottom (y steps of 720), so arrows read left to right.
6. Run `check_ui_screens` without issueId and fix the broken links and missing specs it reports. Never overwrite a screen that has open proposals unless a person asks; list those screens at the end instead. Use changeSummary "Synced from <branch>@<short commit>". Finish with a short report: screens added, changed and unchanged, the kit version, and anything you could not render.

## B. Prototype for a task
No code needed.
1. `get_issue_context` for the task, then `get_feature_docs` and read the sections about behaviour, rules, roles, states and acceptance criteria with `get_document`.
2. Pick the repository (web or mobile; ask when the task does not say), then `get_ui_canvas`, `get_ui_kit`, `get_ui_flows` for the processes the task touches, and `get_ui_screen` for every screen you change and for the screens that link to them.
3. Edit the existing HTML instead of drawing anew, so untouched parts stay exactly as they are. A new screen copies the shell of a sibling screen. Keep existing data-goto links; add links for new flows and update the screens that should lead to the new ones.
4. When the task changes a process, update its flow with `upsert_ui_flow` and the task's issueId (steps added, roles or conditions changed). Update the `spec` of every screen you change or add: new rules, roles and states, each acceptance criterion of the task in a rule's `criterion`. Every rule and acceptance criterion must be visible somewhere: a field, a validation message, a disabled button with its reason, a role-specific variant, an empty or error state. Where the documents are silent, choose the simplest behaviour consistent with the rest of the product and list it as an open question.
5. `upsert_ui_screens` with the task's issueId, so the screens stay proposals until the task is done. Then run `check_ui_screens` with the issueId and fix every error (broken links, acceptance criteria no screen cites) and the warnings you can, sending the screens again until it is clean. changeSummary: one line per rule, "rule → screen and element", then "Open questions: ...". Never apply your own proposals.
6. `add_comment` on the task: the screens proposed, how the rules are covered, and the open questions.
7. When the canvas or the design kit is empty, say so: the screens cannot be checked against the real UI. Ask someone to run "Update from code" on the UI Map tab first, or continue only if the requester agrees, and mark the summary "Not checked against the real UI".
"""
