from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

TaskType = Literal["CONTINUE", "EXPAND", "REWRITE", "POLISH", "OUTLINE", "CHARACTER", "WORLD_BUILD", "CONSISTENCY_CHECK"]


class TaskMessage(BaseModel):
    taskId: str = Field(min_length=1, max_length=120)


class ModelSettings(BaseModel):
    baseUrl: str = Field(min_length=8, max_length=500)
    model: str = Field(min_length=1, max_length=120)
    apiKey: str = Field(min_length=1, max_length=500)


class TaskPayload(BaseModel):
    taskId: str
    type: TaskType
    prompt: str | None = Field(default=None, min_length=1, max_length=30000)
    context: str = Field(default="", max_length=30000)
    model: ModelSettings | None = None
    existingOutput: dict[str, Any] | None = None

    @model_validator(mode="after")
    def validate_generation_inputs(self):
        if self.existingOutput is None and (self.prompt is None or self.model is None):
            raise ValueError("prompt and model are required when no prior result exists")
        return self
