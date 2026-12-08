"""Kanban board options are provisioned in NOTES; do not alter SQLite.

Revision ID: 0014
Revises: 0013
"""

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Intentionally empty: Kanban tables live in NOTES, never in the SQLite AppDB.
    pass


def downgrade() -> None:
    # Never drop user data from the AppDB as part of a Kanban migration.
    pass
