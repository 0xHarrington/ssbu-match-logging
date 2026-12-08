# storage.py
import logging
import os
import stat
import tempfile
from collections.abc import Callable

import pandas as pd

logger = logging.getLogger("app")


def _atomic_replace(path: str, write: Callable[[str], None]) -> None:
    """Replace *path* atomically: temp file in the same directory, fsync, rename.

    A crash mid-write can only lose the temp file; the target is either the
    previous file or the fully written new one, never a truncated mix.
    """
    directory = os.path.dirname(path) or "."
    prefix = "." + os.path.basename(path) + "."
    tmp: str | None = None
    try:
        fd, tmp = tempfile.mkstemp(dir=directory, prefix=prefix, suffix=".tmp")
        os.close(fd)
        write(tmp)
        with open(tmp, "rb") as f:
            os.fsync(f.fileno())
        if os.path.exists(path):
            # Keep the target's permission bits; mkstemp's 0600 must never
            # become the real file's mode.
            os.chmod(tmp, stat.S_IMODE(os.stat(path).st_mode))
        else:
            os.chmod(tmp, 0o644)
        os.replace(tmp, path)
        try:
            dir_fd = os.open(directory, os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass
    finally:
        if tmp is not None and os.path.exists(tmp):
            try:
                os.unlink(tmp)
            except OSError:
                pass


def _atomic_write_csv(df: pd.DataFrame, path: str) -> None:
    """Atomically replace *path* with *df* written as CSV (no index)."""
    _atomic_replace(path, lambda tmp: df.to_csv(tmp, index=False))
