"""End-to-end tests covering password auth, roster batch import, reset password, scoring, anti-cheat, rankings, export, and deletion."""
from datetime import timedelta
from decimal import Decimal
from io import BytesIO
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from rest_framework.test import APIClient

from apps.accounts.crypto import encrypt_auth_payload
from apps.accounts.models import User
from apps.accounts.services import grant_teacher_role
from apps.classes.models import ArcheryClass, ArcheryTask, ClassMembership
from apps.scoring.models import ProxyInviteToken, ScoringSession


class ArcherySystemAPITestCase(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Create teacher account (as Django Admin would)
        self.teacher = User.objects.create_user(
            username="teacher01",
            password="Teacher@2026",
            real_name="王教练",
            student_no="T0001",
        )
        grant_teacher_role(self.teacher, enable_admin_access=True)

        # Create 3 base student accounts for general scoring tests
        self.student_a = User.objects.create_user(
            username="20260001",
            password="StudentA@2026",
            real_name="张小明",
            student_no="20260001",
            role=User.Role.STUDENT,
        )
        self.student_b = User.objects.create_user(
            username="20260002",
            password="StudentB@2026",
            real_name="李华",
            student_no="20260002",
            role=User.Role.STUDENT,
        )
        self.student_c = User.objects.create_user(
            username="20260003",
            password="StudentC@2026",
            real_name="陈思",
            student_no="20260003",
            role=User.Role.STUDENT,
        )

        self.teacher_tokens = self._login("teacher01", "Teacher@2026")
        self.student_a_tokens = self._login("20260001", "StudentA@2026")
        self.student_b_tokens = self._login("20260002", "StudentB@2026")
        self.student_c_tokens = self._login("20260003", "StudentC@2026")

    def _login(self, username: str, password: str) -> dict:
        resp = self.client.post(
            "/api/v1/auth/login/",
            {
                "username": username,
                "encrypted_payload": encrypt_auth_payload({"username": username, "password": password}),
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data

    def _auth_client(self, access_token: str) -> APIClient:
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        return c

    def _enroll_students(self, archery_class_id: int, students: list[User]) -> None:
        for stu in students:
            ClassMembership.objects.update_or_create(
                archery_class_id=archery_class_id,
                student=stu,
                defaults={"status": ClassMembership.Status.ACTIVE},
            )

    def test_auth_login_refresh_change_password_and_permissions(self):
        # Public key endpoint returns ECDH P-256 SPKI key
        pk_resp = self.client.get("/api/v1/auth/public-key/")
        self.assertEqual(pk_resp.status_code, 200)
        self.assertEqual(pk_resp.data["algorithm"], "ECDH-P256-AES256GCM")
        pub_key_b64 = pk_resp.data["public_key"]

        # Plaintext password login strictly rejected with 400
        plain_resp = self.client.post(
            "/api/v1/auth/login/",
            {"username": "20260001", "password": "StudentA@2026"},
            format="json",
        )
        self.assertEqual(plain_resp.status_code, 400)

        # Tampered ciphertext rejected with 400
        enc_good = encrypt_auth_payload({"username": "20260001", "password": "StudentA@2026"}, pub_key_b64)
        enc_tampered = {**enc_good, "ct": enc_good["ct"][:-4] + "AAAA"}
        self.assertEqual(
            self.client.post(
                "/api/v1/auth/login/",
                {"username": "20260001", "encrypted_payload": enc_tampered},
                format="json",
            ).status_code,
            400,
        )

        # Wrong password (encrypted) rejected with 401
        bad = self.client.post(
            "/api/v1/auth/login/",
            {
                "username": "20260001",
                "encrypted_payload": encrypt_auth_payload(
                    {"username": "20260001", "password": "WrongPassword1"},
                    pub_key_b64,
                ),
            },
            format="json",
        )
        self.assertEqual(bad.status_code, 401)

        # Token refresh works statelessly
        refresh_resp = self.client.post(
            "/api/v1/auth/token/refresh/",
            {"refresh": self.student_a_tokens["refresh"]},
            format="json",
        )
        self.assertEqual(refresh_resp.status_code, 200)
        self.assertIn("access", refresh_resp.data)

        # Student cannot create a class or escalate own role
        stu_client = self._auth_client(self.student_a_tokens["access"])
        resp_patch = stu_client.patch(
            "/api/v1/users/me/",
            {"role": "teacher", "nickname": "箭客小明"},
            format="json",
        )
        self.assertEqual(resp_patch.status_code, 200)
        self.student_a.refresh_from_db()
        self.assertEqual(self.student_a.role, User.Role.STUDENT)
        self.assertEqual(self.student_a.nickname, "箭客小明")

        resp_cls = stu_client.post("/api/v1/classes/", {"name": "非法建班"}, format="json")
        self.assertEqual(resp_cls.status_code, 403)

        # Mandatory password change workflow
        self.student_a.must_change_password = True
        self.student_a.save(update_fields=["must_change_password"])
        login_flag = self._login("20260001", "StudentA@2026")
        self.assertTrue(login_flag["must_change_password"])

        # Plaintext change-password strictly rejected with 400
        plain_change = stu_client.post(
            "/api/v1/auth/change-password/",
            {"old_password": "StudentA@2026", "new_password": "NewStrong@2026"},
            format="json",
        )
        self.assertEqual(plain_change.status_code, 400)

        # Wrong old password (encrypted) rejected
        wrong_old = stu_client.post(
            "/api/v1/auth/change-password/",
            {
                "encrypted_payload": encrypt_auth_payload(
                    {"old_password": "BadOldPassword", "new_password": "NewStrong@2026"},
                    pub_key_b64,
                )
            },
            format="json",
        )
        self.assertEqual(wrong_old.status_code, 400)

        # Valid encrypted password change clears must_change_password
        ok_change = stu_client.post(
            "/api/v1/auth/change-password/",
            {
                "encrypted_payload": encrypt_auth_payload(
                    {
                        "old_password": "StudentA@2026",
                        "new_password": "NewStrong@2026",
                        "confirm_password": "NewStrong@2026",
                    },
                    pub_key_b64,
                )
            },
            format="json",
        )
        self.assertEqual(ok_change.status_code, 200, ok_change.data)
        self.assertFalse(ok_change.data["must_change_password"])

        # Old password fails, new password succeeds
        old_try = self.client.post(
            "/api/v1/auth/login/",
            {
                "username": "20260001",
                "encrypted_payload": encrypt_auth_payload(
                    {"username": "20260001", "password": "StudentA@2026"},
                    pub_key_b64,
                ),
            },
            format="json",
        )
        self.assertEqual(old_try.status_code, 401)
        new_login = self._login("20260001", "NewStrong@2026")
        self.assertFalse(new_login["must_change_password"])

    def test_roster_batch_import_xlsx_csv_text_and_reset_password(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_client = self._auth_client(self.student_a_tokens["access"])

        # Teacher can download import template; student cannot
        self.assertEqual(stu_client.get("/api/v1/classes/import-template/").status_code, 403)
        tpl_resp = teacher_client.get("/api/v1/classes/import-template/")
        self.assertEqual(tpl_resp.status_code, 200)
        tpl_wb = load_workbook(BytesIO(tpl_resp.content))
        self.assertEqual(tpl_wb.active.cell(1, 1).value, "学号")
        self.assertEqual(tpl_wb.active.cell(1, 2).value, "姓名")

        # Create class
        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "2026秋 射箭导入测试班"}, format="json")
        self.assertEqual(cls_resp.status_code, 201)
        class_id = cls_resp.data["id"]

        # 1. Import via .xlsx (reversed columns [姓名, 学号], numeric ID, plus existing student 20260001)
        wb_in = Workbook()
        ws_in = wb_in.active
        ws_in.append(["姓名", "学号"])
        ws_in.append(["周新羽", 20265001])
        ws_in.append(["张小明", "20260001"])  # already exists!
        buf = BytesIO()
        wb_in.save(buf)
        xlsx_file = SimpleUploadedFile(
            "roster.xlsx",
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        imp_resp = teacher_client.post(
            f"/api/v1/classes/{class_id}/import-students/",
            {"file": xlsx_file},
            format="multipart",
        )
        self.assertEqual(imp_resp.status_code, 200)
        self.assertEqual(imp_resp["X-Import-Total"], "2")
        self.assertEqual(imp_resp["X-Import-Created"], "1")
        self.assertEqual(imp_resp["X-Import-Existing"], "1")

        out_wb = load_workbook(BytesIO(imp_resp.content))
        ws_out = out_wb.active
        # Row 2: new student 20265001
        self.assertEqual(ws_out.cell(2, 2).value, "20265001")
        self.assertEqual(ws_out.cell(2, 3).value, "周新羽")
        init_pwd = ws_out.cell(2, 4).value
        self.assertEqual(len(init_pwd), 8)
        for ambiguous in ("0", "O", "o", "1", "I", "l"):
            self.assertNotIn(ambiguous, init_pwd)
        self.assertEqual(ws_out.cell(2, 5).value, "新建账号")

        # Row 3: existing student 20260001 keeps original password
        self.assertEqual(ws_out.cell(3, 2).value, "20260001")
        self.assertEqual(ws_out.cell(3, 4).value, "-")
        self.assertIn("已有账号", ws_out.cell(3, 5).value)

        # Verify new student logs in with exported initial password and must_change_password=True
        new_stu_login = self._login("20265001", init_pwd)
        self.assertTrue(new_stu_login["must_change_password"])
        # Verify existing student's original password was NOT overwritten
        existing_login = self._login("20260001", "StudentA@2026")
        self.assertFalse(existing_login["must_change_password"])

        # 2. Import via GBK CSV
        csv_bytes = "学号,姓名\r\n20265002,吴飞箭\r\n".encode("gbk")
        csv_file = SimpleUploadedFile("roster_gbk.csv", csv_bytes, content_type="text/csv")
        csv_resp = teacher_client.post(
            f"/api/v1/classes/{class_id}/import-students/",
            {"file": csv_file},
            format="multipart",
        )
        self.assertEqual(csv_resp.status_code, 200)
        self.assertEqual(csv_resp["X-Import-Created"], "1")
        self.assertTrue(User.objects.filter(username="20265002", real_name="吴飞箭").exists())

        # 3. Import via pasted text
        text_resp = teacher_client.post(
            f"/api/v1/classes/{class_id}/import-students/",
            {"text": "20265003\t郑百步\n20265004,孙穿杨"},
            format="json",
        )
        self.assertEqual(text_resp.status_code, 200)
        self.assertEqual(text_resp["X-Import-Created"], "2")

        # 4. Teacher resets forgotten student password
        new_stu = User.objects.get(username="20265001")
        # Student cannot call reset-password
        self.assertEqual(
            stu_client.post(f"/api/v1/classes/{class_id}/members/{new_stu.id}/reset-password/").status_code,
            403,
        )
        reset_resp = teacher_client.post(
            f"/api/v1/classes/{class_id}/members/{new_stu.id}/reset-password/"
        )
        self.assertEqual(reset_resp.status_code, 200, reset_resp.data)
        reset_pwd = reset_resp.data["new_password"]
        self.assertEqual(len(reset_pwd), 8)
        self.assertTrue(reset_resp.data["must_change_password"])

        # Old password invalid, reset password works with must_change_password=True
        self.assertEqual(
            self.client.post(
                "/api/v1/auth/login/",
                {
                    "username": "20265001",
                    "encrypted_payload": encrypt_auth_payload({"username": "20265001", "password": init_pwd}),
                },
                format="json",
            ).status_code,
            401,
        )
        reset_login = self._login("20265001", reset_pwd)
        self.assertTrue(reset_login["must_change_password"])

    def test_free_practice_scoring_and_statistics(self):
        stu_client = self._auth_client(self.student_a_tokens["access"])

        create_resp = stu_client.post(
            "/api/v1/sessions/",
            {
                "scoring_mode": "self",
                "distance": 18,
                "total_ends": 2,
                "arrows_per_end": 3,
                "allow_x_ring": True,
            },
            format="json",
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.data)
        session_id = create_resp.data["id"]

        incomplete_resp = stu_client.post(
            f"/api/v1/sessions/{session_id}/complete/",
            {"ends_data": [{"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}]}]},
            format="json",
        )
        self.assertEqual(incomplete_resp.status_code, 400)

        ends_payload = [
            {
                "end_no": 1,
                "arrows": [
                    {"arrow_no": 1, "label": "X"},
                    {"arrow_no": 2, "label": "10"},
                    {"arrow_no": 3, "label": "9"},
                ],
            },
            {
                "end_no": 2,
                "arrows": [
                    {"arrow_no": 1, "label": "8"},
                    {"arrow_no": 2, "label": "7"},
                    {"arrow_no": 3, "label": "M"},
                ],
            },
        ]
        complete_resp = stu_client.post(
            f"/api/v1/sessions/{session_id}/complete/",
            {"ends_data": ends_payload},
            format="json",
        )
        self.assertEqual(complete_resp.status_code, 200, complete_resp.data)
        data = complete_resp.data
        self.assertEqual(data["status"], "completed")
        self.assertEqual(data["total_score"], 44)
        self.assertEqual(Decimal(data["avg_score"]), Decimal("7.33"))
        self.assertEqual(Decimal(data["score_variance"]), Decimal("11.8889"))
        self.assertEqual(data["ten_plus_x_count"], 2)
        self.assertEqual(data["x_count"], 1)
        self.assertEqual(data["miss_count"], 1)

        first_arrow = data["ends_data"][0]["arrows"][0]
        self.assertEqual(first_arrow["label"], "X")
        self.assertEqual(first_arrow["score"], 10)
        self.assertTrue(first_arrow["is_x"])

        stats_resp = stu_client.get("/api/v1/stats/me/")
        self.assertEqual(stats_resp.status_code, 200)
        self.assertEqual(stats_resp.data["total_sessions"], 1)
        self.assertEqual(stats_resp.data["best_session_score"], 44)

    def test_exam_workflow_hash_router_qr_anti_cheat_rankings_and_excel_export(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])
        stu_c_client = self._auth_client(self.student_c_tokens["access"])

        cls_resp = teacher_client.post(
            "/api/v1/classes/",
            {"name": "2026秋 射箭选修1班", "semester": "2026-2027-1"},
            format="json",
        )
        self.assertEqual(cls_resp.status_code, 201, cls_resp.data)
        class_id = cls_resp.data["id"]
        self._enroll_students(class_id, [self.student_a, self.student_b, self.student_c])

        task_resp = teacher_client.post(
            "/api/v1/tasks/",
            {
                "class_id": class_id,
                "title": "期末18米射箭考试",
                "task_type": "exam",
                "distance": 18,
                "total_ends": 2,
                "arrows_per_end": 3,
                "allow_x_ring": True,
                "scoring_rule": {
                    "mode": "threshold_table",
                    "full_grade": 100,
                    "pass_grade": 60,
                    "thresholds": [
                        {"min_ring": 54, "grade": 100, "label": "优秀"},
                        {"min_ring": 48, "grade": 85, "label": "良好"},
                        {"min_ring": 36, "grade": 60, "label": "及格"},
                        {"min_ring": 0, "grade": 0, "label": "不及格"},
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(task_resp.status_code, 201, task_resp.data)
        task_id = task_resp.data["id"]
        self.assertTrue(task_resp.data["require_proxy_scorer"])
        self.assertEqual(task_resp.data["max_attempts"], 1)

        # Exam rejects self scoring mode
        self.assertEqual(
            stu_a_client.post("/api/v1/sessions/", {"task_id": task_id, "scoring_mode": "self"}, format="json").status_code,
            403,
        )

        # Start exam session -> waiting_scorer + 5-min QR token
        exam_a_resp = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        self.assertEqual(exam_a_resp.status_code, 201, exam_a_resp.data)
        session_a_id = exam_a_resp.data["id"]
        token_str = exam_a_resp.data["proxy_qr"]["token"]
        web_hash_url = f"https://arrow.pages.dev/#/proxy?token={token_str}"

        # Self-scan blocked even with full HashRouter URL
        self.assertEqual(
            stu_a_client.post("/api/v1/sessions/bind-scorer/", {"token": web_hash_url}, format="json").status_code,
            403,
        )

        # Expired QR token check
        ProxyInviteToken.objects.filter(token=token_str).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        self.assertEqual(
            stu_b_client.post("/api/v1/sessions/bind-scorer/", {"token": token_str}, format="json").status_code,
            410,
        )

        # Refresh QR and bind via full Web HashRouter URL
        refresh_qr = stu_a_client.post(f"/api/v1/sessions/{session_a_id}/proxy-qr/")
        new_web_url = f"https://arrow.pages.dev/#/proxy?token={refresh_qr.data['token']}"

        bind_resp = stu_b_client.post("/api/v1/sessions/bind-scorer/", {"token": new_web_url}, format="json")
        self.assertEqual(bind_resp.status_code, 200, bind_resp.data)
        self.assertEqual(bind_resp.data["scorer_id"], self.student_b.id)

        # Second classmate gets 409 Conflict
        self.assertEqual(
            stu_c_client.post("/api/v1/sessions/bind-scorer/", {"token": new_web_url}, format="json").status_code,
            409,
        )

        # Archer cannot write scores in proxy mode
        self.assertEqual(
            stu_a_client.patch(
                f"/api/v1/sessions/{session_a_id}/scores/",
                {"ends_data": [{"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}]}]},
                format="json",
            ).status_code,
            403,
        )

        # Scorer B completes for Student A (55 rings, 1 X)
        complete_a = stu_b_client.post(
            f"/api/v1/sessions/{session_a_id}/complete/",
            {
                "ends_data": [
                    {"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}, {"arrow_no": 2, "label": "10"}, {"arrow_no": 3, "label": "9"}]},
                    {"end_no": 2, "arrows": [{"arrow_no": 1, "label": "9"}, {"arrow_no": 2, "label": "9"}, {"arrow_no": 3, "label": "8"}]},
                ]
            },
            format="json",
        )
        self.assertEqual(complete_a.status_code, 200)
        self.assertEqual(Decimal(complete_a.data["converted_grade"]), Decimal("100.00"))

        # Student B shoots exam with Student A as scorer (55 rings, 2 X -> ranks #1!)
        exam_b = stu_b_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        stu_a_client.post("/api/v1/sessions/bind-scorer/", {"token": exam_b.data["proxy_qr"]["token"]}, format="json")
        stu_a_client.post(
            f"/api/v1/sessions/{exam_b.data['id']}/complete/",
            {
                "ends_data": [
                    {"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}, {"arrow_no": 2, "label": "X"}, {"arrow_no": 3, "label": "9"}]},
                    {"end_no": 2, "arrows": [{"arrow_no": 1, "label": "9"}, {"arrow_no": 2, "label": "9"}, {"arrow_no": 3, "label": "8"}]},
                ]
            },
            format="json",
        )

        rank_resp = teacher_client.get(f"/api/v1/tasks/{task_id}/rankings/")
        self.assertEqual(rank_resp.status_code, 200)
        self.assertEqual(rank_resp.data["rankings"][0]["student_id"], self.student_b.id)
        self.assertEqual(rank_resp.data["rankings"][1]["student_id"], self.student_a.id)
        self.assertEqual(len(rank_resp.data["uncompleted_students"]), 1)

        # Direct JWT Excel export works cleanly
        dl_resp = teacher_client.get(f"/api/v1/tasks/{task_id}/export/")
        self.assertEqual(dl_resp.status_code, 200)
        wb = load_workbook(BytesIO(dl_resp.content))
        self.assertEqual(wb.sheetnames, ["成绩汇总", "每箭明细"])
        self.assertEqual(wb["成绩汇总"].max_row, 4)

        # Student cannot export
        self.assertEqual(stu_a_client.get(f"/api/v1/tasks/{task_id}/export/").status_code, 403)

    def test_database_level_exam_anti_cheat_constraints(self):
        cls = ArcheryClass.objects.create(teacher=self.teacher, name="约束测试班")
        task = ArcheryTask.objects.create(
            archery_class=cls,
            created_by=self.teacher,
            title="约束测试考试",
            task_type=ArcheryTask.TaskType.EXAM,
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                ScoringSession.objects.create(
                    archer=self.student_a,
                    scorer=None,
                    task=task,
                    archery_class=cls,
                    is_exam=True,
                    scoring_mode=ScoringSession.ScoringMode.SELF,
                    status=ScoringSession.Status.IN_PROGRESS,
                )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                ScoringSession.objects.create(
                    archer=self.student_a,
                    scorer=self.student_a,
                    task=task,
                    archery_class=cls,
                    is_exam=True,
                    scoring_mode=ScoringSession.ScoringMode.PROXY,
                    status=ScoringSession.Status.IN_PROGRESS,
                )

    def test_linear_grading_void_retry_and_class_rankings(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])

        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "进阶射箭班"}, format="json")
        class_id = cls_resp.data["id"]
        self._enroll_students(class_id, [self.student_a, self.student_b])

        task_resp = teacher_client.post(
            "/api/v1/tasks/",
            {
                "class_id": class_id,
                "title": "期中线性换算测验",
                "task_type": "exam",
                "distance": 10,
                "total_ends": 1,
                "arrows_per_end": 3,
                "allow_x_ring": False,
                "scoring_rule": {
                    "mode": "linear",
                    "target_full_ring": 30,
                    "full_grade": 100,
                    "pass_grade": 60,
                },
            },
            format="json",
        )
        task_id = task_resp.data["id"]

        s1 = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        session_id = s1.data["id"]
        stu_b_client.post("/api/v1/sessions/bind-scorer/", {"token": s1.data["proxy_qr"]["token"]}, format="json")

        self.assertEqual(
            stu_b_client.patch(
                f"/api/v1/sessions/{session_id}/scores/",
                {"ends_data": [{"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}]}]},
                format="json",
            ).status_code,
            400,
        )

        comp = stu_b_client.post(
            f"/api/v1/sessions/{session_id}/complete/",
            {
                "ends_data": [
                    {"end_no": 1, "arrows": [{"arrow_no": 1, "label": "8"}, {"arrow_no": 2, "label": "8"}, {"arrow_no": 3, "label": "8"}]}
                ]
            },
            format="json",
        )
        self.assertEqual(comp.status_code, 200)
        self.assertEqual(Decimal(comp.data["converted_grade"]), Decimal("80.00"))

        self.assertEqual(stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json").status_code, 400)

        void_resp = teacher_client.post(f"/api/v1/sessions/{session_id}/void/", {"reason": "弓弦断裂重测"}, format="json")
        self.assertEqual(void_resp.status_code, 200)
        self.assertEqual(stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json").status_code, 201)

        cls_rank = stu_a_client.get(f"/api/v1/classes/{class_id}/rankings/")
        self.assertEqual(cls_rank.status_code, 200)
        self.assertEqual(cls_rank.data["total_students"], 2)

    def test_nickname_isolation_teacher_sees_real_name_and_student_no(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_client = self._auth_client(self.student_a_tokens["access"])

        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "实名核验班"}, format="json")
        class_id = cls_resp.data["id"]
        self._enroll_students(class_id, [self.student_a])

        me_resp = stu_client.put("/api/v1/users/me/", {"nickname": "神箭手小风"}, format="json")
        self.assertEqual(me_resp.status_code, 200)
        self.assertEqual(me_resp.data["social_name"], "神箭手小风")
        self.assertNotIn("avatar_url", me_resp.data)

        members_resp = teacher_client.get(f"/api/v1/classes/{class_id}/members/")
        member = members_resp.data["results"][0]
        self.assertEqual(member["real_name"], "张小明")
        self.assertEqual(member["student_no"], "20260001")
        self.assertNotIn("nickname", member)

    def test_delete_free_session_block_task_session_and_task_cascade_delete(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])

        free_resp = stu_a_client.post(
            "/api/v1/sessions/",
            {"scoring_mode": "proxy", "distance": 18, "total_ends": 1, "arrows_per_end": 3},
            format="json",
        )
        free_id = free_resp.data["id"]
        stu_b_client.post("/api/v1/sessions/bind-scorer/", {"token": free_resp.data["proxy_qr"]["token"]}, format="json")
        self.assertEqual(stu_b_client.delete(f"/api/v1/sessions/{free_id}/").status_code, 403)
        self.assertEqual(stu_a_client.delete(f"/api/v1/sessions/{free_id}/").status_code, 204)
        self.assertFalse(ScoringSession.objects.filter(pk=free_id).exists())

        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "任务级联删除班"}, format="json")
        class_id = cls_resp.data["id"]
        self._enroll_students(class_id, [self.student_a])

        task_resp = teacher_client.post(
            "/api/v1/tasks/",
            {
                "class_id": class_id,
                "title": "待删除测试任务",
                "task_type": "practice",
                "distance": 18,
                "total_ends": 1,
                "arrows_per_end": 3,
            },
            format="json",
        )
        task_id = task_resp.data["id"]
        ts_resp = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        ts_id = ts_resp.data["id"]
        self.assertEqual(stu_a_client.delete(f"/api/v1/sessions/{ts_id}/").status_code, 403)
        self.assertEqual(stu_a_client.delete(f"/api/v1/tasks/{task_id}/").status_code, 403)

        self.assertEqual(teacher_client.delete(f"/api/v1/tasks/{task_id}/").status_code, 204)
        self.assertFalse(ArcheryTask.objects.filter(pk=task_id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=ts_id).exists())

    def test_account_cancellation_cascades_for_student_and_teacher(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])

        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "注销级联测试班"}, format="json")
        class_id = cls_resp.data["id"]
        self._enroll_students(class_id, [self.student_a, self.student_b])

        task_resp = teacher_client.post(
            "/api/v1/tasks/",
            {
                "class_id": class_id,
                "title": "期末考",
                "task_type": "exam",
                "distance": 18,
                "total_ends": 1,
                "arrows_per_end": 3,
            },
            format="json",
        )
        task_id = task_resp.data["id"]

        exam_a = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        exam_a_id = exam_a.data["id"]
        stu_b_client.post("/api/v1/sessions/bind-scorer/", {"token": exam_a.data["proxy_qr"]["token"]}, format="json")
        stu_b_client.post(
            f"/api/v1/sessions/{exam_a_id}/complete/",
            {"ends_data": [{"end_no": 1, "arrows": [{"arrow_no": 1, "label": "9"}, {"arrow_no": 2, "label": "9"}, {"arrow_no": 3, "label": "9"}]}]},
            format="json",
        )

        free_a_id = stu_a_client.post("/api/v1/sessions/", {"scoring_mode": "self", "total_ends": 1, "arrows_per_end": 3}, format="json").data["id"]
        free_b_id = stu_b_client.post("/api/v1/sessions/", {"scoring_mode": "self", "total_ends": 1, "arrows_per_end": 3}, format="json").data["id"]

        self.assertEqual(stu_b_client.delete("/api/v1/users/me/").status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.student_b.id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=free_b_id).exists())
        self.assertIsNone(ScoringSession.objects.get(pk=exam_a_id).scorer_id)

        self.assertEqual(teacher_client.delete("/api/v1/users/me/").status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.teacher.id).exists())
        self.assertFalse(ArcheryClass.objects.filter(pk=class_id).exists())
        self.assertFalse(ArcheryTask.objects.filter(pk=task_id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=exam_a_id).exists())
        self.assertTrue(User.objects.filter(pk=self.student_a.id).exists())
        self.assertTrue(ScoringSession.objects.filter(pk=free_a_id).exists())

    def test_one_click_system_init_empty_db_only_and_auto_lock(self):
        client = APIClient()

        # setUp already created users -> DB is non-empty -> must reject with 403
        resp_non_empty = client.get("/api/v1/system/init/")
        self.assertEqual(resp_non_empty.status_code, 403)

        # Clear all users to simulate an empty database
        User.objects.all().delete()
        self.assertEqual(User.objects.count(), 0)

        # Empty DB -> allowed, creates default admin and returns credentials
        resp_init = client.get("/api/v1/system/init/")
        self.assertEqual(resp_init.status_code, 200)
        self.assertEqual(resp_init.data["status"], "ok")
        account = resp_init.data["admin_account"]
        self.assertEqual(account["username"], "admin")
        self.assertEqual(len(account["password"]), 12)

        admin_user = User.objects.get(username="admin")
        self.assertTrue(admin_user.is_superuser)
        self.assertTrue(admin_user.is_staff)
        self.assertEqual(admin_user.role, User.Role.TEACHER)
        self.assertTrue(admin_user.check_password(account["password"]))

        # Immediately locked once DB is non-empty
        resp_locked = client.post("/api/v1/system/init/", {}, format="json")
        self.assertEqual(resp_locked.status_code, 403)

    def test_multi_teacher_isolation_and_disband_class(self):
        teacher2 = User.objects.create_user(
            username="teacher02",
            password="Teacher2@2026",
            role=User.Role.TEACHER,
            real_name="李教练",
            student_no="T002",
        )
        t1_client = self._auth_client(self.teacher_tokens["access"])
        t2_tokens = self._login("teacher02", "Teacher2@2026")
        t2_client = self._auth_client(t2_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])

        # Teacher 1 creates Class A + Task A + Session A
        cls_a_id = t1_client.post("/api/v1/classes/", {"name": "王教练一班"}, format="json").data["id"]
        self._enroll_students(cls_a_id, [self.student_a])
        task_a_id = t1_client.post(
            "/api/v1/tasks/",
            {
                "class_id": cls_a_id,
                "title": "一班测验",
                "task_type": "practice",
                "distance": 18,
                "total_ends": 1,
                "arrows_per_end": 3,
            },
            format="json",
        ).data["id"]
        sess_a_id = stu_a_client.post("/api/v1/sessions/", {"task_id": task_a_id}, format="json").data["id"]
        free_a_id = stu_a_client.post(
            "/api/v1/sessions/",
            {"scoring_mode": "self", "distance": 18, "total_ends": 1, "arrows_per_end": 3},
            format="json",
        ).data["id"]

        # Teacher 2 creates Class B + Task B + Session B
        cls_b_id = t2_client.post("/api/v1/classes/", {"name": "李教练二班"}, format="json").data["id"]
        self._enroll_students(cls_b_id, [self.student_b])
        task_b_id = t2_client.post(
            "/api/v1/tasks/",
            {
                "class_id": cls_b_id,
                "title": "二班测验",
                "task_type": "practice",
                "distance": 18,
                "total_ends": 1,
                "arrows_per_end": 3,
            },
            format="json",
        ).data["id"]
        sess_b_id = stu_b_client.post("/api/v1/sessions/", {"task_id": task_b_id}, format="json").data["id"]

        # Teacher 2 only sees Class B, never Class A
        t2_classes = t2_client.get("/api/v1/classes/").data["results"]
        self.assertEqual([c["id"] for c in t2_classes], [cls_b_id])

        # Teacher 2 cannot access, modify, import, reset password, or disband Class A
        self.assertEqual(t2_client.get(f"/api/v1/classes/{cls_a_id}/").status_code, 404)
        self.assertEqual(t2_client.patch(f"/api/v1/classes/{cls_a_id}/", {"name": "越权"}, format="json").status_code, 404)
        self.assertEqual(t2_client.delete(f"/api/v1/classes/{cls_a_id}/").status_code, 404)
        self.assertEqual(t2_client.get(f"/api/v1/classes/{cls_a_id}/members/").status_code, 404)
        self.assertEqual(
            t2_client.post(f"/api/v1/classes/{cls_a_id}/import-students/", {"text": "20269999 越权生"}, format="json").status_code,
            404,
        )
        self.assertEqual(
            t2_client.post(f"/api/v1/classes/{cls_a_id}/members/{self.student_a.id}/reset-password/").status_code,
            404,
        )
        self.assertEqual(t2_client.get(f"/api/v1/classes/{cls_a_id}/rankings/").status_code, 404)

        # Teacher 2 cannot publish task into Class A, nor access/export/delete Task A or Session A
        self.assertEqual(
            t2_client.post(
                "/api/v1/tasks/",
                {"class_id": cls_a_id, "title": "越权任务", "distance": 18, "total_ends": 1, "arrows_per_end": 3},
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(t2_client.get(f"/api/v1/tasks/{task_a_id}/").status_code, 404)
        self.assertEqual(t2_client.delete(f"/api/v1/tasks/{task_a_id}/").status_code, 404)
        self.assertEqual(t2_client.get(f"/api/v1/tasks/{task_a_id}/export/").status_code, 404)
        self.assertEqual(t2_client.get(f"/api/v1/sessions/{sess_a_id}/").status_code, 404)
        self.assertEqual(t2_client.post(f"/api/v1/sessions/{sess_a_id}/void/", {"reason": "越权"}, format="json").status_code, 404)

        # Student A cannot disband Class A
        self.assertEqual(stu_a_client.delete(f"/api/v1/classes/{cls_a_id}/").status_code, 403)

        # Teacher 1 disbands Class A -> cascades class, memberships, tasks, and class-managed sessions
        disband_resp = t1_client.delete(f"/api/v1/classes/{cls_a_id}/")
        self.assertEqual(disband_resp.status_code, 200, disband_resp.data)
        self.assertEqual(disband_resp.data["deleted_tasks"], 1)
        self.assertEqual(disband_resp.data["deleted_sessions"], 1)
        self.assertEqual(disband_resp.data["removed_members"], 1)

        self.assertFalse(ArcheryClass.objects.filter(pk=cls_a_id).exists())
        self.assertFalse(ClassMembership.objects.filter(archery_class_id=cls_a_id).exists())
        self.assertFalse(ArcheryTask.objects.filter(pk=task_a_id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=sess_a_id).exists())

        # Student A account + free-practice session preserved; Teacher 2's Class B untouched
        self.assertTrue(User.objects.filter(pk=self.student_a.id).exists())
        self.assertTrue(ScoringSession.objects.filter(pk=free_a_id).exists())
        self.assertTrue(ArcheryClass.objects.filter(pk=cls_b_id).exists())
        self.assertTrue(ArcheryTask.objects.filter(pk=task_b_id).exists())
        self.assertTrue(ScoringSession.objects.filter(pk=sess_b_id).exists())
        self.assertTrue(User.objects.filter(pk=teacher2.id).exists())

    def test_api_security_hardening_no_mass_assignment_or_bypass(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])

        # 1. Direct PUT/PATCH on /sessions/{id}/ is strictly disabled (405)
        sess_resp = stu_a_client.post(
            "/api/v1/sessions/",
            {"scoring_mode": "self", "distance": 18, "total_ends": 1, "arrows_per_end": 3},
            format="json",
        )
        sess_id = sess_resp.data["id"]
        self.assertEqual(
            stu_a_client.patch(
                f"/api/v1/sessions/{sess_id}/",
                {"total_score": 300, "status": "completed", "converted_grade": "100.00"},
                format="json",
            ).status_code,
            405,
        )
        self.assertEqual(
            stu_a_client.put(
                f"/api/v1/sessions/{sess_id}/",
                {"total_score": 300, "status": "completed"},
                format="json",
            ).status_code,
            405,
        )
        session_obj = ScoringSession.objects.get(pk=sess_id)
        self.assertEqual(session_obj.total_score, 0)
        self.assertEqual(session_obj.status, ScoringSession.Status.IN_PROGRESS)

        # 2. Student cannot overwrite official real_name via /users/me/
        stu_a_client.patch(
            "/api/v1/users/me/",
            {"real_name": "篡改姓名", "role": "teacher", "student_no": "99999999", "nickname": "合规昵称"},
            format="json",
        )
        self.student_a.refresh_from_db()
        self.assertEqual(self.student_a.real_name, "张小明")
        self.assertEqual(self.student_a.role, User.Role.STUDENT)
        self.assertEqual(self.student_a.student_no, "20260001")
        self.assertEqual(self.student_a.nickname, "合规昵称")

        # 3. must_change_password=True is enforced at API level (only GET /users/me/ & change-password allowed)
        self.student_a.must_change_password = True
        self.student_a.save(update_fields=["must_change_password"])
        self.assertEqual(stu_a_client.get("/api/v1/users/me/").status_code, 200)
        self.assertEqual(stu_a_client.get("/api/v1/classes/").status_code, 403)
        self.assertEqual(stu_a_client.post("/api/v1/sessions/", {"scoring_mode": "self"}, format="json").status_code, 403)
        self.assertEqual(stu_a_client.patch("/api/v1/users/me/", {"nickname": "拦截"}, format="json").status_code, 403)

        self.student_a.must_change_password = False
        self.student_a.save(update_fields=["must_change_password"])
        self.assertEqual(stu_a_client.get("/api/v1/classes/").status_code, 200)

        # 4. Class member list hides must_change_password from students, keeps it for owner teacher
        cls_id = teacher_client.post("/api/v1/classes/", {"name": "脱敏测试班"}, format="json").data["id"]
        self._enroll_students(cls_id, [self.student_a, self.student_b])

        teacher_members = teacher_client.get(f"/api/v1/classes/{cls_id}/members/").data["results"]
        self.assertIn("must_change_password", teacher_members[0])

        student_members = stu_a_client.get(f"/api/v1/classes/{cls_id}/members/").data["results"]
        self.assertNotIn("must_change_password", student_members[0])

    def test_class_edit_transfer_and_batch_member_actions(self):
        teacher2 = User.objects.create_user(
            username="teacher_recv",
            password="TeacherRecv@2026",
            role=User.Role.TEACHER,
            real_name="周教练",
            student_no="T009",
        )
        t1_client = self._auth_client(self.teacher_tokens["access"])
        t2_client = self._auth_client(self._login("teacher_recv", "TeacherRecv@2026")["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])

        cls_id = t1_client.post("/api/v1/classes/", {"name": "原始班级名"}, format="json").data["id"]
        self._enroll_students(cls_id, [self.student_a, self.student_b])

        # 1. Teacher edits class name, semester, description
        patch_resp = t1_client.patch(
            f"/api/v1/classes/{cls_id}/",
            {"name": "新班级名称", "semester": "2026秋", "description": "周四下午室内靶场"},
            format="json",
        )
        self.assertEqual(patch_resp.status_code, 200)
        self.assertEqual(patch_resp.data["name"], "新班级名称")
        self.assertEqual(patch_resp.data["semester"], "2026秋")
        self.assertEqual(patch_resp.data["description"], "周四下午室内靶场")

        # 2. Batch reset passwords -> streams .xlsx with new passwords & ignores out-of-class students
        self.assertEqual(
            stu_a_client.post(
                f"/api/v1/classes/{cls_id}/members/batch-reset-password/",
                {"student_ids": [self.student_a.id]},
                format="json",
            ).status_code,
            403,
        )
        batch_reset_resp = t1_client.post(
            f"/api/v1/classes/{cls_id}/members/batch-reset-password/",
            {"student_ids": [self.student_a.id, self.student_b.id, self.student_c.id]},
            format="json",
        )
        self.assertEqual(batch_reset_resp.status_code, 200)
        self.assertEqual(batch_reset_resp["X-Reset-Count"], "2")
        wb = load_workbook(BytesIO(batch_reset_resp.content))
        rows = list(wb.active.iter_rows(values_only=True))
        self.assertEqual(len(rows), 3)  # header + 2 enrolled students (student_c ignored)
        new_pwd_by_sno = {str(r[1]): str(r[3]) for r in rows[1:]}
        self.assertIn("20260001", new_pwd_by_sno)
        self.assertIn("20260002", new_pwd_by_sno)
        self.assertNotIn("20260003", new_pwd_by_sno)
        self.student_a.refresh_from_db()
        self.assertTrue(self.student_a.must_change_password)
        self.assertTrue(self.student_a.check_password(new_pwd_by_sno["20260001"]))

        # 3. Batch remove students from class
        batch_remove_resp = t1_client.post(
            f"/api/v1/classes/{cls_id}/members/batch-remove/",
            {"student_ids": [self.student_a.id, self.student_b.id]},
            format="json",
        )
        self.assertEqual(batch_remove_resp.status_code, 200)
        self.assertEqual(batch_remove_resp.data["removed_count"], 2)
        self.assertEqual(t1_client.get(f"/api/v1/classes/{cls_id}/members/").data["count"], 0)

        # 4. Transfer class strictly requires target user role == teacher
        self.assertEqual(
            t1_client.post(f"/api/v1/classes/{cls_id}/transfer/", {"teacher_username": "nobody"}, format="json").status_code,
            404,
        )
        self.assertEqual(
            t1_client.post(f"/api/v1/classes/{cls_id}/transfer/", {"teacher_username": "20260001"}, format="json").status_code,
            400,
        )
        self.assertEqual(
            t1_client.post(f"/api/v1/classes/{cls_id}/transfer/", {"teacher_username": "teacher01"}, format="json").status_code,
            400,
        )
        transfer_resp = t1_client.post(
            f"/api/v1/classes/{cls_id}/transfer/",
            {"teacher_username": "teacher_recv"},
            format="json",
        )
        self.assertEqual(transfer_resp.status_code, 200, transfer_resp.data)
        self.assertEqual(transfer_resp.data["new_teacher"]["id"], teacher2.id)

        # Original teacher immediately loses access; new teacher owns it
        self.assertEqual(t1_client.get(f"/api/v1/classes/{cls_id}/").status_code, 404)
        t2_detail = t2_client.get(f"/api/v1/classes/{cls_id}/")
        self.assertEqual(t2_detail.status_code, 200)
        self.assertTrue(t2_detail.data["is_owner"])

    def test_switch_scoring_mode_and_classmate_readonly_ranking_detail(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])
        stu_c_client = self._auth_client(self.student_c_tokens["access"])

        # 1. Free practice: self -> proxy -> self switching with strict archer-only auth
        free_resp = stu_a_client.post(
            "/api/v1/sessions/",
            {"scoring_mode": "self", "distance": 18, "total_ends": 1, "arrows_per_end": 3},
            format="json",
        )
        free_id = free_resp.data["id"]
        self.assertTrue(free_resp.data["can_switch_to_proxy"])
        self.assertFalse(free_resp.data["can_switch_to_self"])

        # Switch self -> proxy
        to_proxy = stu_a_client.post(
            f"/api/v1/sessions/{free_id}/switch-mode/",
            {"scoring_mode": "proxy"},
            format="json",
        )
        self.assertEqual(to_proxy.status_code, 200, to_proxy.data)
        self.assertEqual(to_proxy.data["scoring_mode"], "proxy")
        self.assertEqual(to_proxy.data["status"], "waiting_scorer")
        self.assertIn("proxy_qr", to_proxy.data)
        self.assertTrue(to_proxy.data["can_switch_to_self"])

        # Scorer binds, then scorer tries to switch mode -> 403 (archer only)
        stu_b_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": to_proxy.data["proxy_qr"]["token"]},
            format="json",
        )
        self.assertEqual(
            stu_b_client.post(
                f"/api/v1/sessions/{free_id}/switch-mode/",
                {"scoring_mode": "self"},
                format="json",
            ).status_code,
            403,
        )

        # Archer switches proxy -> self (allowed for free practice)
        to_self = stu_a_client.post(
            f"/api/v1/sessions/{free_id}/switch-mode/",
            {"scoring_mode": "self"},
            format="json",
        )
        self.assertEqual(to_self.status_code, 200, to_self.data)
        self.assertEqual(to_self.data["scoring_mode"], "self")
        self.assertEqual(to_self.data["status"], "in_progress")
        self.assertEqual(to_self.data["scorer_id"], self.student_a.id)

        # 2. Proxy-required task: proxy -> self strictly blocked with 403
        cls_id = teacher_client.post("/api/v1/classes/", {"name": "排行榜只读班"}, format="json").data["id"]
        self._enroll_students(cls_id, [self.student_a, self.student_b])
        proxy_task_id = teacher_client.post(
            "/api/v1/tasks/",
            {
                "class_id": cls_id,
                "title": "强制代记练习",
                "task_type": "practice",
                "require_proxy_scorer": True,
                "distance": 18,
                "total_ends": 1,
                "arrows_per_end": 3,
            },
            format="json",
        ).data["id"]
        task_sess = stu_a_client.post(
            "/api/v1/sessions/",
            {"task_id": proxy_task_id, "scoring_mode": "proxy"},
            format="json",
        )
        task_sess_id = task_sess.data["id"]
        self.assertTrue(task_sess.data["require_proxy_scorer"])
        self.assertFalse(task_sess.data["can_switch_to_self"])
        self.assertEqual(
            stu_a_client.post(
                f"/api/v1/sessions/{task_sess_id}/switch-mode/",
                {"scoring_mode": "self"},
                format="json",
            ).status_code,
            403,
        )

        # 3. Classmate read-only access to completed task session (and strict write rejection)
        # Before completion, classmate cannot read unfinished session (unless bound scorer)
        self.assertEqual(stu_b_client.get(f"/api/v1/sessions/{task_sess_id}/").status_code, 404)

        # Complete via a regular practice task (self) so student B is NOT the scorer
        open_task_id = teacher_client.post(
            "/api/v1/tasks/",
            {
                "class_id": cls_id,
                "title": "常规计分任务",
                "task_type": "practice",
                "require_proxy_scorer": False,
                "distance": 18,
                "total_ends": 1,
                "arrows_per_end": 3,
            },
            format="json",
        ).data["id"]
        open_sess_id = stu_a_client.post(
            "/api/v1/sessions/",
            {"task_id": open_task_id, "scoring_mode": "self"},
            format="json",
        ).data["id"]
        stu_a_client.post(
            f"/api/v1/sessions/{open_sess_id}/complete/",
            {
                "ends_data": [
                    {
                        "end_no": 1,
                        "arrows": [
                            {"arrow_no": 1, "label": "10"},
                            {"arrow_no": 2, "label": "9"},
                            {"arrow_no": 3, "label": "9"},
                        ],
                    }
                ]
            },
            format="json",
        )

        # Same-class classmate (student B) can read completed task session in read-only mode
        read_resp = stu_b_client.get(f"/api/v1/sessions/{open_sess_id}/")
        self.assertEqual(read_resp.status_code, 200, read_resp.data)
        self.assertEqual(read_resp.data["total_score"], 28)
        self.assertFalse(read_resp.data["can_edit"])
        self.assertFalse(read_resp.data["can_void"])
        self.assertFalse(read_resp.data["can_delete"])

        # Student B CANNOT modify, void, switch-mode, or delete student A's session
        self.assertEqual(
            stu_b_client.patch(f"/api/v1/sessions/{open_sess_id}/scores/", {"ends_data": []}, format="json").status_code,
            404,
        )
        self.assertEqual(
            stu_b_client.post(f"/api/v1/sessions/{open_sess_id}/void/", {"reason": "越权"}, format="json").status_code,
            404,
        )
        self.assertEqual(
            stu_b_client.post(f"/api/v1/sessions/{open_sess_id}/switch-mode/", {"scoring_mode": "proxy"}, format="json").status_code,
            404,
        )
        self.assertEqual(stu_b_client.delete(f"/api/v1/sessions/{open_sess_id}/").status_code, 404)

        # Student C (not in class) CANNOT read student A's task session
        self.assertEqual(stu_c_client.get(f"/api/v1/sessions/{open_sess_id}/").status_code, 404)

        # Student B CANNOT read student A's free-practice session
        self.assertEqual(stu_b_client.get(f"/api/v1/sessions/{free_id}/").status_code, 404)
