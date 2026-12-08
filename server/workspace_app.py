"""Run the bundled application against the MBS MySQL configuration."""
import os
import time
from pathlib import Path
from sqlalchemy import Double, Float, URL, create_engine, select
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
    metadata.create_all(engine)
    with engine.begin() as conn:
        if conn.execute(select(users_table.c.id).where(users_table.c.id == 1)).first() is None:
            conn.execute(users_table.insert().values(id=1, username="MBS", password_hash="disabled",
                role="user", created_at=time.time()))
    class NotesDB(AppDB):
        def __init__(self):
            self.engine = engine
            self.path = Path(__file__).parent / "data/workspaces/workspace"
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.cipher = None
            self.open_connections = set()
    api.ANONYMOUS = User(id=1, username="MBS", role="user")
    return create_app(Settings(auth_enabled=False, demo_enabled=False, scheduler_enabled=False),
                      sources, NotesDB())
