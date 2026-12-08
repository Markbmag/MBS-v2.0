"""Kanban schema is provisioned in the external NOTES database; AppDB must not create local Kanban tables.

Revision ID: 0010
Revises: 0009
"""

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Intentionally empty: Kanban tables live in NOTES, never in the SQLite AppDB.
    pass


def downgrade() -> None:
    # Never drop user data from the AppDB as part of a Kanban migration.
    pass
