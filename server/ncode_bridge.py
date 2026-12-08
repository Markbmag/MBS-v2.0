from __future__ import annotations

import asyncio
import base64
import json
import sys
import traceback
from pathlib import Path
from typing import Any

NCODE_BACKEND = Path(__file__).resolve().parents[1] / 'services' / 'ncode' / 'backend'
sys.path.insert(0, str(NCODE_BACKEND))

from workspace_app import build_default_app


def _b64(value: str | None) -> bytes:
    return base64.b64decode(value or "")


def _scope(data: dict[str, Any], kind: str) -> dict[str, Any]:
    headers = [
        (str(name).encode("latin-1"), _b64(value))
        for name, value in data.get("headers", [])
    ]
    scope: dict[str, Any] = {
        "type": kind,
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": data.get("http_version", "1.1"),
        "method": data.get("method", "GET"),
        "scheme": data.get("scheme", "http"),
        "path": data.get("path", "/"),
        "raw_path": _b64(data.get("raw_path")),
        "query_string": _b64(data.get("query_string")),
        "root_path": "",
        "headers": headers,
        "server": tuple(data.get("server") or ("127.0.0.1", 40000)),
        "client": tuple(data.get("client") or ("127.0.0.1", 0)),
    }
    if kind == "websocket":
        scope["subprotocols"] = data.get("subprotocols", [])
    return scope


async def main() -> None:
    app = build_default_app()
    queues: dict[str, asyncio.Queue] = {}
    tasks: dict[str, asyncio.Task] = {}
    write_lock = asyncio.Lock()

    async def emit(message: dict[str, Any]) -> None:
        async with write_lock:
            sys.stdout.write(json.dumps(message, ensure_ascii=False, separators=(",", ":")) + "\n")
            sys.stdout.flush()

    async def run_http(request_id: str, data: dict[str, Any], queue: asyncio.Queue) -> None:
        started = False
        finished = False

        async def receive() -> dict[str, Any]:
            return await queue.get()

        async def send(message: dict[str, Any]) -> None:
            nonlocal started, finished
            kind = message["type"]
            if kind == "http.response.start":
                started = True
                await emit({
                    "type": "http.start",
                    "id": request_id,
                    "status": message["status"],
                    "headers": [
                        [name.decode("latin-1"), base64.b64encode(value).decode("ascii")]
                        for name, value in message.get("headers", [])
                    ],
                })
            elif kind == "http.response.body":
                body = message.get("body", b"")
                await emit({
                    "type": "http.chunk",
                    "id": request_id,
                    "data": base64.b64encode(body).decode("ascii"),
                })
                if not message.get("more_body", False):
                    finished = True
                    await emit({"type": "http.end", "id": request_id})

        try:
            await app(_scope(data, "http"), receive, send)
            if not finished:
                if not started:
                    await emit({"type": "http.start", "id": request_id, "status": 204, "headers": []})
                await emit({"type": "http.end", "id": request_id})
        except Exception as exc:
            traceback.print_exc(file=sys.stderr)
            if not started:
                await emit({
                    "type": "http.start",
                    "id": request_id,
                    "status": 500,
                    "headers": [["content-type", base64.b64encode(b"application/json; charset=utf-8").decode("ascii")]],
                })
                body = json.dumps({"detail": "Ncode internal error", "error": str(exc)}).encode()
                await emit({"type": "http.chunk", "id": request_id, "data": base64.b64encode(body).decode("ascii")})
            await emit({"type": "http.end", "id": request_id})
        finally:
            queues.pop(request_id, None)
            tasks.pop(request_id, None)

    async def run_websocket(request_id: str, data: dict[str, Any], queue: asyncio.Queue) -> None:
        async def receive() -> dict[str, Any]:
            return await queue.get()

        async def send(message: dict[str, Any]) -> None:
            kind = message["type"]
            if kind == "websocket.accept":
                await emit({"type": "ws.accept", "id": request_id, "subprotocol": message.get("subprotocol")})
            elif kind == "websocket.send":
                if message.get("text") is not None:
                    await emit({"type": "ws.send", "id": request_id, "text": message["text"]})
                elif message.get("bytes") is not None:
                    await emit({"type": "ws.send", "id": request_id, "binary": base64.b64encode(message["bytes"]).decode("ascii")})
            elif kind == "websocket.close":
                await emit({"type": "ws.close", "id": request_id, "code": message.get("code", 1000), "reason": message.get("reason", "")})

        try:
            await app(_scope(data, "websocket"), receive, send)
        except Exception:
            traceback.print_exc(file=sys.stderr)
            await emit({"type": "ws.close", "id": request_id, "code": 1011, "reason": "Ncode internal error"})
        finally:
            queues.pop(request_id, None)
            tasks.pop(request_id, None)

    async with app.router.lifespan_context(app):
        await emit({"type": "ready"})
        while True:
            line = await asyncio.to_thread(sys.stdin.readline)
            if not line:
                break
            try:
                message = json.loads(line)
                kind = message.get("type")
                request_id = str(message.get("id", ""))
                if kind in ("http.start", "ws.start"):
                    queue = asyncio.Queue()
                    queues[request_id] = queue
                    if kind == "ws.start":
                        queue.put_nowait({"type": "websocket.connect"})
                        task = asyncio.create_task(run_websocket(request_id, message["scope"], queue))
                    else:
                        task = asyncio.create_task(run_http(request_id, message["scope"], queue))
                    tasks[request_id] = task
                elif kind == "http.body":
                    queue = queues.get(request_id)
                    if queue:
                        queue.put_nowait({
                            "type": "http.request",
                            "body": _b64(message.get("data")),
                            "more_body": False,
                        })
                elif kind == "http.disconnect":
                    queue = queues.get(request_id)
                    if queue:
                        queue.put_nowait({"type": "http.disconnect"})
                elif kind == "ws.message":
                    queue = queues.get(request_id)
                    if queue:
                        event: dict[str, Any] = {"type": "websocket.receive"}
                        if message.get("binary") is not None:
                            event["bytes"] = _b64(message["binary"])
                        else:
                            event["text"] = message.get("text", "")
                        queue.put_nowait(event)
                elif kind == "ws.disconnect":
                    queue = queues.get(request_id)
                    if queue:
                        queue.put_nowait({
                            "type": "websocket.disconnect",
                            "code": message.get("code", 1000),
                            "reason": message.get("reason", ""),
                        })
                elif kind == "shutdown":
                    break
            except Exception:
                traceback.print_exc(file=sys.stderr)

    for task in list(tasks.values()):
        task.cancel()
    await asyncio.gather(*tasks.values(), return_exceptions=True)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception:
        traceback.print_exc(file=sys.stderr)
        raise
