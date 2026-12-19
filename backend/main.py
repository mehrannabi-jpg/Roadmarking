from __future__ import annotations

import base64
import json
import hashlib
import hmac
import os
import secrets
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Generator, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, JSON, Numeric, String, create_engine, delete, func, select, inspect, text, update
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./roadmarking-demo.db" if os.getenv("ROADMARKING_DEMO") == "1" else "sqlite:///./roadmarking.db")
DEMO_MODE = os.getenv("ROADMARKING_DEMO", "") == "1"
APP_SECRET_KEY = os.getenv("APP_SECRET_KEY", "") or (secrets.token_urlsafe(48) if DEMO_MODE else "")
TOKEN_HOURS = int(os.getenv("TOKEN_HOURS", "12"))
for provider_scheme in ("postgres://", "postgresql://"):
    if DATABASE_URL.startswith(provider_scheme):
        DATABASE_URL = DATABASE_URL.replace(provider_scheme, "postgresql+psycopg://", 1)
        break
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

class Base(DeclarativeBase):
    pass

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(300))
    role: Mapped[str] = mapped_column(String(20), default="operator")
    active: Mapped[bool] = mapped_column(default=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    registration_pending: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    workspace_access: Mapped[list | None] = mapped_column(JSON, nullable=True)
    permissions: Mapped[list | None] = mapped_column(JSON, nullable=True)
    report_scope: Mapped[str | None] = mapped_column(String(12), nullable=True)

class Report(Base):
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    client_id: Mapped[str | None] = mapped_column(String(80), unique=True, nullable=True, index=True)
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    report_date: Mapped[date] = mapped_column(Date, index=True)
    region: Mapped[str] = mapped_column(String(100))
    contract_number: Mapped[str | None] = mapped_column(String(120))
    project_code: Mapped[str | None] = mapped_column(String(120), nullable=True)
    device_name: Mapped[str] = mapped_column(String(120), default="")
    operator: Mapped[str] = mapped_column(String(120))
    assistant_operator: Mapped[str] = mapped_column(String(120), default="")
    supervisor_name: Mapped[str] = mapped_column(String(120), default="")
    white_opening: Mapped[float] = mapped_column(Float, default=0)
    white_received: Mapped[float] = mapped_column(Float, default=0)
    white_consumed: Mapped[float] = mapped_column(Float, default=0)
    white_balance: Mapped[float] = mapped_column(Float, default=0)
    yellow_opening: Mapped[float] = mapped_column(Float, default=0)
    yellow_received: Mapped[float] = mapped_column(Float, default=0)
    yellow_consumed: Mapped[float] = mapped_column(Float, default=0)
    yellow_balance: Mapped[float] = mapped_column(Float, default=0)
    thinner_opening: Mapped[float] = mapped_column(Float, default=0)
    thinner_received: Mapped[float] = mapped_column(Float, default=0)
    thinner_consumed: Mapped[float] = mapped_column(Float, default=0)
    thinner_balance: Mapped[float] = mapped_column(Float, default=0)
    line_maintenance_team: Mapped[str] = mapped_column(String(120), default="")
    line_maintenance_count: Mapped[int] = mapped_column(Integer, default=0)
    vehicle_passenger: Mapped[bool] = mapped_column(default=False)
    vehicle_nissan: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    items: Mapped[list["ReportItem"]] = relationship(back_populates="report", cascade="all, delete-orphan")

class ReportItem(Base):
    __tablename__ = "report_items"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("reports.id", ondelete="CASCADE"))
    address: Mapped[str] = mapped_column(String(300))
    marking_type: Mapped[str] = mapped_column(String(120))
    pay_method: Mapped[str] = mapped_column(String(120), default="")
    material: Mapped[str] = mapped_column(String(120), default="")
    primer: Mapped[bool] = mapped_column(default=False)
    lacquer: Mapped[bool] = mapped_column(default=False)
    glass_beads: Mapped[bool] = mapped_column(default=False)
    width_cm: Mapped[int] = mapped_column(Integer, default=15)
    color: Mapped[str] = mapped_column(String(20), default="سفید")
    start_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    start_lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    end_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    end_lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    length_m: Mapped[float] = mapped_column(Float, default=0)
    line_count: Mapped[int] = mapped_column(Integer, default=1)
    total_length_m: Mapped[float] = mapped_column(Float, default=0)
    white_rate_per_meter: Mapped[float] = mapped_column(Float, default=0)
    yellow_rate_per_meter: Mapped[float] = mapped_column(Float, default=0)
    white_consumption: Mapped[float] = mapped_column(Float, default=0)
    yellow_consumption: Mapped[float] = mapped_column(Float, default=0)
    filled_parts: Mapped[float] = mapped_column(Float, default=1)
    empty_parts: Mapped[float] = mapped_column(Float, default=0)
    fill_ratio: Mapped[float] = mapped_column(Float, default=1)
    effective_length_m: Mapped[float] = mapped_column(Float, default=0)
    report: Mapped[Report] = relationship(back_populates="items")

class RegionProject(Base):
    __tablename__ = "region_projects"
    region: Mapped[str] = mapped_column(String(120), primary_key=True)
    contract_number: Mapped[str | None] = mapped_column(String(120))
    inactive: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    project_code: Mapped[str] = mapped_column(String(120))


class DualWageRate(Base):
    __tablename__ = "dual_wage_rates"
    workspace: Mapped[str] = mapped_column(String(10), primary_key=True)
    operation: Mapped[str] = mapped_column(String(120), primary_key=True)
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 2))


class OperationWageRate(Base):
    __tablename__ = "operation_wage_rates"
    workspace: Mapped[str] = mapped_column(String(10), primary_key=True)
    operation: Mapped[str] = mapped_column(String(120), primary_key=True)
    subpattern: Mapped[str] = mapped_column(String(120), primary_key=True)
    unit: Mapped[str] = mapped_column(String(20))
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 2))


class ManualPaintRate(Base):
    __tablename__ = "manual_paint_rates"
    paint: Mapped[str] = mapped_column(String(20), primary_key=True)
    unit: Mapped[str] = mapped_column(String(20), primary_key=True)
    rate: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)


class ManualWageSupplements(Base):
    __tablename__ = "manual_wage_supplements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lacquer_area: Mapped[float] = mapped_column(Float)
    lacquer_count: Mapped[float] = mapped_column(Float)
    glass: Mapped[float] = mapped_column(Float)


class ManualLayout(Base):
    __tablename__ = "manual_layouts"
    pattern: Mapped[str] = mapped_column(String(120), primary_key=True)
    subpattern: Mapped[str] = mapped_column(String(120), primary_key=True)
    unit: Mapped[str] = mapped_column(String(20))


class ReportDraft(Base):
    __tablename__ = "report_drafts"
    request_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    crew_type: Mapped[str] = mapped_column(String(10))
    revision: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class CrewWorkReport(Base):
    __tablename__ = "crew_work_reports"
    request_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    crew_type: Mapped[str] = mapped_column(String(10))
    destination: Mapped[str] = mapped_column(String(120))
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    supervisor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    report: Mapped[dict] = mapped_column(JSON)
    stock: Mapped[list] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(20), default="awaiting_return")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class WarehouseMaterial(Base):
    __tablename__ = "warehouse_materials"
    name: Mapped[str] = mapped_column(String(120), primary_key=True)
    unit: Mapped[str] = mapped_column(String(32))
    catalog_quantity: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    unit_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    packages: Mapped[list | None] = mapped_column(JSON, nullable=True)
    category: Mapped[str] = mapped_column(String(10), default="other")


class WarehouseMovement(Base):
    __tablename__ = "warehouse_movements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    request_id: Mapped[str] = mapped_column(String(80), unique=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(10))
    crew_type: Mapped[str] = mapped_column(String(10))
    destination: Mapped[str] = mapped_column(String(120))
    project_code: Mapped[str] = mapped_column(String(120))
    region: Mapped[str | None] = mapped_column(String(120), nullable=True)
    work_report_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    counted_balance: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    material: Mapped[str] = mapped_column(ForeignKey("warehouse_materials.name"))
    packaging_type: Mapped[str | None] = mapped_column(String(60), nullable=True)
    package_balance: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    unit_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    delivered_unit_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    crew_unit_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 6))
    balance: Mapped[Decimal] = mapped_column(Numeric(18, 6))
    status: Mapped[str] = mapped_column(String(20), default="posted")
    delivered_quantity: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    delivered_material: Mapped[str | None] = mapped_column(String(120), nullable=True)
    crew_quantity: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    discrepancy_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    review_note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    crew_actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reviewer_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class WarehouseBalance(Base):
    __tablename__ = "warehouse_balances"
    crew_type: Mapped[str] = mapped_column(String(10), primary_key=True)
    destination: Mapped[str] = mapped_column(String(120), primary_key=True)
    project_code: Mapped[str] = mapped_column(String(120), primary_key=True)
    material: Mapped[str] = mapped_column(ForeignKey("warehouse_materials.name"), primary_key=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 6), default=0)


class ContractTask(Base):
    due_at: Mapped[datetime | None] = mapped_column(DateTime)
    __tablename__ = "contract_tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    assignee_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    contract_number: Mapped[str] = mapped_column(String(120))
    region: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(30))
    statement_number: Mapped[int | None]
    final_statement: Mapped[bool]
    description: Mapped[str] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column(String(20), default="open")
    revision: Mapped[int] = mapped_column(default=0)
    history: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


