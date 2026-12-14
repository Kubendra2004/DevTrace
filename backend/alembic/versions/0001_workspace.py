"""Create DevTrace's initial SQLite schema."""

from alembic import op
from app.models.v1 import metadata

revision = "0001_workspace"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    metadata.create_all(op.get_bind())


def downgrade():
    metadata.drop_all(op.get_bind())
