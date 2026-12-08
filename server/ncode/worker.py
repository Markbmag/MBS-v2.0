"""Ncode ASGI worker hosted by the MBS Node process over stdin/stdout IPC.

No TCP listener is opened. One JSON message per line; request ids multiplex concurrent
HTTP requests and WebSocket sessions. Binary payloads use base64.
"""
from __future__ import annotations

import asyncio
import base64
import json
import sys
import traceback
from urllib.parse import unquote
from typing import Any

from app.main import app as ncode_app

_out_lock: asyncio.Lock
_tasks: dict[str, asyncio.Task]
_queues: dict[str, asyncio.Queue]


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


async def emit(message: dict[str, Any]) -> None:
    async with _out_lock:
        sys.stdout.write(json.dumps(message, separators=(",", ":"), ensure_ascii=False) + "\n")
        sys.stdout.flush()


def make_scope(kind: str, message: dict[str, Any]) -> dict[str, Any]:
    raw_path = message.get("path", "/").encode("utf-8")
    headers = [(str(k).lower().encode("latin-1"), str(v).encode("latin-1"))
               for k, v in message.get("headers", [])]
    forwarded = next((v.decode("latin-1").split(",")[0].strip() for k, v in headers if k == b"x-forwarded-for"), "127.0.0.1")
    return {
        "type": kind,
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": message.get("http_version", "1.1"),
        "method": message.get("method", "GET"),
        "scheme": message.get("scheme", "http"),
        "path": unquote(message.get("path", "/")),
        "raw_path": raw_path,
        "query_string": message.get("query", "").encode("utf-8"),
        "root_path": "",
        "headers": headers,
        "client": (forwarded, 0),
        "server": ("127.0.0.1", 40000),
        "subprotocols": message.get("subprotocols", []),
        "state": {},
        "extensions": {},
    }


async def run_http(app, message: dict[str, Any]) -> None:
    rid = message["id"]
    body = base64.b64decode(message.get("body", ""))
    disconnects: asyncio.Queue = asyncio.Queue()
    _queues[rid] = disconnects
    sent_start = False

    async def receive():
        nonlocal body
        if body is not None:
            current, body = body, None
            return {"type": "http.request", "body": current, "more_body": False}
        await disconnects.get()
        return {"type": "http.disconnect"}

    async def send(event):
        nonlocal sent_start
        if event["type"] == "http.response.start":
            sent_start = True
            await emit({"type": "http.start", "id": rid, "status": event["status"],
                        "headers": [[_b64(k), _b64(v)] for k, v in event.get("headers", [])]})
        elif event["type"] == "http.response.body":
            await emit({"type": "http.body", "id": rid, "body": _b64(event.get("body", b"")),
                        "more": bool(event.get("more_body", False))})

    try:
        await app(make_scope("http", message), receive, send)
        if not sent_start:
            await emit({"type": "http.start", "id": rid, "status": 500, "headers": []})
            await emit({"type": "http.body", "id": rid, "body": _b64(b"Internal Server Error"), "more": False})
    except asyncio.CancelledError:
        raise
    except Exception:
        traceback.print_exc(file=sys.stderr)
        if not sent_start:
            await emit({"type": "http.start", "id": rid, "status": 500, "headers": []})
            await emit({"type": "http.body", "id": rid, "body": _b64(b"Internal Server Error"), "more": False})
        else:
            await emit({"type": "http.body", "id": rid, "body": "", "more": False})
    finally:
        _tasks.pop(rid, None)
        _queues.pop(rid, None)


async def run_ws(app, message: dict[str, Any]) -> None:
    rid = message["id"]
    queue: asyncio.Queue = _queues[rid]
    accepted = False

    async def receive():
        return await queue.get()

    async def send(event):
        nonlocal accepted
        typ = event["type"]
        if typ == "websocket.accept":
            accepted = True
            await emit({"type": "ws.accept", "id": rid, "subprotocol": event.get("subprotocol"),
                        "headers": [[_b64(k), _b64(v)] for k, v in event.get("headers", [])]})
        elif typ == "websocket.send":
            item = {"type": "ws.send", "id": rid}
            if event.get("text") is not None:
                item["text"] = event["text"]
            elif event.get("bytes") is not None:
                item["bytes"] = _b64(event["bytes"])
            await emit(item)
        elif typ == "websocket.close":
            await emit({"type": "ws.close", "id": rid, "code": event.get("code", 1000),
                        "reason": event.get("reason", "")})
        elif typ == "websocket.http.response.start":
            await emit({"type": "ws.reject", "id": rid, "status": event.get("status", 403)})

    try:
        await app(make_scope("websocket", message), receive, send)
        if not accepted:
            await emit({"type": "ws.close", "id": rid, "code": 1008, "reason": "Connection rejected"})
    except asyncio.CancelledError:
        raise
    except Exception:
        traceback.print_exc(file=sys.stderr)
        await emit({"type": "ws.close", "id": rid, "code": 1011, "reason": "Ncode internal error"})
    finally:
        _tasks.pop(rid, None)
        _queues.pop(rid, None)


async def main() -> None:
    global _out_lock, _tasks, _queues
    _out_lock = asyncio.Lock()
    _tasks = {}
    _queues = {}
    app = ncode_app
    async with app.router.lifespan_context(app):
        await emit({"type": "ready"})
        while True:
            line = await asyncio.to_thread(sys.stdin.readline)
            if not line:
                break
            try:
                message = json.loads(line)
                kind = message.get("type")
                rid = message.get("id")
                if kind in ("http.start", "ws.start") and rid:
                    if kind == "ws.start":
                        _queues[rid] = asyncio.Queue()
                        await _queues[rid].put({"type": "websocket.connect"})
                    runner = run_http if kind == "http.start" else run_ws
                    _tasks[rid] = asyncio.create_task(runner(app, message))
                elif kind == "ws.receive" and rid in _queues:
                    if "bytes" in message:
                        event = {"type": "websocket.receive", "bytes": base64.b64decode(message["bytes"])}
                    else:
                        event = {"type": "websocket.receive", "text": message.get("text", "")}
                    await _queues[rid].put(event)
                elif kind == "ws.disconnect" and rid in _queues:
                    await _queues[rid].put({"type": "websocket.disconnect", "code": message.get("code", 1000)})
                elif kind == "cancel" and rid in _tasks:
                    _tasks[rid].cancel()
                elif kind == "shutdown":
                    break
            except Exception:
                traceback.print_exc(file=sys.stderr)
    for task in list(_tasks.values()):
        task.cancel()
    if _tasks:
        await asyncio.gather(*_tasks.values(), return_exceptions=True)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception:
        traceback.print_exc(file=sys.stderr)
        raise
