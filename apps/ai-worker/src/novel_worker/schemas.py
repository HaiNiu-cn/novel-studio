from typing import Literal
from pydantic import BaseModel, Field, HttpUrl

TaskType = Literal["CONTINUE", "EXPAND", "REWRITE", "POLISH", "OUTLINE", "CHARACTER", "WORLD_BUILD"]

class ModelSettings(BaseModel):
    baseUrl: str = Field(min_length=8, max_length=500)
    model: str = Field(min_length=1, max_length=120)
    apiKey: str = Field(min_length=1, max_length=500)

class TaskPayload(BaseModel):
    taskId: str
    type: TaskType
    prompt: str = Field(min_length=1, max_length=30000)
    context: str = Field(default="", max_length=30000)
    model: ModelSettings

class WorkerStatus(BaseModel):
    status: Literal["RUNNING", "COMPLETED", "FAILED"]
    output: dict | None = None
    error: str | None = None
