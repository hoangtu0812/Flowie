from app.modules.ui_map.checks import acceptance_criteria
from app.modules.ui_map.outline import screen_outline

PAGE = """<!doctype html><html><head><style>.x{}</style><script>var a = '<h1>no</h1>'</script></head><body>
<nav><a data-goto="/orders">Orders</a> <a href="#">Help</a></nav>
<h1>Work order 23-1041906</h1>
<div role="tablist"><button role="tab" aria-selected="true">General</button><button role="tab" data-goto="/orders/[id]?tab=plan">Job plan</button></div>
<form>
  <label for="title">Title</label><input id="title" required>
  <label>Due date <input type="date" name="due"></label>
  <select aria-label="Priority"><option>Low</option><option>High</option></select>
  <textarea placeholder="Notes"></textarea>
  <button disabled>Approve</button>
  <button data-goto="/orders/[id]/assign"><svg><path d="M0"/></svg>Assign</button>
</form>
<table><tr><th>Asset</th><th>Status</th></tr><tr><td>P-1</td><td>Open</td></tr><tr><td>P-2</td><td>Done</td></tr></table>
<p role="alert">Only planners can approve.</p>
<dialog aria-label="Confirm approval"><h2>Approve this order?</h2></dialog>
</body></html>"""


def test_outline_keeps_what_people_see_and_do():
    assert screen_outline(PAGE).splitlines() == [
        "[Link] Orders → /orders",
        "# Work order 23-1041906",
        "[Tab] General (selected)",
        "[Tab] Job plan → /orders/[id]?tab=plan",
        "[Field text] Title (required)",
        "[Field date] Due date",
        "[Select] Priority: Low, High",
        "[Field textarea] Notes",
        "[Button] Approve (disabled)",
        "[Button] Assign → /orders/[id]/assign",
        "[Table] Asset | Status (2 rows)",
        "[Message] Only planners can approve.",
        "## Approve this order?",
        "[Dialog] Confirm approval",
    ]


def test_outline_is_bounded():
    assert screen_outline("".join(f"<h2>Row {i}</h2>" for i in range(400))).endswith("… 100 more lines")


def test_acceptance_criteria_are_the_bullets_under_their_heading():
    fds = """# FDS
## Quy tắc
- Not a criterion
## Tiêu chí chấp nhận
- Planner approves the order.
1. Viewer sees no Approve button
### Ghi chú
- Still under criteria
## Phạm vi
- Out of scope
"""
    assert acceptance_criteria(fds) == ["Planner approves the order.", "Viewer sees no Approve button", "Still under criteria"]
