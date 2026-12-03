class EmbeddingError(Exception):
    """Raised for input the service refuses (bad type, too large, undecodable). Maps to HTTP 4xx."""
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status
