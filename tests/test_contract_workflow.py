import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend import main as api


class ContractWorkflowTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        api.Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.admin, self.owner, self.other, self.office = [
            api.User(username=str(i), display_name=str(i), password_hash="unused", role=role)
            for i, role in enumerate(["admin", "supervisor", "supervisor", "technical"])
        ]
        self.db.add_all([self.admin, self.owner, self.other, self.office])
        self.db.commit()

    def test_deadline_and_archive(self):
        fields = dict(assignee_id=self.owner.id, contract_number="001", region="قم",
                      kind="minutes", description="پیگیری", due_at="2026-12-17T10:00:00+03:30")
        task = api.create_contract_task(api.ContractTaskInput(**fields), self.admin, self.db)
        self.assertEqual(api.list_contract_tasks(self.other, self.db), [])
        self.assertEqual(api.task_deadlines(self.other, self.db), [])
        self.assertEqual(len(api.task_deadlines(self.owner, self.db)), 1)
        self.assertEqual(api.list_contract_tasks(self.owner, self.db)[0]["due_at"], "2026-12-17T06:30:00Z")

        def act(user, revision, action):
            payload = api.ContractTaskUpdate(revision=revision, action=action, note="شرح")
            api.update_contract_task(task["id"], payload, user, self.db)

        with self.assertRaises(api.HTTPException):
            act(self.other, 0, "progress")
        with self.assertRaises(api.HTTPException):
            act(self.admin, 0, "close")
        act(self.owner, 0, "progress")
        self.assertEqual(len(api.list_contract_tasks(self.admin, self.db)[0]["history"]), 1)
        act(self.owner, 1, "submit")
        act(self.admin, 2, "return")
        act(self.owner, 3, "submit")
        act(self.admin, 4, "close")
        self.assertEqual(api.task_deadlines(self.admin, self.db), [])
        record = api.list_contract_tasks(self.admin, self.db)[0]
        self.assertEqual((record["status"], record["contract_number"], len(record["history"])),
                         ("closed", "001", 5))
        with self.assertRaises(api.HTTPException):
            api.edit_contract_task(task["id"], api.ContractTaskEdit(revision=5, **fields), self.admin, self.db)

    def test_directory_and_historical_report(self):
        region = "شهرستان قم"
        entry = api.ProjectChange(region=region, action="save", project_code="007", contract_number="001")
        with self.assertRaises(api.HTTPException):
            api.change_project(entry, self.owner, self.db)
        api.change_project(entry, self.office, self.db)
        report = dict(region=region, supervisor=self.owner.display_name, supervisor_id=self.owner.id,
                      workers=1, date="1405/01/01", project_code="wrong", contract_number="wrong",
                      operations=[dict(address="میدان", pattern="سرعت‌کاه", details=[
                          dict(component="قاب", unit="متر طول", length_m=2, width_m=1,
                               count=1, factor=1, color="سفید")])])
        work = api.WorkReportInput(crew_type="manual", destination="گروه", request_id="sample",
                                   report=report, consumption=[])
        api.create_work_report(work, self.admin, self.db)
        api.change_project(api.ProjectChange(region=region, action="remove"), self.office, self.db)
        self.assertNotIn(region, api.list_region_projects(self.owner, self.db))
        row = self.db.get(api.CrewWorkReport, "sample").report
        self.assertEqual((row["project_code"], row["contract_number"]), ("007", "001"))
        with self.assertRaises(api.HTTPException):
            api.project_contract(self.db, region)