Base.metadata.create_all(bind=engine)
with engine.begin() as connection:
    if connection.dialect.name == "postgresql":
        connection.execute(text("SET LOCAL lock_timeout = 3000"))
        connection.execute(text("SET LOCAL statement_timeout = 15000"))
    for table, field, definition in (
        ("contract_tasks", "due_at", "TIMESTAMP"),
        ("region_projects", "contract_number", "VARCHAR(120)"),
        ("region_projects", "inactive", "BOOLEAN NOT NULL DEFAULT false"),
        ("reports", "contract_number", "VARCHAR(120)"),
    ):
        if field not in {col["name"] for col in inspect(connection).get_columns(table)}:
            connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {field} {definition}"))
    user_columns = {column["name"] for column in inspect(connection).get_columns("users")}
    if "archived_at" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN archived_at TIMESTAMP"))
    if "registration_pending" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN registration_pending BOOLEAN NOT NULL DEFAULT false"))
    if "workspace_access" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN workspace_access JSON"))
    if "permissions" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN permissions JSON"))
    if "report_scope" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN report_scope VARCHAR(12)"))
    work_columns = {column["name"] for column in inspect(connection).get_columns("crew_work_reports")}
    if "supervisor_id" not in work_columns:
        connection.execute(text("ALTER TABLE crew_work_reports ADD COLUMN supervisor_id INTEGER REFERENCES users(id)"))
    connection.execute(text("CREATE INDEX IF NOT EXISTS ix_crew_work_reports_supervisor_id ON crew_work_reports (supervisor_id)"))
    connection.execute(text("UPDATE users SET display_name = 'مدیر اجرا' WHERE username = 'admin' AND role = 'admin' AND display_name <> 'مدیر اجرا'"))
    material_columns = {column["name"] for column in inspect(connection).get_columns("warehouse_materials")}
    if "packages" not in material_columns:
        connection.execute(text("ALTER TABLE warehouse_materials ADD COLUMN packages JSON"))
    for name in ("catalog_quantity", "unit_weight_kg"):
        if name not in material_columns:
            connection.execute(text(f"ALTER TABLE warehouse_materials ADD COLUMN {name} NUMERIC(18, 6)"))
    movement_columns = {column["name"] for column in inspect(connection).get_columns("warehouse_movements")}
    for name, definition in {
        "status": "VARCHAR(20) NOT NULL DEFAULT 'posted'",
        "region": "VARCHAR(120)",
        "counted_balance": "NUMERIC(18, 6)",
        "work_report_id": "VARCHAR(80)",
        "delivered_quantity": "NUMERIC(18, 6)",
        "packaging_type": "VARCHAR(60)",
        "package_balance": "NUMERIC(18, 6)",
        "unit_weight_kg": "NUMERIC(18, 6)",
        "delivered_unit_weight_kg": "NUMERIC(18, 6)",
        "crew_unit_weight_kg": "NUMERIC(18, 6)",
        "delivered_material": "VARCHAR(120)",
        "crew_quantity": "NUMERIC(18, 6)",
        "discrepancy_note": "VARCHAR(500)",
        "review_note": "VARCHAR(500)",
        "crew_actor_id": "INTEGER",
        "reviewer_id": "INTEGER",
    }.items():
        if name not in movement_columns:
            connection.execute(text(f"ALTER TABLE warehouse_movements ADD COLUMN {name} {definition}"))
    # Empty project code represents the shared balance of one crew or machine.
    # Deleting and transferring legacy rows in the same transaction makes this restart-safe.
    old_balances = connection.execute(text(
        "DELETE FROM warehouse_balances WHERE project_code <> '' "
        "RETURNING crew_type, destination, material, quantity"
    )).all()
    consolidated = {}
    for crew_type, destination, material, quantity in old_balances:
        key = (crew_type, destination, material)
        consolidated[key] = consolidated.get(key, Decimal(0)) + Decimal(str(quantity))
    for (crew_type, destination, material), quantity in consolidated.items():
        table = WarehouseBalance.__table__
        insert = sqlite_insert if engine.dialect.name == "sqlite" else postgres_insert
        connection.execute(insert(table).values(
            crew_type=crew_type, destination=destination, material=material, project_code="", quantity=quantity
        ).on_conflict_do_update(
            index_elements=["crew_type", "destination", "material", "project_code"],
            set_={"quantity": table.c.quantity + quantity},
        ))
    columns = {column["name"] for column in inspect(connection).get_columns("reports")}
    if "project_code" not in columns:
        connection.execute(text("ALTER TABLE reports ADD COLUMN project_code VARCHAR(120)"))
    if "client_id" not in columns:
        connection.execute(text("ALTER TABLE reports ADD COLUMN client_id VARCHAR(80)"))
    if "owner_user_id" not in columns:
        connection.execute(text("ALTER TABLE reports ADD COLUMN owner_user_id INTEGER"))
    if "device_name" not in columns:
        connection.execute(text("ALTER TABLE reports ADD COLUMN device_name VARCHAR(120) NOT NULL DEFAULT ''"))
    if "supervisor_name" not in columns:
        connection.execute(text("ALTER TABLE reports ADD COLUMN supervisor_name VARCHAR(120) NOT NULL DEFAULT ''"))
    for name, sql in {
        "thinner_opening": "ALTER TABLE reports ADD COLUMN thinner_opening FLOAT NOT NULL DEFAULT 0",
        "thinner_received": "ALTER TABLE reports ADD COLUMN thinner_received FLOAT NOT NULL DEFAULT 0",
        "thinner_consumed": "ALTER TABLE reports ADD COLUMN thinner_consumed FLOAT NOT NULL DEFAULT 0",
        "thinner_balance": "ALTER TABLE reports ADD COLUMN thinner_balance FLOAT NOT NULL DEFAULT 0",
        "line_maintenance_team": "ALTER TABLE reports ADD COLUMN line_maintenance_team VARCHAR(120) NOT NULL DEFAULT ''",
        "line_maintenance_count": "ALTER TABLE reports ADD COLUMN line_maintenance_count INTEGER NOT NULL DEFAULT 0",
        "vehicle_passenger": "ALTER TABLE reports ADD COLUMN vehicle_passenger BOOLEAN NOT NULL DEFAULT FALSE",
        "vehicle_nissan": "ALTER TABLE reports ADD COLUMN vehicle_nissan BOOLEAN NOT NULL DEFAULT FALSE",
    }.items():
        if name not in columns:
            connection.execute(text(sql))
    item_columns = {column["name"] for column in inspect(connection).get_columns("report_items")}
    for name in ("primer", "lacquer", "glass_beads"):
        if name not in item_columns:
            connection.execute(text(f"ALTER TABLE report_items ADD COLUMN {name} BOOLEAN NOT NULL DEFAULT FALSE"))
    if "material" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN material VARCHAR(120) NOT NULL DEFAULT ''"))
    if "pay_method" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN pay_method VARCHAR(120) NOT NULL DEFAULT ''"))
    if "filled_parts" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN filled_parts FLOAT NOT NULL DEFAULT 1"))
    if "empty_parts" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN empty_parts FLOAT NOT NULL DEFAULT 0"))
    if "fill_ratio" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN fill_ratio FLOAT NOT NULL DEFAULT 1"))
    if "effective_length_m" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN effective_length_m FLOAT NOT NULL DEFAULT 0"))
    if "line_count" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN line_count INTEGER NOT NULL DEFAULT 1"))
    if "total_length_m" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN total_length_m FLOAT NOT NULL DEFAULT 0"))
    if "width_cm" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN width_cm INTEGER NOT NULL DEFAULT 15"))
    if "color" not in item_columns:
        connection.execute(text("ALTER TABLE report_items ADD COLUMN color VARCHAR(20) NOT NULL DEFAULT 'سفید'"))
    for gps_column in ("start_lat", "start_lon", "end_lat", "end_lon"):
        if gps_column not in item_columns:
            connection.execute(text(f"ALTER TABLE report_items ADD COLUMN {gps_column} FLOAT"))
    connection.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_reports_client_id ON reports (client_id)"))

class ItemInput(BaseModel):
    material: str = Field(default="", max_length=120)
    primer: bool = False
    lacquer: bool = False
    glass_beads: bool = False
    address: str = Field(min_length=1, max_length=300)
    marking_type: str = Field(min_length=1, max_length=120)
    pay_method: str = Field(default="", max_length=120)
    width_cm: int = Field(default=15, ge=1, le=100000)
    color: str = Field(default="سفید", pattern="^(سفید|زرد)$")
    start_lat: float | None = Field(default=None, ge=-90, le=90)
    start_lon: float | None = Field(default=None, ge=-180, le=180)
    end_lat: float | None = Field(default=None, ge=-90, le=90)
    end_lon: float | None = Field(default=None, ge=-180, le=180)
    length_m: float = Field(ge=0)
    line_count: int = Field(default=1, ge=1, le=10000)
    filled_parts: float = Field(default=1, ge=0)
    empty_parts: float = Field(default=0, ge=0)
    white_rate_per_meter: float = Field(default=0, ge=0)
    yellow_rate_per_meter: float = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_marking_width(self):
        if self.pay_method == "اکستروژن عرضی":
            if self.marking_type != "منقطع" or self.filled_parts <= 0 or "اسکرید" not in self.material:
                raise ValueError("اکستروژن عرضی به نوع منقطع، طول پر مثبت و رنگ گرم اسکرید نیاز دارد")
        elif self.width_cm not in (15, 20):
            raise ValueError("عرض خط باید ۱۵ یا ۲۰ سانتی‌متر باشد")
        return self

class ReportInput(BaseModel):
    client_id: str | None = Field(default=None, max_length=80)
    report_date: date
    region: str = Field(min_length=1, max_length=100)
    contract_number: str | None = Field(default=None, max_length=120)
    project_code: str | None = Field(default=None, max_length=120)
    device_name: str = Field(default="ثبت نشده", min_length=1, max_length=120)
    operator: str = Field(min_length=1, max_length=120)
    assistant_operator: str = Field(default="", max_length=120)
    supervisor_name: str = Field(default="", max_length=120)
    white_opening: float = Field(default=0, ge=0)
    white_received: float = Field(default=0, ge=0)
    yellow_opening: float = Field(default=0, ge=0)
    yellow_received: float = Field(default=0, ge=0)
    # Supervisor-entered consumption totals belong to the report header, not operation rows.
    white_consumed: float = Field(default=0, ge=0)
    yellow_consumed: float = Field(default=0, ge=0)
    thinner_received: float = Field(default=0, ge=0)
    thinner_consumed: float = Field(default=0, ge=0)
    line_maintenance_team: str = Field(default="", max_length=120)
    line_maintenance_count: int = Field(default=0, ge=0, le=10)
    vehicle_passenger: bool = False
    vehicle_nissan: bool = False
    items: list[ItemInput] = Field(min_length=1)

def calculate_marking_ratio(filled_parts: float, empty_parts: float) -> float:
    total_parts = filled_parts + empty_parts
    return filled_parts / total_parts if total_parts > 0 else 0.0


def calculate_effective_length(length_m: float, filled_parts: float, empty_parts: float) -> float:
    return length_m * calculate_marking_ratio(filled_parts, empty_parts)


def normalized_username(name: str) -> str:
    name = unicodedata.normalize("NFC", name.strip())
    name = name.translate(str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "‌": " "}))
    return " ".join(name.split())


PERSIAN_SURNAME = re.compile(r"[آابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیءأؤئۀ]+(?: [آابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیءأؤئۀ]+)*")


class PublicRegistration(BaseModel):
    given_name: str = Field(min_length=1, max_length=40)
    surname: str = Field(min_length=1, max_length=80)
    password: str | None = Field(default=None, max_length=200)
    role: Literal["supervisor", "manager", "technical", "warehouse"]


class RegistrationOutput(BaseModel):
    username: str
    sign_in_code: str | None = None


Workspace = Literal["manual", "axial", "technical", "warehouse", "admin"]
ROLE_WORKSPACES = {
    "admin": ("manual", "axial", "technical", "warehouse", "admin"),
    "manager": ("manual",),
    "supervisor": ("axial",),
    "operator": ("manual", "axial"),
    "viewer": ("manual", "axial"),
    "technical": ("technical",),
    "technical_lead": ("technical",),
    "warehouse": ("warehouse",),
}


TECHNICAL_PERMISSIONS = ("edit_reports", "approve_reports", "review_returns", "view_wages")
ROLE_PERMISSIONS = {
    "technical": TECHNICAL_PERMISSIONS,
    "technical_lead": TECHNICAL_PERMISSIONS,
    "warehouse": ("warehouse_manual", "warehouse_axial", "issue_receipts", "manage_materials", "resolve_disputes"),
}


def require_permission(user: User, permission: str, workspace: str) -> None:
    require_workspace(user, workspace)
    if user.role != "admin" and (
        permission not in ROLE_PERMISSIONS.get(user.role, ())
        or (user.permissions is not None and permission not in user.permissions)
    ):
        raise HTTPException(403, "مدیر اجرا این دسترسی را برای حساب شما فعال نکرده است")


def allowed_workspaces(user: User) -> list[str]:
    defaults = ROLE_WORKSPACES.get(user.role, ())
    if user.role == "admin" or user.workspace_access is None:
        return list(defaults)
    return [mode for mode in defaults if mode in user.workspace_access]


def require_workspace(user: User, *workspaces: str) -> None:
    if not any(mode in allowed_workspaces(user) for mode in workspaces):
        raise HTTPException(403, "مدیر اجرا دسترسی به این محیط کاری را فعال نکرده است")


def require_warehouse_access(user: User, crew_type: str, destination: str) -> None:
    require_workspace(user, crew_type, "warehouse", "technical")
    if user.role == "warehouse":
        require_permission(user, "warehouse_" + crew_type, "warehouse")
    if user.role == "manager" and (crew_type != "manual" or destination != user.display_name):
        raise HTTPException(403, "سراکیپ فقط به انبار اکیپ خودش دسترسی دارد")
    if user.role == "supervisor" and crew_type != "axial":
        raise HTTPException(403, "ناظر محوری فقط به انبار ماشین‌های محوری دسترسی دارد")


def can_view_all_reports(user: User, *, legacy: bool = False) -> bool:
    return user.role == "admin" or (
        user.role not in ("warehouse", "manager", "supervisor") and
        (user.report_scope == "all" or (user.report_scope is None and (user.role in ("technical", "technical_lead") or (legacy and user.role == "viewer"))))
    )


class LoginInput(BaseModel):
    workspace: Workspace | None = None
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)

class OperatorInput(BaseModel):
    role: str = Field(default="operator", pattern="^(admin|manager|supervisor|operator|warehouse|viewer|technical|technical_lead)$")
    username: str = Field(min_length=3, max_length=80, pattern=r"^[a-zA-Z0-9_.-]+$")
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=10, max_length=200)

class UserOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    display_name: str
    role: str
    active: bool
    archived_at: datetime | None = None
    registration_pending: bool
    report_scope: Literal["own", "all"] | None = None
    workspace_access: list[Workspace] | None = None
    permissions: list[str] | None = None

class ItemOutput(BaseModel):
    material: str
    primer: bool
    lacquer: bool
    glass_beads: bool
    model_config = ConfigDict(from_attributes=True)
    id: int
    address: str
    marking_type: str
    pay_method: str
    width_cm: int
    color: str
    start_lat: float | None
    start_lon: float | None
    end_lat: float | None
    end_lon: float | None
    length_m: float
    line_count: int
    total_length_m: float
    white_rate_per_meter: float
    yellow_rate_per_meter: float
    white_consumption: float
    yellow_consumption: float
    filled_parts: float
    empty_parts: float
    fill_ratio: float
    effective_length_m: float

class ReportOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    report_date: date
    region: str
    contract_number: str | None = None
    project_code: str | None
    device_name: str
    operator: str
    assistant_operator: str
    supervisor_name: str
    white_opening: float
    white_received: float
    white_consumed: float
    white_balance: float
    yellow_opening: float
    yellow_received: float
    yellow_consumed: float
    yellow_balance: float
    thinner_opening: float
    thinner_received: float
    thinner_consumed: float
    thinner_balance: float
    line_maintenance_team: str
    line_maintenance_count: int
    vehicle_passenger: bool
    vehicle_nissan: bool
    created_at: datetime
    items: list[ItemOutput]

app = FastAPI(title="Roadmarking API", version="0.8.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in os.getenv("CORS_ORIGINS", "").split(",") if x.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310000)
    return "pbkdf2_sha256$310000$" + base64.urlsafe_b64encode(salt).decode() + "$" + base64.urlsafe_b64encode(digest).decode()

def verify_password(password: str, stored: str) -> bool:
    try:
        algorithm, rounds, salt_text, digest_text = stored.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        salt = base64.urlsafe_b64decode(salt_text.encode())
        expected = base64.urlsafe_b64decode(digest_text.encode())
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(rounds))
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False

