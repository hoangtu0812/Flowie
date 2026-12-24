import re

from app.modules.mcp.instructions import INSTRUCTIONS_PREAMBLE, server_instructions
from app.modules.mcp.registry import TOOLS
from app.modules.mcp.transport import SERVER_INSTRUCTIONS, _text, _without_titles


def test_workflow_instructions_name_only_registered_tools():
    # Field names such as `targetDate` are camelCase, so this pattern only picks tool names.
    named = set(re.findall(r"`([a-z_]+)`", SERVER_INSTRUCTIONS))
    assert named, "the workflow should name the tools agents must call"
    assert named <= set(TOOLS), sorted(named - set(TOOLS))
    for step in (
        "add_comment", "transition_issue", "upsert_feature_doc", "get_feature_docs", "update_issue",
        "start_issue", "finish_issue",
    ):
        assert step in named


def test_custom_workflow_keeps_the_fixed_preamble():
    assert SERVER_INSTRUCTIONS.startswith(INSTRUCTIONS_PREAMBLE + "\n\n")
    assert server_instructions("") == SERVER_INSTRUCTIONS
    custom = server_instructions("Only comment.")
    assert custom == INSTRUCTIONS_PREAMBLE + "\n\nOnly comment."


def test_ui_map_guide_names_only_registered_tools():
    from app.modules.ui_map.guide import UI_MAP_GUIDE

    # Tool names have an underscore; field names in backticks (`key`, `head`) do not.
    named = set(re.findall(r"`([a-z]+_[a-z_]+)`", UI_MAP_GUIDE))
    assert {"get_ui_canvas", "get_ui_kit", "set_ui_kit", "upsert_ui_screens", "get_feature_docs"} <= named
    assert named <= set(TOOLS), sorted(named - set(TOOLS))
    assert "get_ui_map_guide" in re.findall(r"`([a-z_]+)`", SERVER_INSTRUCTIONS)


def test_what_agents_read_is_compact():
    # Vietnamese letters stay letters, and a field called `title` stays while generated titles go (DTD-1972).
    # VI: Chữ tiếng Việt giữ nguyên, và trường tên `title` được giữ còn title tự sinh thì bỏ (DTD-1972).
    assert _text({"title": "Điều phối", "n": [1, 2]}) == '{"title":"Điều phối","n":[1,2]}'
    schema = _without_titles(TOOLS["create_issue"].model.model_json_schema())
    assert "title" in schema["properties"] and "title" in schema["required"]
    assert "title" not in schema and "title" not in schema["properties"]["title"]
    assert schema["properties"]["title"]["minLength"] == 2
