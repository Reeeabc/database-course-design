from sqlalchemy import create_engine

from .config import DATABASE_URL


engine = create_engine(
    DATABASE_URL,
    hide_parameters=True,
    pool_pre_ping=True,
    pool_recycle=1800,
    future=True,
)
