import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend import main as api


class DraftTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        api.Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.manager, self.supervisor, self.other, admin = [
            api.User(username=str(i), display_name=str(i), password_hash="unused", role=role)
            for i, role in enumerate(["manager", "supervisor", "operator", "admin"])
        ]
        self.db.add_all([self.manager, self.supervisor, self.other, admin])
        self.db.commit()
        api.change_project(api.ProjectChange(region="قم", action="save", project_code="07",
                           contract_number="001"), admin, self.db)

    def workflow(self, user, kind, report):
        db = self.db
        def save(actor, **kwargs):
            return api.save_draft(api.DraftInput(crew_type=kind, **kwargs), actor, db)
        first = save(user, snapshot={"crew_notes": "ناقص"})
        self.assertEqual(api.list_drafts(kind, self.other, db), [])
        self.assertFalse(api.list_work_reports(user, db))
        self.assertFalse(db.query(api.WarehouseMovement).count())
        with self.assertRaises(api.HTTPException):
            save(self.other, **first)
        db.rollback()
        first["snapshot"]["crew_notes"] = "جدید"
        second = save(user, **first)
        self.assertEqual(second["revision"], 2)
        with self.assertRaises(api.HTTPException):
            save(user, **first)
        db.rollback()
        key = second["request_id"]
        def submit(data, revision):
            payload = api.WorkReportInput(crew_type=kind, destination=user.display_name, request_id=key,
                draft_revision=revision, report=data, consumption=[])
            return api.create_work_report(payload, user, db)
        report.update(region="قم", completion="تکمیلی", crew_notes="پایان کار")
        for data, rev in [(report, 1), ({}, 2), (dict(report, completion="غلط"), 2)]:
            with self.assertRaises(api.HTTPException):
                submit(data, rev)
            db.rollback()
            self.assertEqual(api.list_drafts(kind, user, db), [second])
        submit(report, 2)
        submit(report, 2)
        self.assertEqual(api.list_drafts(kind, user, db), [])
        self.assertEqual(db.query(api.CrewWorkReport).count(), 1)
        self.assertEqual(db.get(api.CrewWorkReport, key).report["crew_notes"], "پایان کار")
        with self.assertRaises(api.HTTPException):
            save(user, **second)
        with self.assertRaises(api.HTTPException):
            api.edit_work_report(key, api.TechnicalReportEdit(report={}), user, db)

    def test_manual(self):
        self.workflow(self.manager, "manual", dict(date="1405/01/01", crew=self.manager.display_name,
            supervisor=self.supervisor.display_name, supervisor_id=self.supervisor.id, workers=1,
            operations=[dict(address="میدان", pattern="سرعت‌کاه", details=[
                dict(component="قاب", unit="متر طول", length_m=2, width_m=1, count=1, factor=1, color="سفید")])]))

    def test_axial(self):
        self.workflow(self.supervisor, "axial", dict(report_date="2026-12-19", operator="علی",
            supervisor_name=self.supervisor.display_name, items=[dict(address="بلوار", material="رنگ",
                marking_type="ممتد", width_cm=15, color="سفید", pay_method="رنگ سرد محوری",
                length_m=10, line_count=1)]))
