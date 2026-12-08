"""End-to-end check of the embedded Ncode Kanban against a MySQL NOTES database."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import Double, Float, URL, create_engine, select

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "services" / "ncode" / "backend"))
sys.path.insert(0, str(ROOT / "server"))

from app.appdb import metadata  # noqa: E402
from app.kanban.tables import cards_table  # noqa: E402
from workspace_app import build_default_app  # noqa: E402


def _notes_engine():
    return create_engine(
        URL.create(
            "mysql+pymysql",
            username=os.environ["NOTES_USER"],
            password=os.environ["NOTES_PASSWORD"],
            host=os.environ["NOTES_HOST"],
            port=int(os.getenv("NOTES_PORT", "3306")),
            database=os.environ["NOTES_NAME"],
            query={"charset": "utf8mb4"},
        ),
        pool_pre_ping=True,
    )


def test_embedded_kanban_persists_in_notes_mysql():
    # Simulate the 13 tables that the MBS administrator creates before startup.
    kanban_names = {
        "kanban_activity", "kanban_attachments", "kanban_board_members",
        "kanban_boards", "kanban_card_assignees", "kanban_card_labels",
        "kanban_card_links", "kanban_card_names", "kanban_cards",
        "kanban_checklist_items", "kanban_columns", "kanban_comments",
        "kanban_labels",
    }
    for table in metadata.sorted_tables:
        if table.name in kanban_names:
            table.name = "mbs_" + table.name
            for column in table.columns:
                if isinstance(column.type, Float):
                    column.type = Double()

    engine = _notes_engine()
    try:
        existing_kanban_tables = [
            table for table in metadata.sorted_tables
            if table.name.startswith("mbs_kanban_")
        ]
        metadata.create_all(engine, tables=existing_kanban_tables)
    finally:
        engine.dispose()

    app = build_default_app()
    with TestClient(app) as client:
        me = client.get("/api/auth/me")
        assert me.status_code == 200, me.text
        assert me.json()["username"] == "MBS"

        board_response = client.post("/api/kanban/boards", json={"name": "NOTES integration"})
        assert board_response.status_code == 200, board_response.text
        board_id = board_response.json()["id"]
        assert board_response.json()["owner"] == "MBS"

        detail_response = client.get(f"/api/kanban/boards/{board_id}")
        assert detail_response.status_code == 200, detail_response.text
        todo_id = detail_response.json()["columns"][0]["id"]

        card_response = client.post(
            f"/api/kanban/boards/{board_id}/cards",
            json={"column_id": todo_id, "title": "Persist in NOTES", "repeat": "weekly"},
        )
        assert card_response.status_code == 200, card_response.text
        card = card_response.json()
        assert card["repeat"] == "weekly"

    # Read through a fresh MySQL connection: the value was committed to NOTES,
    # and the database column is repeat_rule while the API field remains repeat.
    engine = _notes_engine()
    try:
        with engine.connect() as conn:
            saved_rule = conn.execute(
                select(cards_table.c.repeat_rule).where(cards_table.c.id == card["id"])
            ).scalar_one()
        assert saved_rule == "weekly"
    finally:
        engine.dispose()
