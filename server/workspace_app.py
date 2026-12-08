"""Run the bundled application against the MBS MySQL configuration."""
import os
import time
from pathlib import Path
from sqlalchemy import Double, Float, URL, create_engine, inspect, select
from app.api import create_app
import app.api as api
from app.appdb import AppDB, User, metadata, users_table
from app.config import ConnectionConfig, Settings


def build_default_app():
    sources = {}
    for key in ("DB", "MES", "LES", "NOTES", "BMS", "HUNTERWA"):
        if os.getenv(key + "_HOST") and os.getenv(key + "_NAME"):
            sources[key] = ConnectionConfig(key, os.environ[key + "_NAME"], "mysql",
                os.environ[key + "_NAME"], os.environ[key + "_HOST"], int(os.getenv(key + "_PORT", "3306")),
                os.getenv(key + "_USER"), os.getenv(key + "_PASSWORD"), id_hints=("vin", "serial", "id"))
    if "NOTES" not in sources:
        raise RuntimeError("Задайте NOTES_HOST и NOTES_NAME в server/.env: Kanban MBS хранится в NOTES.")
    notes = sources["NOTES"]
    engine = create_engine(URL.create("mysql+pymysql", username=notes.user, password=notes.password,
        host=notes.host, port=notes.port, database=notes.database, query={"charset":"utf8mb4"}),
        pool_pre_ping=True, connect_args={"connect_timeout":5})
    # Retain SQLAlchemy's logical keys for foreign-key resolution.
    for table in metadata.sorted_tables:
        if not table.name.startswith("mbs_"):
            table.name = "mbs_" + table.name
        for column in table.columns:
            if isinstance(column.type, Float):
                column.type = Double()
    required_kanban_tables = {
        "mbs_kanban_activity", "mbs_kanban_attachments", "mbs_kanban_board_members",
        "mbs_kanban_boards", "mbs_kanban_card_assignees", "mbs_kanban_card_labels",
        "mbs_kanban_card_links", "mbs_kanban_card_names", "mbs_kanban_cards",
        "mbs_kanban_checklist_items", "mbs_kanban_columns", "mbs_kanban_comments",
        "mbs_kanban_labels",
    }
    with engine.connect() as conn:
        inspector = inspect(conn)
        missing = sorted(required_kanban_tables - set(inspector.get_table_names()))
        if missing:
            engine.dispose()
            raise RuntimeError("В NOTES отсутствуют таблицы Kanban: " + ", ".join(missing))
        card_columns = {column["name"] for column in inspector.get_columns("mbs_kanban_cards")}
        if "repeat_rule" not in card_columns:
            engine.dispose()
            raise RuntimeError("В NOTES.mbs_kanban_cards требуется колонка repeat_rule.")
        missing_columns = []
        for table in metadata.sorted_tables:
            if table.name not in required_kanban_tables:
                continue
            actual = {column["name"] for column in inspector.get_columns(table.name)}
            missing_columns.extend(
                f"{table.name}.{column.name}" for column in table.columns if column.name not in actual
            )
        if missing_columns:
            engine.dispose()
            raise RuntimeError("В таблицах NOTES отсутствуют колонки Kanban: " + ", ".join(missing_columns))

    # Остальные служебные таблицы Ncode создаются в NOTES; 13 Kanban-таблиц
    # должны быть подготовлены заранее.
    metadata.create_all(engine)
    with engine.begin() as conn:
        if conn.execute(select(users_table.c.id).where(users_table.c.id == 1)).first() is None:
            conn.execute(users_table.insert().values(id=1, username="MBS", password_hash="disabled",
                role="admin", created_at=time.time()))
    class NotesDB(AppDB):
        def __init__(self):
            self.engine = engine
            self.path = Path(__file__).parent / "data/workspaces/workspace"
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.cipher = None
            self.open_connections = set()
    api.ANONYMOUS = User(id=1, username="MBS", role="admin")
    return create_app(Settings(auth_enabled=False, demo_enabled=False, scheduler_enabled=False),
                      sources, NotesDB())
