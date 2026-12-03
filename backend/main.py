from __future__ import annotations

import os
from datetime import date, datetime
from typing import Generator

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, create_engine, select, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./roadmarking.db")
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

class Base(DeclarativeBase):
    pass

class Report(Base):
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    client_id: Mapped[str | None] = mapped_column(String(80), unique=True, nullable=True, index=True)
    report_date: Mapped[date] = mapped_column(Date, index=True)
    region: Mapped[str] = mapped_column(String(100))
    operator: Mapped[str] = mapped_column(String(120))
    assistant_operator: Mapped[str] = mapped_column(String(120), default="")
    white_opening: Mapped[float] = mapped_column(Float, default=0)
    white_received: Mapped[float] = mapped_column(Float, default=0)
    white_consumed: Mapped[float] = mapped_column(Float, default=0)
    white_balance: Mapped[float] = mapped_column(Float, default=0)
    yellow_opening: Mapped[float] = mapped_column(Float, default=0)
    yellow_received: Mapped[float] = mapped_column(Float, default=0)
    yellow_consumed: Mapped[float] = mapped_column(Float, default=0)
    yellow_balance: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    items: Mapped[list["ReportItem"]] = relationship(back_populates="report", cascade="all, delete-orphan")

class ReportItem(Base):
    __tablename__ = "report_items"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("reports.id", ondelete="CASCADE"))
    address: Mapped[str] = mapped_column(String(300))
    marking_type: Mapped[str] = mapped_column(String(120))
    length_m: Mapped[float] = mapped_column(Float, default=0)
    white_rate_per_meter: Mapped[float] = mapped_column(Float, default=0)
    yellow_rate_per_meter: Mapped[float] = mapped_column(Float, default=0)
    white_consumption: Mapped[float] = mapped_column(Float, default=0)
    yellow_consumption: Mapped[float] = mapped_column(Float, default=0)
    report: Mapped[Report] = relationship(back_populates="items")

Base.metadata.create_all(bind=engine)
# Add the nullable sync identifier to databases created by an earlier version.
if "client_id" not in {column["name"] for column in inspect(engine).get_columns("reports")}:
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE reports ADD COLUMN client_id VARCHAR(80)"))
with engine.begin() as connection:
    connection.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_reports_client_id ON reports (client_id)"))

class ItemInput(BaseModel):
    address: str = Field(min_length=1, max_length=300)
    marking_type: str = Field(min_length=1, max_length=120)
    length_m: float = Field(ge=0)
    white_rate_per_meter: float = Field(default=0, ge=0)
    yellow_rate_per_meter: float = Field(default=0, ge=0)

class ReportInput(BaseModel):
    client_id: str | None = Field(default=None, max_length=80)
    report_date: date
    region: str = Field(min_length=1, max_length=100)
    operator: str = Field(min_length=1, max_length=120)
    assistant_operator: str = Field(default="", max_length=120)
    white_opening: float = Field(default=0, ge=0)
    white_received: float = Field(default=0, ge=0)
    yellow_opening: float = Field(default=0, ge=0)
    yellow_received: float = Field(default=0, ge=0)
    items: list[ItemInput] = Field(min_length=1)

class ItemOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    address: str
    marking_type: str
    length_m: float
    white_rate_per_meter: float
    yellow_rate_per_meter: float
    white_consumption: float
    yellow_consumption: float

class ReportOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    report_date: date
    region: str
    operator: str
    assistant_operator: str
    white_opening: float
    white_received: float
    white_consumed: float
    white_balance: float
    yellow_opening: float
    yellow_received: float
    yellow_consumed: float
    yellow_balance: float
    created_at: datetime
    items: list[ItemOutput]

app = FastAPI(title="Roadmarking API", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "roadmarking-api"}

@app.post("/api/reports", response_model=ReportOutput, status_code=201)
def create_report(payload: ReportInput, db: Session = Depends(get_db)) -> Report:
    if payload.client_id:
        existing = db.scalar(select(Report).where(Report.client_id == payload.client_id))
        if existing is not None:
            return existing
    white_total = sum(item.length_m * item.white_rate_per_meter for item in payload.items)
    yellow_total = sum(item.length_m * item.yellow_rate_per_meter for item in payload.items)
    report = Report(
        client_id=payload.client_id,
        report_date=payload.report_date, region=payload.region.strip(),
        operator=payload.operator.strip(), assistant_operator=payload.assistant_operator.strip(),
        white_opening=payload.white_opening, white_received=payload.white_received,
        white_consumed=white_total, white_balance=payload.white_opening + payload.white_received - white_total,
        yellow_opening=payload.yellow_opening, yellow_received=payload.yellow_received,
        yellow_consumed=yellow_total, yellow_balance=payload.yellow_opening + payload.yellow_received - yellow_total,
    )
    report.items = [
        ReportItem(
            address=item.address.strip(), marking_type=item.marking_type.strip(),
            length_m=item.length_m, white_rate_per_meter=item.white_rate_per_meter,
            yellow_rate_per_meter=item.yellow_rate_per_meter,
            white_consumption=item.length_m * item.white_rate_per_meter,
            yellow_consumption=item.length_m * item.yellow_rate_per_meter,
        ) for item in payload.items
    ]
    db.add(report)
    db.commit()
    db.refresh(report)
    return report

@app.get("/api/reports", response_model=list[ReportOutput])
def list_reports(limit: int = Query(default=100, ge=1, le=500), offset: int = Query(default=0, ge=0), db: Session = Depends(get_db)) -> list[Report]:
    statement = select(Report).order_by(Report.report_date.desc(), Report.id.desc())
    return list(db.scalars(statement.offset(offset).limit(limit)).unique())

@app.get("/api/reports/{report_id}", response_model=ReportOutput)
def get_report(report_id: int, db: Session = Depends(get_db)) -> Report:
    report = db.get(Report, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="گزارش پیدا نشد")
    return report
