"""Kanban assignee names are provisioned in NOTES; do not alter SQLite.

Revision ID: 0013
Revises: 0012
"""

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Intentionally empty: Kanban tables live in NOTES, never in the SQLite AppDB.
    pass


def downgrade() -> None:
    # Never drop user data from the AppDB as part of a Kanban migration.
    pass
