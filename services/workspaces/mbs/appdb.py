"""One shared workspace identity; no login accounts or account tables."""
from dataclasses import dataclass
from pathlib import Path
import logging
from sqlalchemy import MetaData, false, literal, select
from sqlalchemy.engine import Engine

metadata = MetaData()
users_table = select(literal(1).label("id"), literal("MBS").label("username"),
                     literal(True).label("is_active")).subquery()
groups_table = select(literal(0).label("id"), literal("").label("name")).where(false()).subquery()

@dataclass(frozen=True)
class User:
    id: int = 1
    username: str = "MBS"
    is_admin: bool = True
    group_ids: tuple = ()

@dataclass
class AppDB:
    engine: Engine
    path: Path

    def audit(self, user, action, **details):
        logging.getLogger("mbs.kanban").info("%s %s %s", user, action, details)
