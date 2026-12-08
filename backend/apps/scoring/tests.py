"""End-to-end tests covering auth, classes, tasks, scoring, anti-cheat, rankings, and Excel export."""
from datetime import timedelta
from decimal import Decimal
from io import BytesIO
import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.accounts.services import grant_teacher_role
from apps.classes.models import ArcheryClass, ArcheryTask
from apps.scoring.models import ProxyInviteToken, ScoringSession


class ArcherySystemAPITestCase(TestCase):
    def setUp(self):
        self.client = APIClient()

        # Login 3 users via mock WeChat login
        self.teacher_tokens = self._wx_login("mock_teacher_01")
        self.student_a_tokens = self._wx_login("mock_student_a")
        self.student_b_tokens = self._wx_login("mock_student_b")
        self.student_c_tokens = self._wx_login("mock_student_c")

        self.teacher = User.objects.get(pk=self.teacher_tokens["user"]["id"])
        self.student_a = User.objects.get(pk=self.student_a_tokens["user"]["id"])
        self.student_b = User.objects.get(pk=self.student_b_tokens["user"]["id"])
        self.student_c = User.objects.get(pk=self.student_c_tokens["user"]["id"])

        # Grant teacher role via Admin service
        grant_teacher_role(self.teacher, enable_admin_access=True)
        self.teacher.real_name = "王教练"
        self.teacher.save()

    def _wx_login(self, code: str) -> dict:
        resp = self.client.post("/api/v1/auth/wechat-login/", {"code": code}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data

    def _auth_client(self, access_token: str) -> APIClient:
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        return c

    def test_auth_refresh_and_role_permissions(self):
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
            {"role": "teacher", "real_name": "张三"},
            format="json",
        )
        self.assertEqual(resp_patch.status_code, 200)
        self.student_a.refresh_from_db()
        self.assertEqual(self.student_a.role, User.Role.STUDENT)
        self.assertEqual(self.student_a.real_name, "张三")

        resp_cls = stu_client.post("/api/v1/classes/", {"name": "非法建班"}, format="json")
        self.assertEqual(resp_cls.status_code, 403)

    def test_free_practice_scoring_and_statistics(self):
        stu_client = self._auth_client(self.student_a_tokens["access"])

        # Create 2 ends x 3 arrows free practice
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
        self.assertEqual(create_resp.data["status"], "in_progress")

        # Incomplete completion is rejected
        incomplete_resp = stu_client.post(
            f"/api/v1/sessions/{session_id}/complete/",
            {
                "ends_data": [
                    {"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}]}
                ]
            },
            format="json",
        )
        self.assertEqual(incomplete_resp.status_code, 400)

        # Complete with 6 arrows: X(10), 10(10), 9(9), 8(8), 7(7), M(0)
        # Sum = 44, Mean = 44/6 = 7.3333... -> 7.33
        # Population variance = ((10-44/6)^2 + (10-44/6)^2 + (9-44/6)^2 + (8-44/6)^2 + (7-44/6)^2 + (0-44/6)^2) / 6
        # = (64 + 64 + 25 + 4 + 1 + 484) / (9 * 6) = 642 / 54 = 11.888888... -> 11.8889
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

        # Verify label vs score separation in JSONField
        first_arrow = data["ends_data"][0]["arrows"][0]
        self.assertEqual(first_arrow["label"], "X")
        self.assertEqual(first_arrow["score"], 10)
        self.assertTrue(first_arrow["is_x"])
        last_arrow = data["ends_data"][1]["arrows"][2]
        self.assertEqual(last_arrow["label"], "M")
        self.assertEqual(last_arrow["score"], 0)
        self.assertTrue(last_arrow["is_miss"])

        # Personal stats API reflects the completed session
        stats_resp = stu_client.get("/api/v1/stats/me/")
        self.assertEqual(stats_resp.status_code, 200)
        self.assertEqual(stats_resp.data["total_sessions"], 1)
        self.assertEqual(stats_resp.data["total_arrows"], 6)
        self.assertEqual(stats_resp.data["best_session_score"], 44)

    def test_exam_workflow_anti_cheat_rankings_and_excel_export(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])
        stu_c_client = self._auth_client(self.student_c_tokens["access"])

        # 1. Teacher creates a class
        cls_resp = teacher_client.post(
            "/api/v1/classes/",
            {"name": "2026秋 射箭选修1班", "semester": "2026-2027-1"},
            format="json",
        )
        self.assertEqual(cls_resp.status_code, 201, cls_resp.data)
        class_id = cls_resp.data["id"]
        invite_code = cls_resp.data["invite_code"]

        # 2. Students A, B, C join class
        for client, name, sno in [
            (stu_a_client, "张小明", "20260001"),
            (stu_b_client, "李华", "20260002"),
            (stu_c_client, "陈思", "20260003"),
        ]:
            join_resp = client.post(
                "/api/v1/classes/join/",
                {"invite_code": invite_code, "real_name": name, "student_no": sno},
                format="json",
            )
            self.assertEqual(join_resp.status_code, 200, join_resp.data)

        # 3. Teacher publishes an exam task (2 ends x 3 arrows, max score 60) with threshold grading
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

        # 4. Anti-cheat #1: Exam rejects self scoring mode
        bad_self_resp = stu_a_client.post(
            "/api/v1/sessions/",
            {"task_id": task_id, "scoring_mode": "self"},
            format="json",
        )
        self.assertEqual(bad_self_resp.status_code, 403)

        # 5. Student A starts exam session -> waiting_scorer + 5-min QR token
        exam_a_resp = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        self.assertEqual(exam_a_resp.status_code, 201, exam_a_resp.data)
        session_a_id = exam_a_resp.data["id"]
        self.assertEqual(exam_a_resp.data["status"], "waiting_scorer")
        qr_payload = exam_a_resp.data["proxy_qr"]["qr_payload"]
        token_str = exam_a_resp.data["proxy_qr"]["token"]

        # 6. Anti-cheat #2: Student A cannot scan own QR token!
        self_scan_resp = stu_a_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": qr_payload},
            format="json",
        )
        self.assertEqual(self_scan_resp.status_code, 403)

        # 7. Expired QR token check (simulate 6 minutes ago)
        ProxyInviteToken.objects.filter(token=token_str).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        expired_scan_resp = stu_b_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": token_str},
            format="json",
        )
        self.assertEqual(expired_scan_resp.status_code, 410)

        # Refresh QR token and let Student B lock as scorer
        refresh_qr_resp = stu_a_client.post(f"/api/v1/sessions/{session_a_id}/proxy-qr/")
        self.assertEqual(refresh_qr_resp.status_code, 201)
        new_qr_payload = refresh_qr_resp.data["qr_payload"]

        bind_resp = stu_b_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": new_qr_payload},
            format="json",
        )
        self.assertEqual(bind_resp.status_code, 200, bind_resp.data)
        self.assertEqual(bind_resp.data["status"], "in_progress")
        self.assertEqual(bind_resp.data["scorer_id"], self.student_b.id)

        # Student C scanning the already-used QR gets 409 Conflict
        conflict_resp = stu_c_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": new_qr_payload},
            format="json",
        )
        self.assertEqual(conflict_resp.status_code, 409)

        # 8. Anti-cheat #3: Archer (Student A) cannot submit scores in proxy mode
        archer_write_resp = stu_a_client.patch(
            f"/api/v1/sessions/{session_a_id}/scores/",
            {"ends_data": [{"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}]}]},
            format="json",
        )
        self.assertEqual(archer_write_resp.status_code, 403)

        # 9. Locked scorer (Student B) submits and completes exam for Student A (total = 55 -> 100 优秀)
        complete_a = stu_b_client.post(
            f"/api/v1/sessions/{session_a_id}/complete/",
            {
                "ends_data": [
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
                            {"arrow_no": 1, "label": "9"},
                            {"arrow_no": 2, "label": "9"},
                            {"arrow_no": 3, "label": "8"},
                        ],
                    },
                ]
            },
            format="json",
        )
        self.assertEqual(complete_a.status_code, 200, complete_a.data)
        self.assertEqual(complete_a.data["total_score"], 55)
        self.assertEqual(Decimal(complete_a.data["converted_grade"]), Decimal("100.00"))
        self.assertEqual(complete_a.data["grade_label"], "优秀")

        # 10. Student B shoots exam with Student A as scorer (total = 55 too, but MORE X rings -> ranks #1!)
        exam_b_resp = stu_b_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        session_b_id = exam_b_resp.data["id"]
        stu_a_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": exam_b_resp.data["proxy_qr"]["token"]},
            format="json",
        )
        complete_b = stu_a_client.post(
            f"/api/v1/sessions/{session_b_id}/complete/",
            {
                "ends_data": [
                    {
                        "end_no": 1,
                        "arrows": [
                            {"arrow_no": 1, "label": "X"},
                            {"arrow_no": 2, "label": "X"},
                            {"arrow_no": 3, "label": "9"},
                        ],
                    },
                    {
                        "end_no": 2,
                        "arrows": [
                            {"arrow_no": 1, "label": "9"},
                            {"arrow_no": 2, "label": "9"},
                            {"arrow_no": 3, "label": "8"},
                        ],
                    },
                ]
            },
            format="json",
        )
        self.assertEqual(complete_b.status_code, 200)

        # 11. Verify World Archery tie-breaking in rankings (both 55 & two 10+X, but Student B has 2 X vs 1 X)
        rank_resp = teacher_client.get(f"/api/v1/tasks/{task_id}/rankings/")
        self.assertEqual(rank_resp.status_code, 200, rank_resp.data)
        self.assertEqual(rank_resp.data["summary"]["total_students"], 3)
        self.assertEqual(rank_resp.data["summary"]["completed_count"], 2)
        self.assertEqual(rank_resp.data["summary"]["uncompleted_count"], 1)
        self.assertEqual(len(rank_resp.data["uncompleted_students"]), 1)
        self.assertEqual(rank_resp.data["rankings"][0]["student_id"], self.student_b.id)
        self.assertEqual(rank_resp.data["rankings"][1]["student_id"], self.student_a.id)

        # 12. Excel Export via temporary signed download link AND direct JWT stream
        link_resp = teacher_client.post(f"/api/v1/tasks/{task_id}/export-link/")
        self.assertEqual(link_resp.status_code, 200, link_resp.data)
        self.assertTrue(link_resp.data["filename"].endswith(".xlsx"))

        # Anonymous client can download using the short-lived signed token (simulating wx.downloadFile)
        export_url = link_resp.data["download_url"]
        rel_url = export_url.split("http://testserver")[-1]
        dl_resp = self.client.get(rel_url)
        self.assertEqual(dl_resp.status_code, 200)
        self.assertEqual(
            dl_resp["Content-Type"],
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        # Parse the real .xlsx bytes and assert content
        wb = load_workbook(BytesIO(dl_resp.content))
        self.assertEqual(wb.sheetnames, ["成绩汇总", "每箭明细"])
        ws_summary = wb["成绩汇总"]
        # Header + 2 completed + 1 uncompleted = 4 rows
        self.assertEqual(ws_summary.max_row, 4)
        self.assertEqual(ws_summary.cell(2, 3).value, "李华")
        self.assertEqual(ws_summary.cell(2, 8).value, 55)
        self.assertEqual(ws_summary.cell(2, 15).value, 100.0)
        self.assertEqual(ws_summary.cell(4, 3).value, "陈思")
        self.assertEqual(ws_summary.cell(4, 21).value, "未完成")

        # Student cannot export Excel
        stu_export_resp = stu_a_client.get(f"/api/v1/tasks/{task_id}/export/")
        self.assertEqual(stu_export_resp.status_code, 403)

    def test_database_level_exam_anti_cheat_constraints(self):
        """Verify DB CheckConstraints block exam cheating even on direct ORM writes."""
        cls = ArcheryClass.objects.create(teacher=self.teacher, name="约束测试班")
        task = ArcheryTask.objects.create(
            archery_class=cls,
            created_by=self.teacher,
            title="约束测试考试",
            task_type=ArcheryTask.TaskType.EXAM,
        )
        # Constraint 1: is_exam=True with scoring_mode='self' must fail at DB level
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

        # Constraint 2: is_exam=True with scorer == archer must fail at DB level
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
        # Refresh invite code works
        ref_resp = teacher_client.post(f"/api/v1/classes/{class_id}/refresh-code/")
        self.assertEqual(ref_resp.status_code, 200)
        new_code = ref_resp.data["invite_code"]

        stu_a_client.post(
            "/api/v1/classes/join/",
            {"invite_code": new_code, "real_name": "赵一", "student_no": "20261001"},
            format="json",
        )
        stu_b_client.post(
            "/api/v1/classes/join/",
            {"invite_code": new_code, "real_name": "钱二", "student_no": "20261002"},
            format="json",
        )

        # Create exam with linear conversion (target_full_ring=30 -> 100pts) and allow_x_ring=False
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
        self.assertEqual(task_resp.status_code, 201, task_resp.data)
        task_id = task_resp.data["id"]

        s1 = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        session_id = s1.data["id"]
        stu_b_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": s1.data["proxy_qr"]["token"]},
            format="json",
        )

        # X ring must be rejected when allow_x_ring=False
        x_reject = stu_b_client.patch(
            f"/api/v1/sessions/{session_id}/scores/",
            {"ends_data": [{"end_no": 1, "arrows": [{"arrow_no": 1, "label": "X"}]}]},
            format="json",
        )
        self.assertEqual(x_reject.status_code, 400)

        # Complete with 24/30 -> 80.00 及格
        comp = stu_b_client.post(
            f"/api/v1/sessions/{session_id}/complete/",
            {
                "ends_data": [
                    {
                        "end_no": 1,
                        "arrows": [
                            {"arrow_no": 1, "label": "8"},
                            {"arrow_no": 2, "label": "8"},
                            {"arrow_no": 3, "label": "8"},
                        ],
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(comp.status_code, 200)
        self.assertEqual(Decimal(comp.data["converted_grade"]), Decimal("80.00"))
        self.assertEqual(Decimal(comp.data["score_variance"]), Decimal("0.0000"))

        # Second attempt blocked while first completed session stands
        blocked = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        self.assertEqual(blocked.status_code, 400)

        # Teacher voids anomalous session -> releases retry attempt
        void_resp = teacher_client.post(
            f"/api/v1/sessions/{session_id}/void/",
            {"reason": "弓弦断裂重测"},
            format="json",
        )
        self.assertEqual(void_resp.status_code, 200)
        self.assertEqual(void_resp.data["status"], "voided")

        # Now Student A can start a fresh exam session
        retry_resp = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        self.assertEqual(retry_resp.status_code, 201)

        # Class rankings API returns cleanly
        cls_rank = stu_a_client.get(f"/api/v1/classes/{class_id}/rankings/")
        self.assertEqual(cls_rank.status_code, 200)
        self.assertEqual(cls_rank.data["total_students"], 2)

    def test_custom_avatar_upload_and_teacher_sees_real_name_and_student_no(self):
        tmp_media = tempfile.mkdtemp()
        try:
            with override_settings(MEDIA_ROOT=tmp_media):
                teacher_client = self._auth_client(self.teacher_tokens["access"])
                stu_client = self._auth_client(self.student_a_tokens["access"])

                # 1. Student joins class with official real_name & student_no
                cls_resp = teacher_client.post("/api/v1/classes/", {"name": "实名核验班"}, format="json")
                class_id = cls_resp.data["id"]
                invite_code = cls_resp.data["invite_code"]
                stu_client.post(
                    "/api/v1/classes/join/",
                    {"invite_code": invite_code, "real_name": "林清风", "student_no": "20269999"},
                    format="json",
                )

                # 2. Student sets custom nickname (e.g. from WeChat or custom) & uploads PNG avatar
                stu_client.put("/api/v1/users/me/", {"nickname": "神箭手小风"}, format="json")

                # Reject non-image payload
                bad_file = SimpleUploadedFile("fake.jpg", b"not-an-image", content_type="image/jpeg")
                bad_resp = stu_client.post("/api/v1/users/me/avatar/", {"file": bad_file}, format="multipart")
                self.assertEqual(bad_resp.status_code, 400)

                # Valid 1x1 PNG header + bytes
                png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
                good_file = SimpleUploadedFile("avatar.png", png_bytes, content_type="image/png")
                up_resp = stu_client.post("/api/v1/users/me/avatar/", {"file": good_file}, format="multipart")
                self.assertEqual(up_resp.status_code, 200, up_resp.data)
                self.assertEqual(up_resp.data["social_name"], "神箭手小风")
                self.assertEqual(up_resp.data["real_name"], "林清风")
                self.assertIn("/media/avatars/user_", up_resp.data["avatar_url"])

                # Stored in DB as domain-portable relative path
                self.student_a.refresh_from_db()
                self.assertTrue(self.student_a.avatar_url.startswith("/media/avatars/"))

                # 3. Teacher roster still sees official real_name + student_no (not custom nickname)
                members_resp = teacher_client.get(f"/api/v1/classes/{class_id}/members/")
                self.assertEqual(members_resp.status_code, 200)
                member = members_resp.data["results"][0]
                self.assertEqual(member["real_name"], "林清风")
                self.assertEqual(member["student_no"], "20269999")
                self.assertNotIn("nickname", member)
        finally:
            shutil.rmtree(tmp_media, ignore_errors=True)

    def test_delete_free_session_block_task_session_and_task_cascade_delete(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])

        # 1. Free practice session can be deleted by archer, NOT by proxy scorer
        free_resp = stu_a_client.post(
            "/api/v1/sessions/",
            {"scoring_mode": "proxy", "distance": 18, "total_ends": 1, "arrows_per_end": 3},
            format="json",
        )
        free_id = free_resp.data["id"]
        stu_b_client.post(
            "/api/v1/sessions/bind-scorer/",
            {"token": free_resp.data["proxy_qr"]["token"]},
            format="json",
        )
        # Proxy scorer cannot delete archer's free practice
        self.assertEqual(stu_b_client.delete(f"/api/v1/sessions/{free_id}/").status_code, 403)
        # Archer CAN delete own free practice
        self.assertEqual(stu_a_client.delete(f"/api/v1/sessions/{free_id}/").status_code, 204)
        self.assertFalse(ScoringSession.objects.filter(pk=free_id).exists())

        # 2. Student CANNOT delete teacher's task session; teacher deleting task cascades all sessions
        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "任务级联删除班"}, format="json")
        class_id = cls_resp.data["id"]
        stu_a_client.post(
            "/api/v1/classes/join/",
            {"invite_code": cls_resp.data["invite_code"], "real_name": "甲同学", "student_no": "20268801"},
            format="json",
        )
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
        self.assertFalse(ts_resp.data["can_delete"])

        # Student deletion blocked with 403
        del_stu_resp = stu_a_client.delete(f"/api/v1/sessions/{ts_id}/")
        self.assertEqual(del_stu_resp.status_code, 403)
        self.assertTrue(ScoringSession.objects.filter(pk=ts_id).exists())

        # Student cannot delete teacher's task either
        self.assertEqual(stu_a_client.delete(f"/api/v1/tasks/{task_id}/").status_code, 403)

        # Teacher deletes task -> automatically deletes task and associated sessions
        del_task_resp = teacher_client.delete(f"/api/v1/tasks/{task_id}/")
        self.assertEqual(del_task_resp.status_code, 204)
        self.assertFalse(ArcheryTask.objects.filter(pk=task_id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=ts_id).exists())

    def test_account_cancellation_cascades_for_student_and_teacher(self):
        teacher_client = self._auth_client(self.teacher_tokens["access"])
        stu_a_client = self._auth_client(self.student_a_tokens["access"])
        stu_b_client = self._auth_client(self.student_b_tokens["access"])

        # Setup class, exam task, and sessions
        cls_resp = teacher_client.post("/api/v1/classes/", {"name": "注销级联测试班"}, format="json")
        class_id = cls_resp.data["id"]
        invite_code = cls_resp.data["invite_code"]
        stu_a_client.post(
            "/api/v1/classes/join/",
            {"invite_code": invite_code, "real_name": "考生A", "student_no": "20267701"},
            format="json",
        )
        stu_b_client.post(
            "/api/v1/classes/join/",
            {"invite_code": invite_code, "real_name": "代记B", "student_no": "20267702"},
            format="json",
        )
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

        # Student A takes exam with Student B as scorer
        exam_a = stu_a_client.post("/api/v1/sessions/", {"task_id": task_id}, format="json")
        exam_a_id = exam_a.data["id"]
        stu_b_client.post("/api/v1/sessions/bind-scorer/", {"token": exam_a.data["proxy_qr"]["token"]}, format="json")
        stu_b_client.post(
            f"/api/v1/sessions/{exam_a_id}/complete/",
            {
                "ends_data": [
                    {"end_no": 1, "arrows": [{"arrow_no": 1, "label": "9"}, {"arrow_no": 2, "label": "9"}, {"arrow_no": 3, "label": "9"}]}
                ]
            },
            format="json",
        )

        # Student A also has a free practice session; Student B also has a free practice session
        free_a_id = stu_a_client.post("/api/v1/sessions/", {"scoring_mode": "self", "total_ends": 1, "arrows_per_end": 3}, format="json").data["id"]
        free_b_id = stu_b_client.post("/api/v1/sessions/", {"scoring_mode": "self", "total_ends": 1, "arrows_per_end": 3}, format="json").data["id"]

        # 1. Student B cancels account -> B & B's own sessions deleted; A's completed exam preserved with scorer=None
        cancel_b = stu_b_client.delete("/api/v1/users/me/")
        self.assertEqual(cancel_b.status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.student_b.id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=free_b_id).exists())
        exam_a_obj = ScoringSession.objects.get(pk=exam_a_id)
        self.assertIsNone(exam_a_obj.scorer_id)

        # 2. Teacher cancels account -> teacher, class, task, and exam_a deleted; Student A & A's free practice intact
        cancel_t = teacher_client.delete("/api/v1/users/me/")
        self.assertEqual(cancel_t.status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.teacher.id).exists())
        self.assertFalse(ArcheryClass.objects.filter(pk=class_id).exists())
        self.assertFalse(ArcheryTask.objects.filter(pk=task_id).exists())
        self.assertFalse(ScoringSession.objects.filter(pk=exam_a_id).exists())
        self.assertTrue(User.objects.filter(pk=self.student_a.id).exists())
        self.assertTrue(ScoringSession.objects.filter(pk=free_a_id).exists())

