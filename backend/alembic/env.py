from alembic import context
from app.core.database import data_directory, make_engine
from app.models.v1 import metadata


def migrate(connection):
    context.configure(
        connection=connection, target_metadata=metadata, render_as_batch=True
    )
    with context.begin_transaction():
        context.run_migrations()


connection = context.config.attributes.get("connection")
if connection is None:
    engine = make_engine(data_directory())
    with engine.begin() as connection:
        migrate(connection)
    engine.dispose()
else:
    migrate(connection)
