"""Kanban repeat/link fields are provisioned in NOTES; do not alter SQLite.

Revision ID: 0012
Revises: 0011
"""

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Intentionally empty: Kanban tables live in NOTES, never in the SQLite AppDB.
    pass


def downgrade() -> None:
    # Never drop user data from the AppDB as part of a Kanban migration.
    pass
