"""Retired standalone worker.

MBS Kanban and Search Engine run inside the MBS application through the Ncode
stdin/stdout bridge (server/ncode_bridge.py). This module intentionally does
not start a web server or bind a TCP port.
"""

if __name__ == "__main__":
    raise SystemExit(
        "Отдельный MBS Workspace worker удалён. Запускайте MBS стандартными командами npm run dev в каталогах server и client."
    )
