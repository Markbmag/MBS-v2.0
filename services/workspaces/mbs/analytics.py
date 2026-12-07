"""Read-only exploration plus shared glossary and dashboard definitions."""
from typing import Literal
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import Column, Integer, String, Table, Text, JSON, insert, select, update, delete

from .appdb import metadata
from .explore import browse_table, csv_stream
from .query.compiler import compile_spec, CompileError
from .query.spec import QuerySpec
from .query.sqlguard import check_sql, bind_params, GuardError
from .schema_graph import relationships
from .search import SearchOptions
from .serialize import serialize_value

terms = Table("mbs_search_glossary", metadata, Column("id", Integer, primary_key=True),
              Column("name", String(160), nullable=False), Column("description", Text, nullable=False))
dashboards = Table("mbs_search_dashboards", metadata, Column("id", Integer, primary_key=True),
                   Column("name", String(160), unique=True, nullable=False), Column("cards", JSON, nullable=False))

class Term(BaseModel):
    name: str = Field(min_length=1,max_length=160)
    description: str = Field(min_length=1,max_length=4000)

class Sql(BaseModel):
    connection: str
    sql: str = Field(min_length=1,max_length=100000)

class Card(BaseModel):
    title: str = Field(min_length=1,max_length=160)
    query: QuerySpec | Sql

class AppendCard(BaseModel):
    name: str = Field(min_length=1,max_length=160)
    card: Card

class Dashboard(BaseModel):
    name: str = Field(min_length=1,max_length=160)
    cards: list[Card] = Field(max_length=32)

def register(app, registry, local):
    router = APIRouter(prefix="/api/search-engine")
    def source(key):
        if key not in registry.configs:
            raise HTTPException(404, "Источник не найден")
        return registry.get_config(key), registry.get_engine(key)

    @router.get("/schema/{key}")
    def schema(key: str):
        source(key)
        return {name:[c["name"] for c in cols] for name,cols in registry.get_schema(key).items()}

    @router.get("/browse/{key}")
    def browse(key: str, table: str, offset: int = Query(0,ge=0), sort: str | None=None,
               descending: bool=False, phrase: str="", csv: bool=False):
        cfg, engine = source(key)
        columns = registry.get_schema(key).get(table)
        if not columns: raise HTTPException(404, "Таблица не найдена")
        if sort and sort not in [c["name"] for c in columns]: raise HTTPException(400,"Неизвестный столбец")
        opts = dict(sort=sort, descending=descending, search=SearchOptions(phrase,include_numeric=True) if phrase else None)
        if csv:
            return StreamingResponse(csv_stream(engine,cfg,table,columns,delimiter=";",max_rows=50000,**opts),
                media_type="text/csv",headers={"Content-Disposition":'attachment; filename="mbs-export.csv"'})
        result = browse_table(engine,cfg,table,columns,limit=50,offset=offset,**opts)
        result["rows"] = [row["values"] for row in result["rows"]]
        return result

    @router.post("/query")
    def execute(query: QuerySpec | Sql):
        cfg, engine = source(query.connection)
        try:
            with engine.connect() as conn:
                # Enforce read-only even when the configured MBS account also writes reports.
                conn.exec_driver_sql("START TRANSACTION READ ONLY")
                if isinstance(query, Sql):
                    checked = check_sql(query.sql,"mysql")
                    sql, args = bind_params(checked.sql,{},engine.dialect.paramstyle,"mysql")
                    result = conn.execution_options(stream_results=True).exec_driver_sql(sql,args)
                else:
                    tables = registry.get_schema(cfg.key)
                    _, fks = registry.get_keys(cfg.key)
                    compiled = compile_spec(query,dialect="mysql",tables=tables,relationships=relationships(fks,set(tables)),
                                            default_limit=500,max_limit=500)
                    result = conn.execute(compiled.limited(1))
                with result:
                    columns = list(result.keys())
                    values = result.fetchmany(501)
                    return {"columns":columns,"rows":[{k:serialize_value(v) for k,v in zip(columns,row)}
                                                       for row in values[:500]],"has_more":len(values)>500}
        except (GuardError, CompileError, ValueError) as exc:
            raise HTTPException(400,str(exc)) from exc

    def collection(table, path, model):
        def items():
            with local.connect() as conn:
                return [dict(row) for row in conn.execute(select(table).order_by(table.c.name)).mappings()]
        def create(body):
            with local.begin() as conn:
                row = conn.execute(insert(table).values(**body.model_dump()))
                return {"id":row.inserted_primary_key[0]}
        def edit(item_id: int, body):
            with local.begin() as conn:
                if not conn.execute(update(table).where(table.c.id==item_id).values(**body.model_dump())).rowcount:
                    raise HTTPException(404,"Запись не найдена")
                return {"id":item_id}
        def remove(item_id:int):
            with local.begin() as conn:
                conn.execute(delete(table).where(table.c.id==item_id))
                return {"ok":True}
        for fn in (create,edit): fn.__annotations__["body"]=model
        router.add_api_route(path, items, methods=["GET"])
        router.add_api_route(path, create, methods=["POST"])
        router.add_api_route(path+"/{item_id}", edit, methods=["PUT"])
        router.add_api_route(path+"/{item_id}", remove, methods=["DELETE"])
    @router.post("/dashboards/append")
    def append_card(body: AppendCard):
        from sqlalchemy.dialects.mysql import insert as mysql_insert
        with local.begin() as conn:
            stmt = mysql_insert(dashboards).values(name=body.name,cards=[])
            conn.execute(stmt.on_duplicate_key_update(id=dashboards.c.id))
            row = conn.execute(select(dashboards).where(dashboards.c.name==body.name).with_for_update()).one()
            if len(row.cards) >= 32:
                raise HTTPException(400,"На дашборде уже 32 карточки")
            conn.execute(update(dashboards).where(dashboards.c.id==row.id).values(cards=[*row.cards,body.card.model_dump()]))
            return {"id":row.id}

    collection(terms,"/glossary",Term)
    collection(dashboards,"/dashboards",Dashboard)
    app.include_router(router)
