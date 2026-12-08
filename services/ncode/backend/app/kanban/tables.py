"""Kanban tables in the dedicated NOTES database (not Ncode's SQLite AppDB)."""

from __future__ import annotations

from sqlalchemy import Boolean, Column, Float, Index, Integer, MetaData, String, Table, Text

# Deliberately separate metadata: AppDB migrations must never create Kanban tables in SQLite.
metadata = MetaData()

boards_table = Table(
    "mbs_kanban_boards", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("name", String(120), nullable=False),
    Column("description", Text),
    Column("color", String(16)),
    Column("owner_id", Integer, nullable=False),
    Column("archived", Boolean, nullable=False, default=False, server_default="0"),
    Column("created_at", Float, nullable=False),
    Column("updated_at", Float, nullable=False),
    Column("updated_by", String(64)),
    Column("private", Boolean, nullable=False, default=False, server_default="0"),
    Column("done_keep_days", Integer),
)

board_members_table = Table(
    "mbs_kanban_board_members", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("board_id", Integer, nullable=False, index=True),
    Column("user_id", Integer),
    Column("group_id", Integer),
    Column("role", String(8), nullable=False),
)

columns_table = Table(
    "mbs_kanban_columns", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("board_id", Integer, nullable=False, index=True),
    Column("name", String(80), nullable=False),
    Column("color", String(16)),
    Column("position", Float, nullable=False),
    Column("is_done", Boolean, nullable=False, default=False, server_default="0"),
)

labels_table = Table(
    "mbs_kanban_labels", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("board_id", Integer, nullable=False, index=True),
    Column("name", String(60), nullable=False),
    Column("color", String(16), nullable=False),
)

cards_table = Table(
    "mbs_kanban_cards", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("board_id", Integer, nullable=False, index=True),
    Column("column_id", Integer, nullable=False, index=True),
    Column("title", String(300), nullable=False),
    Column("description", Text),
    Column("priority", String(8), nullable=False, default="normal", server_default="normal"),
    Column("start_date", String(10)),
    Column("due_date", String(10)),
    Column("position", Float, nullable=False),
    Column("archived", Boolean, nullable=False, default=False, server_default="0"),
    Column("completed_at", Float),
    Column("repeat_rule", String(16)),
    Column("created_by", Integer),
    Column("created_at", Float, nullable=False),
    Column("updated_at", Float, nullable=False),
    Column("updated_by", String(64)),
    Index("ix_mbs_kanban_cards_board_column", "board_id", "column_id", "position"),
)

card_assignees_table = Table(
    "mbs_kanban_card_assignees", metadata,
    Column("card_id", Integer, primary_key=True),
    Column("user_id", Integer, primary_key=True),
)

card_labels_table = Table(
    "mbs_kanban_card_labels", metadata,
    Column("card_id", Integer, primary_key=True),
    Column("label_id", Integer, primary_key=True),
)

checklist_table = Table(
    "mbs_kanban_checklist_items", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("card_id", Integer, nullable=False, index=True),
    Column("text", String(500), nullable=False),
    Column("done", Boolean, nullable=False, default=False, server_default="0"),
    Column("done_by", String(64)),
    Column("done_at", Float),
    Column("position", Float, nullable=False),
    Column("created_at", Float, nullable=False),
)

comments_table = Table(
    "mbs_kanban_comments", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("card_id", Integer, nullable=False, index=True),
    Column("user_id", Integer, nullable=False),
    Column("body", Text, nullable=False),
    Column("created_at", Float, nullable=False),
    Column("edited_at", Float),
)

attachments_table = Table(
    "mbs_kanban_attachments", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("card_id", Integer, nullable=False, index=True),
    Column("filename", String(255), nullable=False),
    Column("content_type", String(100), nullable=False),
    Column("size", Integer, nullable=False),
    Column("file", String(80), nullable=False),
    Column("thumb", String(80)),
    Column("uploaded_by", Integer),
    Column("created_at", Float, nullable=False),
)

activity_table = Table(
    "mbs_kanban_activity", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("board_id", Integer, nullable=False, index=True),
    Column("card_id", Integer, index=True),
    Column("user_id", Integer),
    Column("action", String(40), nullable=False),
    Column("details", Text),
    Column("created_at", Float, nullable=False),
)

card_links_table = Table(
    "mbs_kanban_card_links", metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("card_id", Integer, nullable=False, index=True),
    Column("kind", String(16), nullable=False),
    Column("target_id", Integer, nullable=False),
    Column("added_by", Integer),
    Column("created_at", Float, nullable=False),
)

card_names_table = Table(
    "mbs_kanban_card_names", metadata,
    Column("card_id", Integer, primary_key=True),
    Column("name", String(80), primary_key=True),
    Column("position", Integer, nullable=False, default=0, server_default="0"),
)
