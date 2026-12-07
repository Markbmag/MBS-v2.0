"""MySQL connections and limits for MBS workspaces."""
from dataclasses import dataclass, field
@dataclass(frozen=True)
class EngineInfo:
    name: str                      # canonical name used everywhere
    label: str                     # shown in the UI
    driver: str                    # SQLAlchemy driver name
    default_port: int | None
    module: str | None             # python module that must be importable (None = built in)
    pip: str | None                # what to pip install if the module is missing
    file_based: bool = False       # sqlite: "database" is a file path, no host/user


ENGINES: dict[str, EngineInfo] = {
    "mysql": EngineInfo("mysql", "MySQL", "mysql+pymysql", 3306, "pymysql", "pymysql"),
}

@dataclass(frozen=True)
class ConnectionConfig:
    key: str                      # lowercase identifier used in the API, e.g. "mes"
    label: str                    # human readable name shown in the UI
    engine: str                   # normalised engine name, e.g. "mysql"
    database: str
    host: str | None = None
    port: int | None = None
    user: str | None = None
    password: str | None = field(default=None, repr=False)  # never printed
    schema: str | None = None
    # Substrings of column names that identify a record (e.g. "vin", "serial").
    # The first matching column of a result row is returned as `id_column`.
    id_hints: tuple[str, ...] = ()
    # Where the connection is defined: "env" (read-only, from .env) or "ui" (editable, stored encrypted)
    source: str = "env"

    @property
    def driver(self) -> str:
        return ENGINES[self.engine].driver

    @property
    def is_mariadb(self) -> bool:
        return self.engine == "mariadb"


@dataclass(frozen=True)
class Settings:
    search_workers: int = 2
    query_workers: int = 2
    db_pool_size: int = 3
    db_pool_overflow: int = 1
    max_total_results: int = 1000
    schema_cache_ttl_sec: int = 600
    statement_timeout_sec: int = 20
    read_only_sessions: bool = True
    kanban_max_upload_mb: int = 15
