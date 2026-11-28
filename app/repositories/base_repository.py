import sqlite3
from abc import ABC
from pathlib import Path


class BaseRepository(ABC):
    _initialized_dbs: set[tuple[type, str]] = set()
    _wal_configured: set[str] = set()

    def __init__(self, db_path: str):
        self.db_path = db_path
        key = (type(self), db_path)
        if key not in BaseRepository._initialized_dbs or not Path(db_path).exists():
            self._init_db()
            BaseRepository._initialized_dbs.add(key)

    def _get_connection(self):
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 15000")
        conn.execute("PRAGMA temp_store = MEMORY")
        conn.execute("PRAGMA cache_size = -16000")
        if self.db_path != ":memory:" and self.db_path not in BaseRepository._wal_configured:
            try:
                conn.execute("PRAGMA journal_mode = WAL")
                conn.execute("PRAGMA synchronous = NORMAL")
            except sqlite3.OperationalError:
                pass
            BaseRepository._wal_configured.add(self.db_path)
        return conn

    def _init_db(self):
        """Implement database initialization and migrations in subclasses."""
        pass
