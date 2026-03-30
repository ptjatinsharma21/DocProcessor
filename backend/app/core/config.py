from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql+asyncpg://postgres:1234@localhost:5432/docprocessor"
    SYNC_DATABASE_URL: str = "postgresql+psycopg2://postgres:1234@localhost:5432/docprocessor"
    REDIS_URL: str = "redis://localhost:6379/0"
    UPLOAD_DIR: str = "/tmp/uploads"

    class Config:
        env_file = ".env"


settings = Settings()
