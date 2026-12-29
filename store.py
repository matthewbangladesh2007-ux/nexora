"""Atomic JSON writes: a restart can never leave a half written file."""
import json, os, tempfile, threading

_lock = threading.Lock()


def write(path, make):
    """make() is called inside the lock, so an older snapshot cannot overwrite a newer one."""
    with _lock:
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), suffix=".tmp")
        try:
            with os.fdopen(fd, "w") as f:
                json.dump(make(), f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
