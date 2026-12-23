from typing import Literal

from pydantic import BaseModel, Field

TaskType = Literal["CONTINUE", "EXPAND", "REWRITE", "POLISH", "OUTLINE", "CHARACTER", "WORLD_BUILD"]


class TaskMessage(BaseModel):
    taskId: str = Field(min_length=1, max_length=120)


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
