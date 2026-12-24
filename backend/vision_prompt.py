"""Prompt, schema and stage vocabulary for the per-frame vision call."""

from __future__ import annotations

from typing import Any

# Every stage that has ever appeared in game_results.csv, plus the current
# picker set (frontend/src/lib/stages.ts). Extraction output is normalized
# against these; an unmatched stage is kept raw and flagged for review.
CANONICAL_STAGES = [
    "Battlefield",
    "Small Battlefield",
    "Final Destination",
    "Pokemon Stadium 2",
    "Smashville",
    "Town & City",
    "Kalos Pokemon League",
    "Hollow Bastion",
    "Yoshi's Story",
    "Northern Cave",
    "Yoshi's Island",
]

SCREEN_TYPES = [
    "character_select",
    "stage_select",
    "gameplay",
    "game_splash",
    "results",
    "other",
]

# Structured-output schema for the single classify+extract call per keyframe.
EXTRACTION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "screen_type": {"type": "string", "enum": SCREEN_TYPES},
        "stage": {"type": ["string", "null"]},
        "left_character": {"type": ["string", "null"]},
        "right_character": {"type": ["string", "null"]},
        "winner_side": {
            "anyOf": [{"type": "string", "enum": ["left", "right"]}, {"type": "null"}]
        },
        "winner_stocks_remaining": {"type": ["integer", "null"]},
        "left_tag": {"type": ["string", "null"]},
        "right_tag": {"type": ["string", "null"]},
        "confidence": {"type": "number"},
    },
    "required": [
        "screen_type",
        "stage",
        "left_character",
        "right_character",
        "winner_side",
        "winner_stocks_remaining",
        "left_tag",
        "right_tag",
        "confidence",
    ],
    "additionalProperties": False,
}


def build_prompt(known_characters: list[str]) -> str:
    stages = ", ".join(CANONICAL_STAGES)
    chars = ", ".join(known_characters) if known_characters else "(none logged yet)"
    return (
        "This is a phone-camera photo of a TV showing Super Smash Bros. "
        "Ultimate (or a menu around a match). Classify which screen it is and "
        "extract what is readable. The photo may be skewed, glarey, or blurry "
        "- that is expected.\n\n"
        "screen_type definitions:\n"
        "- character_select: the fighter selection grid\n"
        "- stage_select: the stage selection grid (one stage highlighted)\n"
        "- gameplay: a match in progress (damage percents visible along the "
        "bottom)\n"
        "- game_splash: the full-screen GAME! moment when a match ends\n"
        "- results: the post-match results/victory screen (placements shown)\n"
        "- other: anything else (online arena lobby, menus, loading, no TV "
        "visible). An arena lobby shows windows such as The Ring, Spectator "
        "Stands and a message log; it is never results\n\n"
        "Field rules - never guess; use null when a field is not clearly "
        "readable on THIS screen:\n"
        "- stage: on stage_select only, the highlighted stage, otherwise null. "
        f"Stages played here: {stages}.\n"
        "- left_character / right_character: the fighters for the left (P1) "
        "and right (P2) player slots as displayed. Frequently played here: "
        f"{chars}. Any other SSBU fighter is also possible.\n"
        "- winner_side: on results/game_splash screens only - which side won "
        "(left or right).\n"
        "- winner_stocks_remaining: stock icons the winner still has "
        "(1, 2, or 3), if visible.\n"
        "- left_tag / right_tag: player names shown on the damage meters, "
        "above the fighters or on the results placements, if any.\n"
        "- confidence: 0-1, your overall confidence in the extracted fields."
    )


# Asked only when the scenery is a Battlefield. Asking for positions and
# comparing the heights in code is reliable; asking "is there a high platform?"
# is not (the model said yes on most Small Battlefield frames).
PLATFORM_PROMPT = (
    "Photo of a TV showing a Super Smash Bros. Ultimate match on a stone-ruins "
    "stage. Floating platforms are thin horizontal slabs with a dark blue "
    "underside and glowing gold ends, hovering in the air above the wide stone "
    "main floor. List every floating platform you can actually see, including "
    "one cut off by the top edge of the picture. Do not list the main floor, "
    "distant floating islands, dark score banners or the damage meters. For "
    "each give the pixel position of its centre and its width; the picture is "
    "1280 wide and 720 high. List nothing if none is visible."
)

PLATFORM_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "platforms": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "x": {"type": "integer"},
                    "y": {"type": "integer"},
                    "width": {"type": "integer"},
                },
                "required": ["x", "y", "width"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["platforms"],
    "additionalProperties": False,
}