def make_token(user: User) -> str:
    if not APP_SECRET_KEY:
        raise HTTPException(status_code=503, detail="سرور هنوز کلید امنیتی را تنظیم نکرده است")
    expiry = int((datetime.utcnow() + timedelta(hours=TOKEN_HOURS)).timestamp())
    payload = f"{user.id}:{expiry}"
    signature = hmac.new(APP_SECRET_KEY.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(f"{payload}:{signature}".encode()).decode().rstrip("=")

def get_current_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> User:
    if not APP_SECRET_KEY:
        raise HTTPException(status_code=503, detail="تنظیمات امنیتی سرور کامل نیست")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="ابتدا وارد سامانه شوید")
    try:
        raw = authorization[7:]
        decoded = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode()
        user_id_text, expiry_text, signature = decoded.split(":", 2)
        payload = f"{user_id_text}:{expiry_text}"
        expected = hmac.new(APP_SECRET_KEY.encode(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected) or int(expiry_text) < int(datetime.utcnow().timestamp()):
            raise ValueError("invalid token")
        user = db.get(User, int(user_id_text))
        if user is None or not user.active or user.archived_at is not None:
            raise ValueError("inactive user")
        return user
    except (ValueError, TypeError, UnicodeDecodeError):
        raise HTTPException(status_code=401, detail="نشست معتبر نیست؛ دوباره وارد شوید")

def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="این عملیات فقط برای مدیر مجاز است")
    return user

def bootstrap_admin(db: Session) -> None:
    username = os.getenv("ADMIN_USERNAME", "admin" if DEMO_MODE else "").strip()
    password = os.getenv("ADMIN_PASSWORD", "admin" if DEMO_MODE else "")
    if not DEMO_MODE and password and len(password) < 10:
        raise RuntimeError("ADMIN_PASSWORD must contain at least 10 characters outside demo mode")
    display_name = os.getenv("ADMIN_DISPLAY_NAME", "مدیر اجرا").strip()
    if not username or not password:
        return
    existing = db.scalar(select(User).where(User.username == username))
    if existing is None:
        db.add(User(username=username, display_name=display_name, password_hash=hash_password(password), role="admin", active=True))
        db.commit()

with SessionLocal() as db:
    bootstrap_admin(db)

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "roadmarking-api"}

@app.post("/api/auth/register", status_code=201, response_model=RegistrationOutput)
def register(payload: PublicRegistration, response: Response, db: Session = Depends(get_db)):
    surname = normalized_username(payload.surname)
    given_name = normalized_username(payload.given_name)
    if not PERSIAN_SURNAME.fullmatch(surname) or not given_name:
        raise HTTPException(422, "نام و نام خانوادگی را وارد کنید. نام خانوادگی باید با حروف فارسی باشد.")
    password = payload.password or None
    if password is not None and (len(password) < 10 or not password.strip()):
        raise HTTPException(422, "رمز انتخابی باید حداقل ۱۰ نویسه داشته باشد")
    if db.scalar(select(User.id).where(User.username == surname)) is not None:
        raise HTTPException(409, "این نام خانوادگی قبلاً ثبت شده است. برای حساب هم‌نام با مدیر سامانه هماهنگ کنید.")
    code = secrets.token_urlsafe(18) if password is None else None
    db.add(User(username=surname, display_name=f"{given_name} {surname}", role=payload.role,
                password_hash=hash_password(password or code), active=False, registration_pending=True,
                report_scope="own" if payload.role in ("manager", "supervisor") else None))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "این نام خانوادگی قبلاً ثبت شده است") from None
    response.headers["Cache-Control"] = "no-store"
    return RegistrationOutput(username=surname, sign_in_code=code)


@app.post("/api/auth/login")
def login(payload: LoginInput, db: Session = Depends(get_db)) -> dict:
    name = payload.username.strip()
    user = db.scalar(select(User).where(User.username == name))
    if user is None:
        user = db.scalar(select(User).where(User.username == normalized_username(name)))
    if user is None or user.archived_at is not None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="نام کاربری یا رمز عبور اشتباه است")
    if user.registration_pending:
        raise HTTPException(403, "ثبت‌نام در انتظار تأیید مدیر است")
    if not user.active:
        raise HTTPException(401, "نام کاربری یا رمز عبور اشتباه است")
    if payload.workspace is not None:
        require_workspace(user, payload.workspace)
    return {"access_token": make_token(user), "token_type": "bearer", "expires_in": TOKEN_HOURS * 3600, "user": UserOutput.model_validate(user).model_dump()}

@app.get("/api/auth/me", response_model=UserOutput)
def who_am_i(user: User = Depends(get_current_user)) -> User:
    return user

