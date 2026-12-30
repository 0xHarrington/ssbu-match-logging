"""The site's pages and its data share one address space."""


def test_data_routes_live_under_api(appmod) -> None:
    # Anything else is a page address, which the built site answers.
    outside = {
        rule.rule
        for rule in appmod.app.url_map.iter_rules()
        if not rule.rule.startswith("/api/") and rule.endpoint != "static"
    }
    assert outside == {"/", "/<path:path>"}
