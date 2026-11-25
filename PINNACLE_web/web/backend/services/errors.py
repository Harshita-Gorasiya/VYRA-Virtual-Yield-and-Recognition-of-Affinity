class ApiError(Exception):
    """Error with an HTTP status and a safe, user-readable message (never exposes paths or internals)."""
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