class OwnPasswordUpdate(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


@app.post("/api/auth/password", status_code=204)
def change_own_password(payload: OwnPasswordUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(422, "رمز فعلی یا کد ورود درست نیست")
    if not payload.new_password.strip():
        raise HTTPException(422, "رمز جدید نمی‌تواند فقط فاصله باشد")
    changed = db.scalar(update(User).where(User.id == user.id, User.password_hash == user.password_hash)
                        .values(password_hash=hash_password(payload.new_password)).returning(User.id))
    if changed is None:
        raise HTTPException(409, "رمز هم‌زمان تغییر کرده است. دوباره تلاش کنید.")
    db.commit()


@app.get("/api/auth/report-people")
def report_people(_: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(User.id, User.display_name, User.role).where(
        User.active.is_(True), User.archived_at.is_(None), User.registration_pending.is_(False),
        User.role.in_(("supervisor", "manager", "technical", "technical_lead", "admin"))
    ).order_by(User.display_name, User.id)).all()
    return [{"id": row.id, "name": row.display_name, "role": row.role} for row in rows]


class ContractTaskInput(BaseModel):
    due_at: AwareDatetime | None = None

    def task_values(self):
        values = self.model_dump(exclude={"revision"})
        if self.due_at:
            values["due_at"] = self.due_at.astimezone(timezone.utc).replace(tzinfo=None)
        return values

    model_config = ConfigDict(str_strip_whitespace=True)
    assignee_id: int = Field(gt=0)
    contract_number: str = Field(min_length=1, max_length=120)
    region: str = Field(min_length=1, max_length=120)
    kind: Literal["minutes", "work_order", "provisional", "statement", "satisfaction", "guarantee", "other"]
    statement_number: int | None = Field(default=None, ge=1, le=999999)
    final_statement: bool = False
    description: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def validate_statement(self):
        if self.kind == "statement":
            if self.final_statement == (self.statement_number is not None):
                raise ValueError("شماره صورت‌وضعیت یا گزینه قطعی را مشخص کنید")
        elif self.statement_number is not None or self.final_statement:
            raise ValueError("شماره فقط برای فعالیت صورت‌وضعیت قابل ثبت است")
        return self


class ContractTaskUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    action: Literal["progress", "submit", "return", "close"]
    revision: int = Field(ge=0)
    note: str = Field(min_length=1, max_length=2000)


def visible_contracts(query, user):
    if user.role == "supervisor":
        query = query.where(ContractTask.assignee_id == user.id)
    elif user.role != "admin":
        raise HTTPException(403, "دسترسی به پیگیری قراردادها مجاز نیست")
    return query


@app.get("/api/contract-tasks/deadlines")
def task_deadlines(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(ContractTask.id, ContractTask.contract_number, ContractTask.due_at).where(
        ContractTask.status == "open", ContractTask.due_at.is_not(None)
    )
    return [{"id": row.id, "contract_number": row.contract_number, "status": "open",
             "due_at": row.due_at.isoformat() + "Z"} for row in db.execute(visible_contracts(query, user))]


@app.get("/api/contract-tasks")
def list_contract_tasks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(ContractTask, User.display_name.label("assignee_name")).join(User, User.id == ContractTask.assignee_id)
    query = visible_contracts(query, user)
    return [
        {"id": task.id, "assignee_id": task.assignee_id, "assignee_name": name, "contract_number": task.contract_number,
         "due_at": task.due_at.isoformat() + "Z" if task.due_at else None,
         "region": task.region, "kind": task.kind, "statement_number": task.statement_number,
         "final_statement": task.final_statement, "description": task.description,
         "status": task.status, "revision": task.revision, "history": task.history,
         "created_at": task.created_at.isoformat() + "Z"}
        for task, name in db.execute(query.order_by(ContractTask.id.desc()))
    ]


@app.post("/api/contract-tasks", status_code=201)
def create_contract_task(payload: ContractTaskInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    assignee = db.get(User, payload.assignee_id)
    if not assignee or assignee.role != "supervisor" or not assignee.active or assignee.archived_at or assignee.registration_pending:
        raise HTTPException(422, "یک ناظر فعال انتخاب کنید")
    task = ContractTask(**payload.task_values())
    db.add(task)
    db.commit()
    return {"id": task.id}


class ContractTaskEdit(ContractTaskInput):
    revision: int = Field(ge=0)


@app.put("/api/contract-tasks/{task_id}", status_code=204)
def edit_contract_task(task_id: int, payload: ContractTaskEdit,
                       admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    task = db.get(ContractTask, task_id)
    if task is None:
        raise HTTPException(404, "فعالیت پیدا نشد")
    if task.status == "closed" or task.revision != payload.revision:
        raise HTTPException(409, "فعالیت بسته شده یا تغییر کرده است. فهرست را تازه‌سازی کنید.")
    if task.assignee_id != payload.assignee_id:
        raise HTTPException(422, "ناظر مسئول در ویرایش فعالیت قابل تغییر نیست")
    values = payload.task_values()
    if "due_at" not in payload.model_fields_set:
        values.pop("due_at")
    if all(getattr(task, field) == value for field, value in values.items()):
        return
    entry = {"action": "edit", "note": "مشخصات فعالیت ویرایش شد", "author": admin.display_name,
             "at": datetime.utcnow().isoformat() + "Z"}
    changed = db.execute(update(ContractTask)
                         .where(ContractTask.id == task_id, ContractTask.revision == payload.revision)
                         .values(**values, revision=task.revision + 1, history=[*task.history, entry]))
    if changed.rowcount != 1:
        raise HTTPException(409, "فعالیت هم‌زمان تغییر کرده است. فهرست را تازه‌سازی کنید.")
    db.commit()


@app.post("/api/contract-tasks/{task_id}/updates", status_code=204)
def update_contract_task(task_id: int, payload: ContractTaskUpdate,
                         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    transitions = {
        ("supervisor", "open", "progress"): "open",
        ("supervisor", "open", "submit"): "review",
        ("admin", "review", "return"): "open",
        ("admin", "review", "close"): "closed",
    }
    if user.role not in ("admin", "supervisor"):
        raise HTTPException(403, "دسترسی به پیگیری قراردادها مجاز نیست")
    query = select(ContractTask).where(ContractTask.id == task_id)
    if user.role == "supervisor":
        query = query.where(ContractTask.assignee_id == user.id)
    task = db.scalar(query)
    if task is None:
        raise HTTPException(404, "فعالیت پیدا نشد")
    status = transitions.get((user.role, task.status, payload.action))
    if status is None or task.revision != payload.revision:
        raise HTTPException(409, "این عملیات در وضعیت فعلی مجاز نیست یا فعالیت تغییر کرده است. فهرست را تازه‌سازی کنید.")
    entry = {"action": payload.action, "note": payload.note, "author": user.display_name,
             "at": datetime.utcnow().isoformat() + "Z"}
    changed = db.execute(update(ContractTask)
                         .where(ContractTask.id == task.id, ContractTask.revision == payload.revision)
                         .values(status=status, revision=task.revision + 1, history=[*task.history, entry]))
    if changed.rowcount != 1:
        raise HTTPException(409, "فعالیت هم‌زمان تغییر کرده است. فهرست را تازه‌سازی کنید.")
    db.commit()


@app.get("/api/admin/operators", response_model=list[UserOutput])
def list_operators(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> list[User]:
    return list(db.scalars(select(User).order_by(User.username)))

@app.post("/api/admin/operators", response_model=UserOutput, status_code=201)
def create_operator(payload: OperatorInput, _: User = Depends(require_admin), db: Session = Depends(get_db)) -> User:
    if db.scalar(select(User).where(User.username == payload.username.strip())):
        raise HTTPException(status_code=409, detail="این نام کاربری قبلاً ثبت شده است")
    user = User(username=payload.username.strip(), display_name=payload.display_name.strip(), password_hash=hash_password(payload.password), role=payload.role, active=True)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

@app.post("/api/admin/users/{user_id}/archive", response_model=UserOutput)
def archive_user(user_id: int, _: User = Depends(require_admin), db: Session = Depends(get_db)) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "کاربر پیدا نشد")
    if user.role == "admin":
        raise HTTPException(403, "حساب مدیر اجرا قابل حذف نیست")
    if user.archived_at is None:
        user.archived_at = datetime.utcnow()
        user.active = False
        db.commit()
        db.refresh(user)
    return user


@app.post("/api/admin/operators/{user_id}/deactivate", response_model=UserOutput)
def deactivate_operator(user_id: int, _: User = Depends(require_admin), db: Session = Depends(get_db)) -> User:
    user = db.get(User, user_id)
    if user is None or user.role == "admin":
        raise HTTPException(status_code=404, detail="اپراتور پیدا نشد")
    user.active = False
    db.commit()
    db.refresh(user)
    return user


class MaterialMeasures(BaseModel):
    catalog_quantity: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=6)
    unit_weight_kg: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=6)


class PackageDefinition(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=60)
    unit_weight_kg: Decimal = Field(gt=0, max_digits=15, decimal_places=6)


class MaterialPackagesUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    packages: list[PackageDefinition] = Field(max_length=100)


def package_definitions(packages: list[PackageDefinition]) -> list[dict]:
    if len(packages) != len({(p.name, p.unit_weight_kg) for p in packages}):
        raise HTTPException(422, "بسته‌بندی تکراری است")
    return [p.model_dump(mode="json") for p in packages]


class MaterialInput(MaterialMeasures):
    model_config = ConfigDict(str_strip_whitespace=True, from_attributes=True)
    name: str = Field(min_length=1, max_length=120)
    unit: str = Field(min_length=1, max_length=32)
    packages: list[PackageDefinition] | None = Field(default=None, max_length=100)
    category: Literal["cold", "hot", "dual", "equipment", "other"] = "other"


class MovementInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    request_id: str = Field(min_length=1, max_length=80)
    kind: Literal["received", "consumed", "returned"]
    crew_type: Literal["manual", "axial"]
    destination: str = Field(min_length=1, max_length=120)
    project_code: str = Field(default="", max_length=120)
    region: str | None = Field(default=None, min_length=1, max_length=120)
    counted_balance: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=6)
    packaging_type: str | None = Field(default=None, min_length=1, max_length=60)
    unit_weight_kg: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=6)
    material: str = Field(min_length=1, max_length=120)
    quantity: Decimal = Field(ge=0, max_digits=15, decimal_places=6)

    @model_validator(mode="after")
    def check_movement(self):
        if self.quantity == 0 and self.counted_balance is None:
            raise ValueError("مقدار گردش باید بیشتر از صفر باشد")
        if self.counted_balance is not None and self.kind != "consumed":
            raise ValueError("ثبت مانده فقط برای تعدیل مصرف مجاز است")
        return self


class MovementOutput(BaseModel):
    request_id: str
    kind: str
    crew_type: str
    destination: str
    region: str | None
    project_code: str
    material: str
    counted_balance: Decimal | None
    packaging_type: str | None = None
    package_balance: Decimal | None
    unit_weight_kg: Decimal | None
    delivered_unit_weight_kg: Decimal | None
    crew_unit_weight_kg: Decimal | None
    quantity: Decimal
    status: str
    delivered_quantity: Decimal | None
    delivered_material: str | None
    crew_quantity: Decimal | None
    discrepancy_note: str | None
    review_note: str | None

    id: int
    model_config = ConfigDict(from_attributes=True)
    balance: Decimal
    created_at: datetime


class RegionProjectInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    region: str = Field(min_length=1, max_length=120)
    project_code: str = Field(default="", max_length=120)


class ProjectChange(RegionProjectInput):
    region: str = Field(min_length=1, max_length=100)
    contract_number: str = Field(default="", max_length=120)
    action: Literal["save", "remove"]


@app.get("/api/warehouse/projects")
def project_directory(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [{"region": item.region, "inactive": item.inactive,
             "project_code": "" if item.inactive else item.project_code,
             "contract_number": "" if item.inactive else item.contract_number or ""}
            for item in db.scalars(select(RegionProject).order_by(RegionProject.region))]


@app.post("/api/warehouse/projects")
def change_project(payload: ProjectChange, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "edit_reports", "technical")
    if payload.action == "save" and not (payload.project_code and payload.contract_number):
        raise HTTPException(422, "کد پروژه و شماره قرارداد را وارد کنید")
    item = db.get(RegionProject, payload.region)
    if item is None:
        item = RegionProject(region=payload.region, project_code="")
        db.add(item)
    item.inactive = payload.action == "remove"
    if not item.inactive:
        item.project_code = payload.project_code
        item.contract_number = payload.contract_number
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "منطقه هم‌زمان ثبت شد، فهرست را به‌روز کنید")
    return project_directory(user, db)


def project_contract(db, region):
    entry = db.get(RegionProject, region)
    if entry and entry.inactive:
        raise HTTPException(409, "این منطقه حذف شده است، فهرست را به‌روز کنید")
    return entry.contract_number if entry else None


@app.get("/api/warehouse/region-projects")
def list_region_projects(_: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {entry.region: entry.project_code for entry in db.scalars(select(RegionProject)) if not entry.inactive}


@app.post("/api/warehouse/region-projects")
def set_region_projects(payload: list[RegionProjectInput], _: User = Depends(require_admin), db: Session = Depends(get_db)):
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    for entry in payload:
        db.execute(insert(RegionProject).values(**entry.model_dump()).on_conflict_do_update(
            index_elements=["region"], set_={"project_code": entry.project_code}
        ))
    db.commit()
    return {entry.region: entry.project_code for entry in payload}


class DualWageRateInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    workspace: Literal["manual", "axial"]
    operation: str = Field(min_length=1, max_length=120)
    rate: Decimal = Field(ge=0, max_digits=18, decimal_places=2)


class OperationWageRateInput(DualWageRateInput):
    subpattern: str = Field(min_length=1, max_length=120)
    unit: Literal["مترمربع", "متر طول", "عدد"]


@app.get("/api/warehouse/dual-wage-rates")
def list_dual_wage_rates(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role not in ("admin", "technical", "technical_lead"):
        raise HTTPException(403, "دسترسی به مبانی دستمزد مجاز نیست")
    require_permission(user, "view_wages", "technical")
    rows = db.scalars(select(DualWageRate).order_by(DualWageRate.workspace, DualWageRate.operation))
    return [dict(workspace=row.workspace, operation=row.operation, rate=float(row.rate)) for row in rows]


@app.post("/api/warehouse/dual-wage-rates")
def set_dual_wage_rate(payload: DualWageRateInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(DualWageRate).values(**payload.model_dump()).on_conflict_do_update(
        index_elements=["workspace", "operation"], set_={"rate": payload.rate}
    ))
    db.commit()
    return dict(workspace=payload.workspace, operation=payload.operation, rate=float(payload.rate))


@app.get("/api/warehouse/operation-wage-rates")
def list_operation_wage_rates(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    legacy = list_dual_wage_rates(user, db)
    rows = db.scalars(select(OperationWageRate).order_by(
        OperationWageRate.workspace, OperationWageRate.operation, OperationWageRate.subpattern
    ))
    return [dict(**row, subpattern="", unit="مترمربع") for row in legacy] + [
        dict(workspace=row.workspace, operation=row.operation, subpattern=row.subpattern,
             unit=row.unit, rate=float(row.rate)) for row in rows
    ]


@app.post("/api/warehouse/operation-wage-rates")
def set_operation_wage_rate(payload: OperationWageRateInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(OperationWageRate).values(**payload.model_dump()).on_conflict_do_update(
        index_elements=["workspace", "operation", "subpattern"], set_={"unit": payload.unit, "rate": payload.rate}
    ))
    db.commit()
    return {**payload.model_dump(), "rate": float(payload.rate)}


class ManualPaintRateKey(BaseModel):
    paint: Literal["dual", "anti_slip", "cold", "hot", "other"]
    unit: Literal["مترمربع", "متر طول", "عدد"]


class ManualPaintRateInput(ManualPaintRateKey):
    rate: Decimal = Field(ge=0, max_digits=18, decimal_places=2)


@app.get("/api/warehouse/manual-paint-rates")
def list_manual_paint_rates(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "view_wages", "technical")
    return [{"paint": row.paint, "unit": row.unit, "rate": float(row.rate) if row.rate is not None else None}
            for row in db.scalars(select(ManualPaintRate).order_by(ManualPaintRate.paint, ManualPaintRate.unit))]


@app.post("/api/warehouse/manual-paint-rates")
def set_manual_paint_rate(payload: ManualPaintRateInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(ManualPaintRate).values(**payload.model_dump()).on_conflict_do_update(
        index_elements=["paint", "unit"], set_={"rate": payload.rate}
    ))
    db.commit()
    return {**payload.model_dump(), "rate": float(payload.rate)}


@app.post("/api/warehouse/manual-paint-rates/remove")
def remove_manual_paint_rate(payload: ManualPaintRateKey, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(ManualPaintRate).values(**payload.model_dump(), rate=None).on_conflict_do_update(
        index_elements=["paint", "unit"], set_={"rate": None}
    ))
    db.commit()
    return {**payload.model_dump(), "rate": None}


class ManualWageSupplementsInput(BaseModel):
    lacquer_area: float = Field(ge=0, le=100)
    lacquer_count: float = Field(ge=0, le=100)
    glass: float = Field(ge=0, le=100)


@app.get("/api/warehouse/manual-wage-supplements")
def get_manual_wage_supplements(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "view_wages", "technical")
    row = db.get(ManualWageSupplements, 1)
    if row is None:
        return {"lacquer_area": 25, "lacquer_count": 10, "glass": 10}
    return {"lacquer_area": row.lacquer_area, "lacquer_count": row.lacquer_count, "glass": row.glass}


@app.post("/api/warehouse/manual-wage-supplements")
def set_manual_wage_supplements(
    payload: ManualWageSupplementsInput, _: User = Depends(require_admin), db: Session = Depends(get_db)
):
    values = payload.model_dump()
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(ManualWageSupplements).values(id=1, **values).on_conflict_do_update(
        index_elements=["id"], set_=values
    ))
    db.commit()
    return values


class ManualLayoutInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    pattern: str = Field(min_length=1, max_length=120)
    subpattern: str = Field(default="", max_length=120)
    unit: Literal["متر مربع", "متر طول", "عدد"] = "متر مربع"


@app.get("/api/warehouse/manual-layouts")
def list_manual_layouts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_workspace(user, "manual", "technical")
    return [{"pattern": row.pattern, "subpattern": row.subpattern, "unit": row.unit}
            for row in db.scalars(select(ManualLayout).order_by(ManualLayout.pattern, ManualLayout.subpattern))]


@app.post("/api/warehouse/manual-layouts", status_code=201)
def create_manual_layout(payload: ManualLayoutInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    if payload.pattern == "هاشور سرد و دوجزیی":
        raise HTTPException(422, "این الگو فرم اختصاصی دارد")
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(ManualLayout).values(**payload.model_dump()).on_conflict_do_nothing(
        index_elements=["pattern", "subpattern"]
    ))
    db.commit()
    row = db.get(ManualLayout, (payload.pattern, payload.subpattern))
    return {"pattern": row.pattern, "subpattern": row.subpattern, "unit": row.unit}


@app.post("/api/warehouse/manual-layouts/remove")
def remove_manual_layout(payload: ManualLayoutInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = delete(ManualLayout).where(ManualLayout.pattern == payload.pattern)
    if payload.subpattern:
        query = query.where(ManualLayout.subpattern == payload.subpattern)
    db.execute(query)
    db.commit()
    return {"ok": True}


@app.post("/api/warehouse/operation-wage-rates/remove")
def remove_operation_wage_rate(payload: OperationWageRateInput, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    db.execute(delete(OperationWageRate).where(
        OperationWageRate.workspace == payload.workspace,
        OperationWageRate.operation == payload.operation,
        OperationWageRate.subpattern == payload.subpattern,
    ))
    db.commit()
    return {"ok": True}


def region_project(db: Session, region: str | None, fallback: str = "") -> str:
    entry = db.get(RegionProject, region) if region else None
    return entry.project_code if entry is not None and not entry.inactive else fallback


@app.get("/api/warehouse/materials", response_model=list[MaterialInput])
def warehouse_materials(_: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(WarehouseMaterial).order_by(WarehouseMaterial.name)).all()


@app.post("/api/warehouse/materials", response_model=MaterialInput, status_code=201)
def add_warehouse_material(payload: MaterialInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "manage_materials", "warehouse")
    item = WarehouseMaterial(**payload.model_dump(exclude={"packages"}), packages=package_definitions(payload.packages or []))
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "این قلم قبلاً تعریف شده است") from None
    return item


class MaterialMeasuresUpdate(MaterialMeasures):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)


@app.post("/api/warehouse/materials/measures", response_model=MaterialInput)
def update_material_measures(payload: MaterialMeasuresUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "manage_materials", "warehouse")
    item = db.get(WarehouseMaterial, payload.name)
    if item is None:
        raise HTTPException(404, "قلم پیدا نشد")
    item.catalog_quantity = payload.catalog_quantity
    item.unit_weight_kg = payload.unit_weight_kg
    db.commit()
    return item


@app.post("/api/warehouse/materials/packages", response_model=MaterialInput)
def set_material_packages(payload: MaterialPackagesUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "manage_materials", "warehouse")
    item = db.get(WarehouseMaterial, payload.name, with_for_update=True)
    if item is None:
        raise HTTPException(404, "قلم پیدا نشد")
    packages = package_definitions(payload.packages)
    package_keys = {(row["name"], Decimal(str(row["unit_weight_kg"]))) for row in packages}
    previous_keys = {(row["name"], Decimal(str(row["unit_weight_kg"]))) for row in (item.packages or [])}
    if user.role != "admin" and previous_keys - package_keys:
        raise HTTPException(403, "حذف بسته‌بندی فقط در دسترس مدیر است")
    item.packages = packages
    db.commit()
    return item


class MaterialRemoval(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@app.post("/api/warehouse/materials/remove")
def remove_material(payload: MaterialRemoval, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    item = db.get(WarehouseMaterial, payload.name, with_for_update=True)
    if item is None:
        raise HTTPException(404, "قلم پیدا نشد")
    ledger = db.scalar(select(WarehouseMovement.id).where(WarehouseMovement.material == item.name).limit(1))
    balances = db.scalar(select(WarehouseBalance.material).where(WarehouseBalance.material == item.name).limit(1))
    if ledger is not None or balances is not None:
        raise HTTPException(409, "این قلم سابقه گردش یا موجودی دارد")
    db.delete(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "این قلم در گردش انبار استفاده شده است") from None
    return {"ok": True}


@app.post("/api/warehouse/receipts/{receipt_id}/remove")
def remove_pending_receipt(receipt_id: int, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    deleted = db.scalar(delete(WarehouseMovement).where(
        WarehouseMovement.id == receipt_id,
        WarehouseMovement.work_report_id.is_(None),
        ((WarehouseMovement.kind == "received") & (WarehouseMovement.status == "pending"))
        | ((WarehouseMovement.kind == "returned") & (WarehouseMovement.status == "return_pending")),
    ).returning(WarehouseMovement.id))
    if deleted is None:
        raise HTTPException(409, "فقط رسید مستقل در انتظار تأیید قابل حذف است")
    db.commit()
    return {"ok": True}


@app.get("/api/warehouse/movements", response_model=list[MovementOutput])
def warehouse_movements(
    crew_type: Literal["manual", "axial"],
    destination: str = Query(min_length=1, max_length=120),
    project_code: str = Query(default="", max_length=120),
    region: str = Query(default="", max_length=120),
    before_id: int | None = Query(default=None, gt=0),
    issued_on: date | None = None,
    kind: Literal["received", "consumed", "returned"] | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_warehouse_access(user, crew_type, destination)
    query = select(WarehouseMovement).where(
        WarehouseMovement.crew_type == crew_type,
        WarehouseMovement.destination == destination,
    )
    if project_code:
        query = query.where(WarehouseMovement.project_code == project_code)
    if region:
        query = query.where(WarehouseMovement.region == region)
    if user.role == "warehouse":
        query = query.where(WarehouseMovement.kind == "received", WarehouseMovement.actor_id == user.id)
    elif kind:
        query = query.where(WarehouseMovement.kind == kind)
    if issued_on:
        day_start = datetime.combine(issued_on, datetime.min.time()) - timedelta(hours=3, minutes=30)
        query = query.where(WarehouseMovement.created_at >= day_start,
                            WarehouseMovement.created_at < day_start + timedelta(days=1))
    if before_id:
        query = query.where(WarehouseMovement.id < before_id)
    return db.scalars(query.order_by(WarehouseMovement.id.desc()).limit(200)).all()


@app.get("/api/warehouse/balances")
def warehouse_balances(
    crew_type: Literal["manual", "axial"],
    destination: str = Query(min_length=1, max_length=120),
    project_code: str = Query(default="", max_length=120),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_warehouse_access(user, crew_type, destination)
    query = select(WarehouseBalance).where(
        WarehouseBalance.crew_type == crew_type,
        WarehouseBalance.destination == destination,
    )
    query = query.where(WarehouseBalance.project_code == "")
    rows = db.scalars(query.order_by(WarehouseBalance.material)).all()
    result = []
    for row in rows:
        key = warehouse_balance_key(row)
        counts = package_counts(db, key, row.quantity)
        packages = [{"packaging_type": pack, "unit_weight_kg": str(weight) if weight is not None else None,
                     "balance": str(quantity), "total_weight_kg": str(quantity * weight) if weight is not None else None}
                    for (pack, weight), quantity in counts.items() if quantity > 0]
        known = all(p["total_weight_kg"] is not None for p in packages)
        result.append({"material": row.material, "balance": str(row.quantity), "packages": packages,
                       "total_weight_kg": str(sum((Decimal(p["total_weight_kg"]) for p in packages), Decimal(0))) if known else None})
    return result


def matches_warehouse_input(existing: WarehouseMovement, data: dict) -> bool:
    original = {
        "quantity": existing.delivered_quantity if existing.delivered_quantity is not None else existing.quantity,
        "material": existing.delivered_material or existing.material,
        "unit_weight_kg": existing.delivered_unit_weight_kg if existing.delivered_quantity is not None else existing.unit_weight_kg,
    }
    return all((original[key] if key in original else getattr(existing, key)) == value
               for key, value in data.items() if not (key == "project_code" and data["region"]))


@app.post("/api/warehouse/movements", response_model=MovementOutput, status_code=201)
def add_warehouse_movement(payload: MovementInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    roles = ("admin", "warehouse") if payload.kind == "received" else ("admin", "manager", "supervisor", "operator")
    if user.role not in roles:
        raise HTTPException(403, "دسترسی ثبت این نوع گردش را ندارید")
    require_warehouse_access(user, payload.crew_type, payload.destination)
    if payload.kind == "received":
        require_permission(user, "issue_receipts", "warehouse")
    data = payload.model_dump()
    existing = db.scalar(select(WarehouseMovement).where(WarehouseMovement.request_id == payload.request_id))
    if existing is not None:
        if existing.actor_id == user.id and matches_warehouse_input(existing, data):
            return existing
        raise HTTPException(409, "شناسه ثبت تکراری است")
    if db.get(WarehouseMaterial, payload.material) is None:
        raise HTTPException(422, "قلم را ابتدا در انبار تعریف کنید")
    data["project_code"] = region_project(db, payload.region, payload.project_code)
    movement = WarehouseMovement(**data, actor_id=user.id, balance=Decimal(0))
    db.add(movement)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(select(WarehouseMovement).where(WarehouseMovement.request_id == payload.request_id))
        if existing and existing.actor_id == user.id and matches_warehouse_input(existing, data):
            return existing
        raise HTTPException(409, "شناسه ثبت تکراری است") from None

    if payload.kind in ("received", "returned"):
        movement.delivered_unit_weight_kg = payload.unit_weight_kg
    if payload.kind == "received":
        movement.delivered_quantity = payload.quantity
        movement.delivered_material = payload.material
        movement.status = "pending"
    elif payload.kind == "returned":
        available = db.get(WarehouseBalance, warehouse_balance_key(movement))
        if available is None or available.quantity < payload.quantity:
            raise HTTPException(409, "مقدار برگشتی از موجودی اکیپ بیشتر است")
        check_package_stock(db, movement, payload.quantity, available.quantity)
        movement.status = "return_pending"
        movement.delivered_quantity = payload.quantity
    else:
        movement.balance = update_warehouse_balance(db, movement, -payload.quantity, payload.counted_balance)
    db.commit()
    return movement


def warehouse_balance_key(movement: WarehouseMovement) -> dict:
    key = {name: getattr(movement, name) for name in ("crew_type", "destination", "material")}
    return {**key, "project_code": ""}


def material_package_key(package: str | None, weight: Decimal | None, material: WarehouseMaterial | None):
    if weight is None:
        return None, None
    return package or (material.unit if material else None), weight


def package_counts(db: Session, key: dict, quantity: Decimal, exclude_id: int | None = None) -> dict:
    material = db.get(WarehouseMaterial, key["material"])
    query = select(WarehouseMovement).where(
        WarehouseMovement.crew_type == key["crew_type"],
        WarehouseMovement.destination == key["destination"],
        WarehouseMovement.material == key["material"],
        WarehouseMovement.status.in_(("approved", "posted")),
    )
    if exclude_id is not None:
        query = query.where(WarehouseMovement.id != exclude_id)
    counts = {(None, None): Decimal(0)}
    for row in db.scalars(query.order_by(WarehouseMovement.id)):
        pack = material_package_key(row.packaging_type, row.unit_weight_kg, material)
        if row.kind == "received":
            counts[pack] = counts.get(pack, Decimal(0)) + row.quantity
        else:
            remaining = row.quantity
            candidates = [pack] if row.unit_weight_kg is not None else list(counts)
            # Old quantity-only records did not identify a package.
            for candidate in candidates:
                used = min(remaining, max(counts.get(candidate, Decimal(0)), Decimal(0)))
                counts[candidate] = counts.get(candidate, Decimal(0)) - used
                remaining -= used
            if remaining:
                counts[(None, None)] -= remaining
    counts[(None, None)] += quantity - sum(counts.values(), Decimal(0))
    deficit = max(-counts[(None, None)], Decimal(0))
    counts[(None, None)] += deficit
    for pack in counts:
        if not deficit:
            break
        used = min(deficit, counts[pack])
        counts[pack] -= used
        deficit -= used
    return counts


def check_package_stock(db: Session, movement: WarehouseMovement, amount: Decimal, available: Decimal):
    key = warehouse_balance_key(movement)
    counts = package_counts(db, key, available, movement.id)
    material = db.get(WarehouseMaterial, movement.material)
    pack = material_package_key(movement.packaging_type, movement.unit_weight_kg, material)
    if counts.get(pack, Decimal(0)) < amount:
        raise HTTPException(409, f"موجودی بسته‌بندی انتخاب‌شده برای {movement.material} کافی نیست")
    if movement.unit_weight_kg is not None:
        movement.packaging_type, movement.unit_weight_kg = pack
    return counts.get(pack, Decimal(0))


def update_warehouse_balance(db: Session, movement: WarehouseMovement, delta: Decimal, counted_balance: Decimal | None = None) -> Decimal:
    key = warehouse_balance_key(movement)
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    db.execute(insert(WarehouseBalance).values(**key, quantity=0).on_conflict_do_nothing(index_elements=list(key)))
    if delta < 0 or movement.kind == "returned":
        # Serialize mutations of an item's stock before reading its package ledger.
        available = db.scalar(update(WarehouseBalance).filter_by(**key)
                              .values(quantity=WarehouseBalance.quantity).returning(WarehouseBalance.quantity))
        db.flush()
        opening = check_package_stock(db, movement, -delta, available)
        movement.package_balance = opening + delta
    new_quantity = func.round(WarehouseBalance.quantity + delta, 6)
    statement = update(WarehouseBalance).filter_by(**key).where(new_quantity >= 0)
    if counted_balance is not None:
        statement = statement.where(new_quantity == counted_balance)
    balance = db.scalar(statement.values(quantity=new_quantity).returning(WarehouseBalance.quantity))
    if balance is None:
        db.rollback()
        raise HTTPException(409, "موجودی کافی نیست یا تغییر کرده است. مانده را به‌روزرسانی کنید.")
    return balance


@app.get("/api/warehouse/receipts/disputes", response_model=list[MovementOutput])
def list_receipt_disputes(
    review_state: Literal["pending", "approved"] = "pending",
    project_code: str = Query(default="", max_length=120),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_permission(user, "review_returns", "technical")
    query = select(WarehouseMovement).where(WarehouseMovement.kind == "returned")
    if review_state == "approved":
        query = query.where(WarehouseMovement.status == "approved")
    else:
        query = query.where(WarehouseMovement.status == "return_pending", WarehouseMovement.work_report_id.is_(None))
    if project_code:
        query = query.where(WarehouseMovement.project_code == project_code)
    return db.scalars(query.order_by(WarehouseMovement.id.desc()).limit(200)).all()


class ReceiptDecision(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    action: Literal["accept", "dispute", "finalize", "warehouse_approve"]
    quantity: Decimal | None = Field(default=None, ge=0, max_digits=15, decimal_places=6)
    material: str | None = Field(default=None, min_length=1, max_length=120)
    unit_weight_kg: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=6)
    note: str | None = Field(default=None, max_length=500)


@app.post("/api/warehouse/receipts/{receipt_id}/decision", response_model=MovementOutput)
def decide_receipt(receipt_id: int, decision: ReceiptDecision, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    technical = decision.action == "finalize"
    warehouse = decision.action == "warehouse_approve"
    allowed = ("admin", "technical", "technical_lead") if technical else ("admin", "warehouse") if warehouse else ("admin", "operator", "manager", "supervisor")
    if user.role not in allowed:
        raise HTTPException(403, "دسترسی بررسی این رسید را ندارید")
    if technical:
        require_permission(user, "review_returns", "technical")
    elif warehouse:
        require_permission(user, "resolve_disputes", "warehouse")
    receipt = db.get(WarehouseMovement, receipt_id)
    if receipt is None or receipt.kind != ("returned" if technical else "received") or (technical and receipt.work_report_id):
        raise HTTPException(404, "رسید پیدا نشد")
    require_warehouse_access(user, receipt.crew_type, receipt.destination)
    if warehouse and user.role == "warehouse" and receipt.actor_id != user.id:
        raise HTTPException(404, "رسید پیدا نشد")
    expected = "return_pending" if technical else "disputed" if warehouse else "pending"
    if receipt.status != expected:
        raise HTTPException(409, "این رسید قبلاً بررسی شده است")
    if decision.action == "dispute":
        if not decision.note or decision.quantity is None:
            raise HTTPException(422, "مقدار واقعی و شرح مغایرت را وارد کنید")
        changes = dict(status="disputed", crew_quantity=decision.quantity, crew_unit_weight_kg=decision.unit_weight_kg, discrepancy_note=decision.note, crew_actor_id=user.id)
    elif warehouse or technical:
        quantity = decision.quantity if technical else receipt.crew_quantity
        if quantity is None:
            quantity = receipt.quantity
        weight = decision.unit_weight_kg if technical else receipt.crew_unit_weight_kg
        changes = dict(status="approved", quantity=quantity, review_note=decision.note, reviewer_id=user.id,
                       unit_weight_kg=weight if weight is not None else receipt.unit_weight_kg)
    else:
        if decision.unit_weight_kg is not None and receipt.unit_weight_kg not in (None, decision.unit_weight_kg):
            raise HTTPException(422, "اختلاف وزن واحد را به‌عنوان مغایرت ثبت کنید")
        changes = dict(status="approved", crew_quantity=receipt.quantity, crew_actor_id=user.id,
                       unit_weight_kg=decision.unit_weight_kg or receipt.unit_weight_kg)
    claimed = db.scalar(update(WarehouseMovement).where(
        WarehouseMovement.id == receipt_id, WarehouseMovement.status == expected
    ).values(**changes).returning(WarehouseMovement.id))
    if claimed is None:
        raise HTTPException(409, "این رسید قبلاً بررسی شده است")
    db.refresh(receipt)
    if receipt.status == "approved":
        receipt.balance = update_warehouse_balance(db, receipt, -receipt.quantity if receipt.kind == "returned" else receipt.quantity)
    db.commit()
    return receipt


class WorkItemQuantity(BaseModel):
    material: str = Field(min_length=1, max_length=120)
    packaging_type: str | None = Field(default=None, min_length=1, max_length=60)
    unit_weight_kg: Decimal | None = Field(default=None, gt=0, max_digits=15, decimal_places=6)
    quantity: Decimal = Field(gt=0, max_digits=15, decimal_places=6)


class DraftInput(BaseModel):
    crew_type: Literal["manual", "axial"]
    request_id: str | None = Field(default=None, pattern=r"^draft-[a-f0-9]{32}$")
    revision: int = Field(default=0, ge=0)
    snapshot: dict


def check_draft_access(user, kind):
    require_workspace(user, kind)
    if user.role not in ("admin", "operator", "manager" if kind == "manual" else "supervisor"):
        raise HTTPException(403, "اجازه ثبت موقت ندارید")


def draft_result(row):
    return dict(request_id=row.request_id, revision=row.revision, snapshot=row.snapshot)


@app.get("/api/warehouse/report-drafts")
def list_drafts(crew_type: Literal["manual", "axial"], user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_draft_access(user, crew_type)
    query = select(ReportDraft).where(ReportDraft.actor_id == user.id,
        ReportDraft.crew_type == crew_type).order_by(ReportDraft.updated_at.desc())
    return [draft_result(row) for row in db.scalars(query)]


def draft_conditions(user, kind, key, revision):
    return (ReportDraft.actor_id == user.id, ReportDraft.crew_type == kind,
            ReportDraft.request_id == key, ReportDraft.revision == revision)


@app.post("/api/warehouse/report-drafts")
def save_draft(payload: DraftInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    check_draft_access(user, payload.crew_type)
    if len(json.dumps(payload.snapshot, ensure_ascii=False).encode()) > 750000:
        raise HTTPException(413, "حجم گزارش موقت زیاد است")
    if payload.request_id:
        result = db.execute(update(ReportDraft).where(*draft_conditions(
            user, payload.crew_type, payload.request_id, payload.revision)).values(
                revision=payload.revision + 1, snapshot=payload.snapshot, updated_at=datetime.utcnow()))
        if result.rowcount != 1:
            raise HTTPException(409, "پیش‌نویس تغییر کرده یا نهایی شده است. فهرست را تازه کنید.")
        row = db.get(ReportDraft, payload.request_id)
    else:
        row = ReportDraft(request_id="draft-" + secrets.token_hex(16), actor_id=user.id,
                          crew_type=payload.crew_type, snapshot=payload.snapshot, revision=1)
        db.add(row)
    data = draft_result(row)
    db.commit()
    return data


class WorkReportInput(BaseModel):
    draft_revision: int | None = Field(default=None, ge=1)
    request_id: str = Field(min_length=1, max_length=80)
    crew_type: Literal["manual", "axial"]
    destination: str = Field(min_length=1, max_length=120)
    report: dict
    consumption: list[WorkItemQuantity] = Field(max_length=100)


class WorkReturnsInput(BaseModel):
    returns: list[WorkItemQuantity] = Field(max_length=100)


def report_signatories(db: Session, report: dict) -> dict:
    if "signature_directory" not in db.info:
        people = {}
        rows = db.execute(select(User.role, User.display_name).where(
            User.active.is_(True), User.role.in_(("technical", "technical_lead", "admin"))
        ).order_by(User.username != "admin", User.id))
        for role, name in rows:
            people.setdefault(role, name)
        db.info["signature_directory"] = people
    people = db.info["signature_directory"]
    return {
        "supervisor": report.get("supervisor") or report.get("supervisor_name"),
        "technical": people.get("technical"),
        "technical_lead": people.get("technical_lead"),
        "admin": people.get("admin"),
    }


def select_manual_supervisor(db: Session, report: dict, *, required: bool):
    query = select(User).where(User.active.is_(True), User.role == "supervisor")
    supervisor_id = report.get("supervisor_id")
    if supervisor_id is not None:
        if type(supervisor_id) is not int:
            raise HTTPException(422, "ناظر را از فهرست کاربران فعال انتخاب کنید")
        candidates = db.scalars(query.where(User.id == supervisor_id)).all()
    else:
        candidates = db.scalars(query.where(User.display_name == report.get("supervisor"))).all()
    if len(candidates) == 1:
        return candidates[0]
    if required or supervisor_id is not None:
        raise HTTPException(422, "ناظر را از فهرست کاربران فعال انتخاب کنید")
    return None


def work_response(db: Session, work: CrewWorkReport) -> dict:
    returns = db.scalars(select(WarehouseMovement).where(
        WarehouseMovement.work_report_id == work.request_id, WarehouseMovement.kind == "returned"
    ).order_by(WarehouseMovement.id)).all()
    material_names = {row.material for row in returns}
    materials = {row.name: row for row in db.scalars(select(WarehouseMaterial).where(
        WarehouseMaterial.name.in_(material_names)
    ))} if material_names else {}
    return_rows = []
    for row in returns:
        item = materials.get(row.material)
        record = MovementOutput.model_validate(row).model_dump(mode="json")
        if item:
            record["unit"] = item.unit
            if row.unit_weight_kg is None and item.unit_weight_kg is not None:
                record["unit_weight_kg"] = str(item.unit_weight_kg)
        return_rows.append(record)
    return {
        "request_id": work.request_id, "crew_type": work.crew_type, "destination": work.destination,
        "report": {**work.report, "signatories": {**report_signatories(db, work.report), **(work.report.get("signatories") or {})}},
        "stock": work.stock, "status": work.status,
        "returns": return_rows,
    }


def is_dual_coating(label: str) -> bool:
    return bool(re.search(r"دو[\s‌]*جز[یيئ][یي]|ضد[\s‌]*سر[\s‌]*خوردگی", label))


def validate_work_report(kind: str, report: dict) -> None:
    manual = kind == "manual"
    fields = [("region", "منطقه"), ("supervisor" if manual else "supervisor_name", "ناظر")]
    if not manual:
        fields.append(("operator", "اپراتور"))
    for key, label in fields:
        if not isinstance(report.get(key), str) or not report[key].strip():
            raise HTTPException(422, f"{label} را مشخص کنید")
    try:
        if manual:
            parts = report["date"].replace("-", "/").split("/")
            year, month, day = map(int, parts)
            if not (1200 <= year <= 1600 and 1 <= month <= 12 and 1 <= day <= (31 if month <= 6 else 30)):
                raise ValueError()
        else:
            date.fromisoformat(report["report_date"])
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(422, "تاریخ گزارش معتبر نیست") from None

    def valid_number(value, minimum=0, integer=False):
        return type(value) in (int, float) and minimum <= value < float("inf") and (not integer or value == int(value))

    if manual and not valid_number(report.get("workers"), integer=True):
        raise HTTPException(422, "تعداد کارگر را وارد کنید")
    rows = report.get("operations" if manual else "items")
    if not isinstance(rows, list) or not rows:
        raise HTTPException(422, "حداقل یک ردیف عملیات ثبت کنید")
    errors = []

    def filled(row, key):
        return isinstance(row.get(key), str) and bool(row[key].strip())

    for index, row in enumerate(rows, 1):
        problems = []
        if not isinstance(row, dict):
            errors.append(f"ردیف {index} نامعتبر است")
            continue
        if not filled(row, "address"):
            problems.append("آدرس")
        if manual:
            if not filled(row, "pattern"):
                problems.append("الگو")
            hatch = row.get("hatch")
            if hatch is not None:
                triangle = row.get("pattern") == "سرجزیره"
                widths = hatch.get("widths") if isinstance(hatch, dict) else None
                strips = hatch.get("strips") if isinstance(hatch, dict) else None
                strips_only = isinstance(hatch, dict) and hatch.get("strips_only") is True
                if strips_only:
                    if (not triangle or not isinstance(strips, list) or not strips
                        or any(not valid_number(value, 0.000001) for value in strips)
                        or any(not isinstance(item, dict) or item.get("component") != "هاشور دوجزیی"
                               for item in (row.get("details") or []))):
                        problems.append("طول نوارهای دوجزیی سرجزیره")
                elif (not isinstance(widths, list) or not widths or not isinstance(strips, list)
                    or not valid_number(hatch.get("length"), 0.000001)
                    or any(not valid_number(value, 0.000001) for value in widths + strips)
                    or (len(widths) != 1 if triangle else len(strips) * .5 > hatch["length"])
                    or hatch["length"] * sum(widths) / len(widths) * (.5 if triangle else 1) < sum(strips) * .5):
                    problems.append("ابعاد هاشور")
            details = row.get("details")
            if not isinstance(details, list) or not details:
                problems.append("زیرردیف عملیات")
            else:
                for number, item in enumerate(details, 1):
                    if (not isinstance(item, dict) or not filled(item, "component") or not filled(item, "color")
                        or item.get("unit") not in ("عدد", "متر طول", "متر مربع")
                        or not valid_number(item.get("count"), 1, integer=True)
                        or (item.get("unit_area_m2") is not None and not valid_number(item["unit_area_m2"]))
                        or (item.get("unit") == "عدد" and is_dual_coating(" ".join(
                            str(item.get(key, "")) for key in ("component", "color")
                        ) + " " + str(row.get("pattern", ""))) and not valid_number(item.get("unit_area_m2"), 0.000001))
                        or (item.get("unit") != "عدد" and (
                            not valid_number(item.get("length_m"), 0 if row.get("hatch") else 0.000001)
                            or not valid_number(item.get("width_m"), 0.000001)
                            or not valid_number(item.get("factor"), 0.000001)))):
                        problems.append(f"زیرردیف {number} (عنوان، رنگ، تعداد یا ابعاد)")
        else:
            if not filled(row, "pay_method"):
                problems.append("روش اجرا")
            if not filled(row, "material"):
                problems.append("قلم مصرفی")
            if row.get("marking_type") not in ("ممتد", "منقطع", "کرکره‌ای"):
                problems.append("نوع خط")
            transverse = row.get("pay_method") == "اکستروژن عرضی"
            width = row.get("width_cm")
            if transverse and (not valid_number(width, 1, integer=True) or width > 100000
                               or row.get("marking_type") != "منقطع" or "اسکرید" not in str(row.get("material", ""))):
                problems.append("عرض اجرایی، نوع منقطع یا قلم رنگ گرم اسکرید")
            if row.get("color") not in ("سفید", "زرد") or (not transverse and width not in (15, 20)):
                problems.append("رنگ و عرض خط")
            if not valid_number(row.get("length_m"), 0.000001) or not valid_number(row.get("line_count"), 1, integer=True) or row["line_count"] > 10000:
                problems.append("طول یا تعداد خط")
            if row.get("marking_type") != "ممتد" and (not valid_number(row.get("filled_parts"), 0.000001) or not valid_number(row.get("empty_parts"))):
                problems.append("قسمت پر یا خالی خط")
        if problems:
            errors.append(f"ردیف {index} — " + "، ".join(problems))
    if errors:
        raise HTTPException(422, "\n".join(errors))


def update_operation_totals(kind: str, report: dict) -> None:
    if kind == "manual":
        area = 0.0
        for operation in report["operations"]:
            for row in operation["details"]:
                if row["unit"] == "عدد":
                    row["total_m"] = 0
                    row["area_m2"] = round(row["count"] * (row.get("unit_area_m2") or 0), 6)
                elif (operation.get("pattern") == "سرجزیره" and operation.get("hatch")
                      and row["component"] == "هاشور دوجزیی"):
                    length = sum(operation["hatch"]["strips"])
                    row.update(length_m=round(length, 6), total_m=round(length, 6), width_m=.5,
                               count=1, factor=1, area_m2=round(length * .5, 6))
                elif operation.get("hatch") and row["component"] == "هاشور سرد":
                    # The net cold area excludes the dual-component strips.
                    hatch = operation["hatch"]
                    row["total_m"] = row["length_m"]
                    factor = .5 if operation.get("pattern") == "سرجزیره" else 1
                    row["area_m2"] = round(hatch["length"] * sum(hatch["widths"]) / len(hatch["widths"]) * factor - sum(hatch["strips"]) * .5, 6)
                else:
                    row["total_m"] = round(row["length_m"] * row["count"], 6)
                    row["area_m2"] = round(row["total_m"] * row["width_m"] * row["factor"], 6)
                area += row["area_m2"]
        report["area"] = round(area, 6)
    else:
        for item in report["items"]:
            filled, empty = (1, 0) if item["marking_type"] == "ممتد" else (item["filled_parts"], item["empty_parts"])
            total = item["length_m"] * item["line_count"]
            ratio = calculate_marking_ratio(filled, empty)
            item.update(filled_parts=filled, empty_parts=empty, total_length_m=total,
                        fill_ratio=ratio, effective_length_m=total * ratio)
            if item.get("pay_method") == "اکستروژن عرضی":
                item["effective_area_m2"] = round(total * ratio * item["width_cm"] / 100, 6)


class TechnicalReportEdit(BaseModel):
    report: dict


@app.put("/api/warehouse/work-reports/{request_id}")
def edit_work_report(request_id: str, payload: TechnicalReportEdit, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_permission(user, "edit_reports", "technical")
    claimed = db.scalar(update(CrewWorkReport).where(
        CrewWorkReport.request_id == request_id,
        True if can_view_all_reports(user) else CrewWorkReport.actor_id == user.id,
        CrewWorkReport.status.in_(("return_pending", "technical_pending", "approved")),
    ).values(status=CrewWorkReport.status).returning(CrewWorkReport.request_id))
    if claimed is None:
        raise HTTPException(404, "گزارش آمادهٔ بررسی پیدا نشد")
    work = db.get(CrewWorkReport, request_id)
    report = dict(payload.report)
    if report.get("technical_edited_at") != work.report.get("technical_edited_at"):
        raise HTTPException(409, "این گزارش تغییر کرده است. گزارش را دوباره باز کنید")
    validate_work_report(work.crew_type, report)
    update_operation_totals(work.crew_type, report)
    key = "crew" if work.crew_type == "manual" else "device_name"
    destination = report.get(key)
    if not isinstance(destination, str) or not destination.strip() or len(destination) > 120:
        raise HTTPException(422, "نام اکیپ یا دستگاه معتبر نیست")
    if destination != work.destination and db.scalar(select(WarehouseMovement.id).where(
        WarehouseMovement.work_report_id == request_id,
    ).limit(1)) is not None:
        raise HTTPException(409, "مقصد به گردش ثبت‌شده انبار متصل است")
    project_code = report.get("project_code") or ""
    if not isinstance(project_code, str) or len(project_code) > 120:
        raise HTTPException(422, "کد پروژه معتبر نیست")
    report["project_code"] = project_code.strip()
    if report["region"] != work.report.get("region"):
        report["contract_number"] = project_contract(db, report["region"])
        report["project_code"] = region_project(db, report["region"], report["project_code"])
    else:
        report["contract_number"] = work.report.get("contract_number")
    work.destination = destination
    report.update({name: work.report[name] for name in ("id", "report_no", "client_id", "created_at") if name in work.report})
    report["owner_user_id"] = work.actor_id
    report["work_flow"] = request_id
    report["technical_edited_at"] = datetime.utcnow().isoformat()
    report["technical_editor_id"] = user.id
    report["signatories"] = dict(work.report.get("signatories") or {})
    if user.role in ("technical", "technical_lead"):
        report["signatories"][user.role] = user.display_name
    if work.crew_type == "manual":
        if report.get("supervisor") != work.report.get("supervisor"):
            report.pop("supervisor_id", None)
            supervisor = select_manual_supervisor(db, report, required=True)
            work.supervisor_id = supervisor.id
            report["supervisor_id"] = supervisor.id
        elif work.supervisor_id is not None:
            report["supervisor_id"] = work.supervisor_id
    if report.get("project_code") != work.report.get("project_code"):
        db.execute(update(WarehouseMovement).where(WarehouseMovement.work_report_id == request_id)
                   .values(project_code=report.get("project_code") or ""))
    work.report = report
    db.commit()
    return work_response(db, work)


@app.post("/api/warehouse/work-reports", status_code=201)
def create_work_report(payload: WorkReportInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role not in ("admin", "operator", "manager", "supervisor"):
        raise HTTPException(403, "دسترسی ثبت گزارش ندارید")
    require_workspace(user, payload.crew_type)
    existing = db.get(CrewWorkReport, payload.request_id)
    if existing is not None:
        if existing.actor_id != user.id:
            raise HTTPException(409, "شناسه گزارش تکراری است")
        return work_response(db, existing)
    if payload.request_id.startswith("draft-") or payload.draft_revision is not None:
        # Participate in the stock transaction. Validation failures restore the draft.
        result = db.execute(delete(ReportDraft).where(*draft_conditions(
            user, payload.crew_type, payload.request_id, payload.draft_revision)))
        if result.rowcount != 1:
            raise HTTPException(409, "پیش‌نویس تغییر کرده یا نهایی شده است. فهرست را تازه کنید.")
    if payload.report.get("completion", "") not in ("", "ناقص", "تکمیلی"):
        raise HTTPException(422, "وضعیت گزارش معتبر نیست")
    note = payload.report.get("crew_notes", "")
    if not isinstance(note, str) or len(note) > 4000:
        raise HTTPException(422, "توضیحات حداکثر ۴۰۰۰ نویسه است")
    report = dict(payload.report)
    report.pop("signatories", None)
    if user.role == "supervisor":
        if payload.crew_type != "axial" or report.get("supervisor_name") != user.display_name:
            raise HTTPException(403, "ناظر فقط مجاز به ثبت گزارش محوری به نام خودش است")
    if user.role == "manager":
        if payload.crew_type != "manual" or payload.destination != user.display_name or report.get("crew") != user.display_name:
            raise HTTPException(403, "سراکیپ فقط مجاز به ثبت گزارش دستی به نام خودش است")
    supervisor = select_manual_supervisor(db, report, required=user.role == "manager") if payload.crew_type == "manual" else None
    if supervisor:
        report["supervisor"] = supervisor.display_name
        report["supervisor_id"] = supervisor.id
    validate_work_report(payload.crew_type, report)
    names = {(item.material, item.packaging_type, item.unit_weight_kg) for item in payload.consumption}
    if len(names) != len(payload.consumption):
        raise HTTPException(422, "مصرف هر بسته‌بندی را در یک ردیف ثبت کنید")
    update_operation_totals(payload.crew_type, report)
    source = "crew" if payload.crew_type == "manual" else "device_name"
    report[source] = payload.destination
    report["owner_user_id"] = user.id
    report["work_flow"] = payload.request_id
    report["project_code"] = region_project(db, str(report.get("region") or ""), str(report.get("project_code") or ""))
    report["contract_number"] = project_contract(db, report["region"])
    work = CrewWorkReport(request_id=payload.request_id, crew_type=payload.crew_type,
                         destination=payload.destination, actor_id=user.id, supervisor_id=supervisor.id if supervisor else None, report=report, stock=[])
    db.add(work)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.get(CrewWorkReport, payload.request_id)
        if existing is not None and existing.actor_id == user.id:
            return work_response(db, existing)
        raise HTTPException(409, "شناسه گزارش تکراری است") from None
    stock = []
    for index, item in enumerate(sorted(payload.consumption, key=lambda row: row.material)):
        material = db.get(WarehouseMaterial, item.material)
        if material is None:
            raise HTTPException(422, "قلم مصرفی در انبار تعریف نشده است")
        movement = WarehouseMovement(request_id=f"{payload.request_id[:64]}/use/{index}", work_report_id=work.request_id,
            crew_type=work.crew_type, destination=work.destination, actor_id=user.id, kind="consumed",
            project_code=report["project_code"], material=item.material, packaging_type=item.packaging_type,
            unit_weight_kg=item.unit_weight_kg, quantity=item.quantity, balance=Decimal(0))
        movement.balance = update_warehouse_balance(db, movement, -item.quantity)
        db.add(movement)
        stock.append({"material":item.material, "unit":material.unit, "category":material.category,
                      "packaging_type":movement.packaging_type, "opening":str(movement.package_balance+item.quantity),
                      "consumed":str(item.quantity), "balance":str(movement.package_balance),
                      "unit_weight_kg":str(movement.unit_weight_kg) if movement.unit_weight_kg is not None else None})
    work.stock = stock
    db.commit()
    return work_response(db, work)


@app.get("/api/warehouse/work-reports")
def list_work_reports(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_workspace(user, "manual", "axial", "technical")
    modes = allowed_workspaces(user)
    query = select(CrewWorkReport)
    if "technical" not in modes and user.role != "supervisor":
        query = query.where(CrewWorkReport.crew_type.in_(modes))
    if user.role in ("technical", "technical_lead"):
        query = query.where(CrewWorkReport.status.in_(("return_pending", "technical_pending", "approved")))
    if not can_view_all_reports(user):
        condition = CrewWorkReport.actor_id == user.id
        if user.role == "supervisor":
            condition = condition | (CrewWorkReport.supervisor_id == user.id)
        query = query.where(condition)
    return [work_response(db, row) for row in db.scalars(query.order_by(CrewWorkReport.created_at.desc()).limit(200))]


@app.post("/api/warehouse/work-reports/{request_id}/returns")
def submit_work_returns(request_id: str, payload: WorkReturnsInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    work = db.get(CrewWorkReport, request_id)
    if work is None or (work.actor_id != user.id and user.role != "admin"):
        raise HTTPException(404, "گزارش پیدا نشد")
    require_warehouse_access(user, work.crew_type, work.destination)
    claimed = db.scalar(update(CrewWorkReport).where(CrewWorkReport.request_id == request_id,
        CrewWorkReport.status == "awaiting_return").values(status="technical_pending").returning(CrewWorkReport.request_id))
    if claimed is None:
        raise HTTPException(409, "برگه برگشتی قبلاً ثبت شده است")
    if len({(item.material, item.packaging_type, item.unit_weight_kg) for item in payload.returns}) != len(payload.returns):
        raise HTTPException(422, "برگشتی هر بسته‌بندی را در یک ردیف ثبت کنید")
    for index, item in enumerate(payload.returns):
        movement = WarehouseMovement(request_id=f"{request_id[:64]}/return/{index}",work_report_id=request_id,
            crew_type=work.crew_type,destination=work.destination,actor_id=user.id,kind="returned",
            project_code=work.report.get("project_code") or "",material=item.material,quantity=item.quantity,
            delivered_quantity=item.quantity,packaging_type=item.packaging_type,unit_weight_kg=item.unit_weight_kg,
            delivered_unit_weight_kg=item.unit_weight_kg,balance=Decimal(0),status="return_pending")
        available = db.get(WarehouseBalance, warehouse_balance_key(movement))
        if available is None or available.quantity < item.quantity:
            raise HTTPException(409, f"موجودی {item.material} برای ثبت این برگشتی کافی نیست")
        check_package_stock(db, movement, item.quantity, available.quantity)
        db.add(movement)
    db.commit()
    return work_response(db,work)


class TechnicalReturnQuantity(BaseModel):
    id: int = Field(gt=0)
    quantity: Decimal = Field(ge=0, max_digits=15, decimal_places=6)


class TechnicalWorkApproval(BaseModel):
    returns: list[TechnicalReturnQuantity] = Field(default_factory=list, max_length=100)


@app.post("/api/warehouse/work-reports/{request_id}/approve")
def approve_work_report(
    request_id: str,
    payload: TechnicalWorkApproval,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_permission(user, "approve_reports", "technical")
    claimed = db.scalar(update(CrewWorkReport).where(CrewWorkReport.request_id == request_id,
        True if can_view_all_reports(user) else CrewWorkReport.actor_id == user.id,
        CrewWorkReport.status.in_(("return_pending", "technical_pending"))).values(status="approved").returning(CrewWorkReport.request_id))
    if claimed is None:
        raise HTTPException(409, "گزارش هنوز آمادهٔ تأیید نیست یا قبلاً تأیید شده است")
    work = db.get(CrewWorkReport, request_id)
    validate_work_report(work.crew_type, work.report)
    pending = db.scalars(select(WarehouseMovement).where(
        WarehouseMovement.work_report_id == request_id,
        WarehouseMovement.kind == "returned",
        WarehouseMovement.status == "return_pending",
    ).order_by(WarehouseMovement.material, WarehouseMovement.id)).all()
    corrections = {row.id: row.quantity for row in payload.returns}
    if len(corrections) != len(payload.returns) or corrections.keys() - {row.id for row in pending}:
        raise HTTPException(422, "ردیف برگشتی در انتظار تأیید در این گزارش پیدا نشد")
    for row in pending:
        quantity = corrections.get(row.id, row.quantity)
        row.balance = update_warehouse_balance(db, row, -quantity)
        row.quantity = quantity
        row.status = "approved"
        row.reviewer_id = user.id
    signatories = dict(work.report.get("signatories") or {})
    signatories[user.role] = user.display_name
    work.report = {**work.report, "signatories": signatories}
    db.commit()
    return work_response(db, work)


@app.get("/api/inventory/current")
def current_inventory(device_name: str = Query(default=""), user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    require_workspace(user, "axial", "technical")
    if user.role == "warehouse":
        raise HTTPException(403, "حساب انباردار به موجودی گزارش‌های عملیات دسترسی ندارد")
    statement = select(Report).order_by(Report.created_at.desc(), Report.id.desc())
    if device_name.strip():
        statement = statement.where(Report.device_name == device_name.strip())
    latest = db.scalar(statement.limit(1))
    if latest is None:
        return {"white_balance": 0.0, "yellow_balance": 0.0, "thinner_balance": 0.0, "created_at": None}
    return {
        "white_balance": latest.white_balance,
        "yellow_balance": latest.yellow_balance,
        "thinner_balance": latest.thinner_balance,
        "created_at": latest.created_at.isoformat(),
    }


@app.post("/api/reports", response_model=ReportOutput, status_code=201)
def create_report(payload: ReportInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Report:
    require_workspace(user, "axial")
    if user.role not in ("admin", "manager", "supervisor", "operator"):
        raise HTTPException(status_code=403, detail="دسترسی ثبت گزارش ندارید")
    if user.role == "manager" or (user.role == "supervisor" and payload.supervisor_name.strip() != user.display_name):
        raise HTTPException(403, "ثبت گزارش محوری باید به نام ناظر واردشده باشد")
    if payload.client_id:
        existing = db.scalar(select(Report).where(Report.client_id == payload.client_id))
        if existing is not None:
            if user.role != "admin" and existing.owner_user_id != user.id:
                raise HTTPException(status_code=409, detail="شناسه گزارش تکراری است")
            return existing
    if not all(name.strip() for name in (payload.device_name, payload.region, payload.operator)):
        raise HTTPException(422, "دستگاه، منطقه و اپراتور را مشخص کنید")
    for number, item in enumerate(payload.items, 1):
        if not item.address.strip() or item.length_m <= 0:
            raise HTTPException(422, f"ردیف {number} — آدرس و طول خط را تکمیل کنید")
    # Each device has its own independent opening inventory.
    previous = db.scalar(select(Report).where(Report.device_name == payload.device_name.strip()).order_by(Report.created_at.desc(), Report.id.desc()).limit(1))
    white_opening = previous.white_balance if previous else 0.0
    yellow_opening = previous.yellow_balance if previous else 0.0
    thinner_opening = previous.thinner_balance if previous else 0.0
    if payload.white_consumed > white_opening + payload.white_received or payload.yellow_consumed > yellow_opening + payload.yellow_received or payload.thinner_consumed > thinner_opening + payload.thinner_received:
        raise HTTPException(status_code=422, detail="موجودی رنگ یا تینر کافی نیست؛ مصرف نباید از موجودی قبلی به‌علاوه دریافتی بیشتر باشد")
    report = Report(client_id=payload.client_id, owner_user_id=user.id)
    apply_legacy_report(db, report, payload, user.display_name, white_opening, yellow_opening, thinner_opening)
    db.add(report)
    db.commit()
    db.refresh(report)
    return report

def apply_legacy_report(db, report, payload, default_supervisor, white_opening, yellow_opening, thinner_opening, *, preserve_project=False):
    normalized_parts = [(1.0, 0.0) if item.marking_type.strip() == "ممتد" else (item.filled_parts, item.empty_parts) for item in payload.items]
    if any((filled + empty) <= 0 for filled, empty in normalized_parts):
        raise HTTPException(status_code=422, detail="مجموع قسمت پر و خالی در هر ردیف باید بیشتر از صفر باشد")
    ratios = [calculate_marking_ratio(filled, empty) for filled, empty in normalized_parts]
    total_lengths = [item.length_m * item.line_count for item in payload.items]
    effective_lengths = [total * ratio for total, ratio in zip(total_lengths, ratios)]
    # Consumption is entered once by the supervisor in the report header.
    white_total = payload.white_consumed
    yellow_total = payload.yellow_consumed
    values = dict(
        report_date=payload.report_date, region=payload.region.strip(),
        contract_number=report.contract_number if preserve_project and report.region == payload.region.strip() else project_contract(db, payload.region.strip()),
        project_code=((payload.project_code or "").strip() if preserve_project and report.region == payload.region.strip() else region_project(db, payload.region.strip(), (payload.project_code or "").strip())) or None,
        device_name=payload.device_name.strip(), operator=payload.operator.strip(), assistant_operator=payload.assistant_operator.strip(),
        supervisor_name=payload.supervisor_name.strip() or default_supervisor,
        white_opening=white_opening, white_received=payload.white_received,
        white_consumed=white_total, white_balance=white_opening + payload.white_received - white_total,
        yellow_opening=yellow_opening, yellow_received=payload.yellow_received,
        yellow_consumed=yellow_total, yellow_balance=yellow_opening + payload.yellow_received - yellow_total,
        thinner_opening=thinner_opening, thinner_received=payload.thinner_received,
        thinner_consumed=payload.thinner_consumed, thinner_balance=thinner_opening + payload.thinner_received - payload.thinner_consumed,
        line_maintenance_team=payload.line_maintenance_team.strip(), line_maintenance_count=payload.line_maintenance_count,
        vehicle_passenger=payload.vehicle_passenger, vehicle_nissan=payload.vehicle_nissan,
    )
    for key, value in values.items():
        setattr(report, key, value)
    report.items = [ReportItem(
        address=item.address.strip(), marking_type=item.marking_type.strip(), pay_method=item.pay_method,
        material=item.material.strip(), primer=item.primer, lacquer=item.lacquer, glass_beads=item.glass_beads,
        width_cm=item.width_cm, color=item.color,
        start_lat=item.start_lat, start_lon=item.start_lon, end_lat=item.end_lat, end_lon=item.end_lon,
        length_m=item.length_m, white_rate_per_meter=0,
        yellow_rate_per_meter=0,
        white_consumption=0,
        yellow_consumption=0,
        line_count=item.line_count, total_length_m=total,
        filled_parts=parts[0], empty_parts=parts[1],
        fill_ratio=ratio, effective_length_m=effective,
    ) for item, parts, ratio, total, effective in zip(payload.items, normalized_parts, ratios, total_lengths, effective_lengths)]


@app.put("/api/reports/{report_id}", response_model=ReportOutput)
def edit_legacy_report(report_id: int, payload: ReportInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Report:
    require_permission(user, "edit_reports", "technical")
    # Keep historical device balances consistent after a correction.
    if db.bind.dialect.name == "sqlite":
        db.execute(update(Report).where(Report.id == report_id).values(report_date=Report.report_date))
    report = db.get(Report, report_id)
    if report is None or (not can_view_all_reports(user, legacy=True) and report.owner_user_id != user.id):
        raise HTTPException(404, "گزارش پیدا نشد")
    old_device = report.device_name
    devices = {old_device, payload.device_name.strip()}
    if not all(name.strip() for name in (payload.device_name, payload.region, payload.operator, payload.supervisor_name)):
        raise HTTPException(422, "دستگاه، منطقه، اپراتور و ناظر را مشخص کنید")
    for number, item in enumerate(payload.items, 1):
        if not item.address.strip() or not item.pay_method.strip() or item.length_m <= 0:
            raise HTTPException(422, f"ردیف {number} — آدرس، روش اجرا یا طول خط را تکمیل کنید")
    reports = list(db.scalars(select(Report).where(
        Report.device_name.in_(devices),
    ).order_by(Report.created_at, Report.id).with_for_update()).unique())
    colors = ("white", "yellow", "thinner")
    initial = {}
    for previous in reports:
        if previous.device_name not in initial:
            initial[previous.device_name] = {c: getattr(previous, c + "_opening") for c in colors}
    apply_legacy_report(db, report, payload, user.display_name, 0, 0, 0, preserve_project=True)
    for row in reports:
        opening = initial.setdefault(row.device_name, dict.fromkeys(colors, 0))
        for color in colors:
            end = opening[color] + getattr(row, color + "_received") - getattr(row, color + "_consumed")
            if end < -0.000001:
                raise HTTPException(422, f"اصلاح گزارش باعث کسری موجودی دستگاه {row.device_name} در گزارش {row.id} می‌شود")
            setattr(row, color + "_opening", opening[color])
            setattr(row, color + "_balance", max(0, end))
            opening[color] = max(0, end)
    db.commit()
    return report


@app.get("/api/reports", response_model=list[ReportOutput])
def list_reports(limit: int = Query(default=100, ge=1, le=500), offset: int = Query(default=0, ge=0), user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[Report]:
    require_workspace(user, "axial", "technical")
    if user.role == "warehouse":
        raise HTTPException(403, "حساب انباردار به گزارش‌های عملیات دسترسی ندارد")
    statement = select(Report).order_by(Report.report_date.desc(), Report.id.desc())
    if not can_view_all_reports(user, legacy=True):
        statement = statement.where(Report.owner_user_id == user.id)
    return list(db.scalars(statement.offset(offset).limit(limit)).unique())

@app.get("/api/reports/{report_id}", response_model=ReportOutput)
def get_report(report_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Report:
    require_workspace(user, "axial", "technical")
    if user.role == "warehouse":
        raise HTTPException(403, "حساب انباردار به گزارش‌های عملیات دسترسی ندارد")
    report = db.get(Report, report_id)
    if report is None or (not can_view_all_reports(user, legacy=True) and report.owner_user_id != user.id):
        raise HTTPException(status_code=404, detail="گزارش پیدا نشد")
    return report


class AccountUpdate(BaseModel):
    active: bool | None = None
    workspace_access: list[Workspace] | None = Field(default=None, max_length=5)
    permissions: list[str] | None = Field(default=None, max_length=9)
    report_scope: Literal["own", "all"] | None = None
    role: str | None = Field(default=None, pattern="^(admin|manager|supervisor|operator|warehouse|viewer|technical|technical_lead)$")
    password: str | None = Field(default=None, min_length=10, max_length=200)

@app.post("/api/admin/users/{user_id}", response_model=UserOutput)
def update_account(user_id: int, payload: AccountUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)) -> User:
    account = db.get(User, user_id)
    if account is None:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد")
    if account.role == "admin" and (payload.active is False or (payload.role is not None and payload.role != "admin")):
        raise HTTPException(status_code=400, detail="حساب مدیر قابل غیرفعال‌سازی یا تنزل نیست")
    if account.archived_at is not None:
        raise HTTPException(409, "این حساب حذف شده است")
    if payload.password is not None and not payload.password.strip():
        raise HTTPException(422, "رمز جدید نمی‌تواند فقط فاصله باشد")
    next_role = payload.role or account.role
    if "workspace_access" in payload.model_fields_set and next_role != "admin":
        if payload.workspace_access is not None and not set(payload.workspace_access).issubset(ROLE_WORKSPACES[next_role]):
            raise HTTPException(422, "محیط انتخابی با نقش کاربر سازگار نیست")
        account.workspace_access = list(dict.fromkeys(payload.workspace_access)) if payload.workspace_access is not None else None
    elif payload.role is not None and payload.role != account.role:
        account.workspace_access = None
    if "permissions" in payload.model_fields_set and next_role != "admin":
        if payload.permissions is not None and not set(payload.permissions).issubset(ROLE_PERMISSIONS.get(next_role, ())):
            raise HTTPException(422, "اختیارات انتخاب‌شده با نقش کاربر سازگار نیست")
        account.permissions = list(dict.fromkeys(payload.permissions)) if payload.permissions is not None else None
    elif next_role != account.role:
        account.permissions = None
    if payload.active and account.registration_pending and account.workspace_access == []:
        raise HTTPException(422, "محیط کاری کاربر را مشخص کنید")
    if payload.active is not None:
        account.active = payload.active
        if payload.active:
            account.registration_pending = False
    if "report_scope" in payload.model_fields_set and account.role != "admin":
        account.report_scope = payload.report_scope
    if payload.role is not None:
        account.role = payload.role
    if payload.password is not None:
        account.password_hash = hash_password(payload.password)
    db.commit()
    db.refresh(account)
    return account


from pathlib import Path
from fastapi.staticfiles import StaticFiles
frontend_dir = Path(__file__).resolve().parent.parent / "frontend"
if frontend_dir.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")
