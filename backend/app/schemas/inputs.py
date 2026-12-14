from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.services.outbound import parse_url, validate_headers

Method = Literal["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Input):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class Project(Input):
    name: str = Field(min_length=1, max_length=100, pattern=r"\S")
    description: str = Field(default="", max_length=1000)


class Destination(Input):
    url: str = Field(min_length=1, max_length=2048)
    method: Method = "GET"
    headers: dict[str, str] = Field(default_factory=dict, max_length=32)
    timeout: int = Field(default=8, ge=1, le=20)

    @field_validator("url")
    @classmethod
    def valid_url(cls, value):
        parse_url(value)
        return value

    @field_validator("headers")
    @classmethod
    def valid_headers(cls, value):
        validate_headers(value)
        return value


class Endpoint(Destination):
    name: str = Field(min_length=1, max_length=100, pattern=r"\S")
    expected: int = Field(default=200, ge=100, le=599)
    interval: int = Field(default=60, ge=15, le=86400)
    threshold_ms: int = Field(default=1000, ge=1, le=120000)
    failures: int = Field(default=3, ge=1, le=20)
    active: bool = True
    preserve_headers: bool = False


class Execution(Destination):
    query: list[tuple[str, str]] = Field(default_factory=list, max_length=64)
    body: str = Field(default="", max_length=32768)
    body_type: Literal["text", "json"] = "text"
    bearer: str = Field(default="", max_length=4096)
