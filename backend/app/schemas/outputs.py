"""Public response contracts. Internal credential and lease columns stay private."""

from pydantic import BaseModel


class Page[T](BaseModel):
    items: list[T]
    next: str | None


class Session(BaseModel):
    access_token: str
    email: str
    expires_in: int


class ProjectView(BaseModel):
    id: str
    name: str
    description: str
    created: float


class EndpointView(BaseModel):
    id: str
    project_id: str
    name: str
    url: str
    has_headers: bool
    method: str
    expected: int
    interval: int
    timeout: int
    threshold_ms: int
    failures: int
    active: bool
    health: str
    streak: int
    due: float
    created: float


class Measurement(BaseModel):
    id: str
    created: float
    status: int | None
    latency: float
    size: int


class HistoryEntry(Measurement):
    project_id: str
    method: str
    host: str
    report_id: str | None = None


class MonitorResult(Measurement):
    endpoint_id: str
    success: bool
    health: str
    report_id: str | None


class Finding(BaseModel):
    symptom: str
    severity: str
    evidence: dict[str, str | int | float | None]
    possible_causes: list[str]
    steps: list[str]
    rule_version: int


class ResponsePreview(HistoryEntry):
    headers: dict[str, str]
    body: str
    diagnostic: Finding | None


class CheckReceipt(BaseModel):
    result_id: str | None


class IncidentView(BaseModel):
    id: str
    endpoint_id: str
    endpoint: str
    opened: float
    resolved: float | None
    reason: str


class IncidentEvent(BaseModel):
    id: str
    created: float
    message: str


class IncidentDetail(IncidentView):
    duration: float
    events: list[IncidentEvent]


class Bucket(BaseModel):
    time: float
    latency: float
    checks: int


class Analytics(BaseModel):
    total: int
    health: dict[str, int]
    checks: int
    uptime: float | None
    success_rate: float | None
    failure_rate: float | None
    average: float | None
    p95: float | None
    active_incidents: int
    series: list[Bucket]
