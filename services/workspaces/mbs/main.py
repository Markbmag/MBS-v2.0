"""Loopback worker for MBS Kanban and Search Engine."""
import hashlib
import hmac
import os
import threading
from pathlib import Path
from typing import Literal
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import URL, create_engine, inspect

from .appdb import AppDB, User, metadata
from .config import ConnectionConfig, Settings
from .db import ConnectionRegistry
from .kanban.routes import register_kanban_routes
from .search import SearchOptions, start_search_thread
from .tasks import TaskStore

root = Path(__file__).resolve().parents[3]
load_dotenv(root / "server" / ".env")
password = os.environ.get("MBS_WORKSPACE_PASSWORD")
if not password:
    raise RuntimeError("Set MBS_WORKSPACE_PASSWORD in server/.env")
bridge_key = hmac.new(password.encode(), b"workspace-worker", hashlib.sha256).hexdigest()

def bridge(x_mbs_service: str = Header(default="")):
    if not hmac.compare_digest(x_mbs_service.encode(), bridge_key.encode()):
        raise HTTPException(401, "Требуется пароль сервиса MBS")
    return User()

app = FastAPI(title="MBS Workspaces", dependencies=[Depends(bridge)], docs_url=None, redoc_url=None, openapi_url=None)
settings = Settings(search_workers=2, db_pool_size=3)
sources = {}
for key in ("DB", "NOTES", "MES", "LES", "HUNTERWA", "BMS"):
    if os.getenv(key + "_HOST") and os.getenv(key + "_NAME"):
        sources[key] = ConnectionConfig(key, os.environ[key + "_NAME"], "mysql", os.environ[key + "_NAME"],
            os.environ[key + "_HOST"], int(os.getenv(key + "_PORT", "3306")), os.getenv(key + "_USER"),
            os.getenv(key + "_PASSWORD"), id_hints=("vin", "serial", "id"))
registry = ConnectionRegistry(sources, settings)
if "NOTES" not in sources:
    raise RuntimeError("Set NOTES_HOST and NOTES_NAME in server/.env for the Kanban database.")
notes = sources["NOTES"]
engine = create_engine(URL.create("mysql+pymysql", username=notes.user, password=notes.password, host=notes.host,
    port=notes.port, database=notes.database, query={"charset":"utf8mb4"}), pool_pre_ping=True, pool_size=4,
    max_overflow=2, connect_args={"connect_timeout":5})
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
        raise RuntimeError("Missing Kanban tables in NOTES: " + ", ".join(missing))
    card_columns = {column["name"] for column in inspector.get_columns("mbs_kanban_cards")}
    if "repeat_rule" not in card_columns:
        engine.dispose()
        raise RuntimeError("NOTES.mbs_kanban_cards must contain the repeat_rule column.")
files = Path(os.environ.get("MBS_WORKSPACE_DATA", root / "server" / "data" / "workspaces"))
register_kanban_routes(app, app_db=AppDB(engine, files / "workspace"), settings=settings,
                       current_user=bridge)

@app.on_event("shutdown")
def close_workspace_connections():
    registry.dispose_all()
    engine.dispose()

tasks = TaskStore(900, max_tasks=30)
search_lock = threading.Lock()

class Search(BaseModel):
    connection: str
    phrase: str = Field(min_length=1, max_length=256)
    mode: Literal["contains","exact","starts_with"] = "contains"
    case_sensitive: bool = False
    numeric: bool = False
    dates: bool = False
    tables: list[str] = Field(default_factory=list, max_length=100)
    limit: int = Field(default=10, ge=1, le=100)

@app.get("/api/search-engine/sources")
def list_sources():
    return [{"key": key, "name": cfg.label} for key, cfg in sources.items()]

@app.post("/api/search-engine/tasks")
def search(body: Search):
    if body.connection not in sources or not body.phrase.strip():
        raise HTTPException(400, "Проверьте источник и строку поиска")
    options = SearchOptions(phrase=body.phrase.strip(), match_mode=body.mode, case_sensitive=body.case_sensitive,
        include_numeric=body.numeric, include_dates=body.dates, tables=body.tables, row_limit=body.limit)
    with search_lock:
        if tasks.running_count(None) >= 3:
            raise HTTPException(429, "Уже выполняются три поиска")
        task = tasks.create(body.connection, options.phrase, settings.max_total_results)
        start_search_thread(task, registry, options, settings)
    return task.progress()

def get_task(task_id):
    task = tasks.get(task_id)
    if not task:
        raise HTTPException(404, "Поиск уже завершён или не найден")
    return task

@app.get("/api/search-engine/tasks/{task_id}")
def results(task_id: str):
    return get_task(task_id).snapshot()

@app.delete("/api/search-engine/tasks/{task_id}")
def cancel(task_id: str):
    get_task(task_id).cancel()
    return {"ok": True}

from .analytics import register
register(app, registry, engine)

if __name__ == "__main__":
    import uvicorn
    metadata.create_all(engine)
    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("MBS_WORKSPACE_PORT", "4081")))
