"""Views for ScoringSession lifecycle, proxy QR binding, and personal stats."""
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.classes.models import ArcheryTask, ClassMembership
from apps.common.exceptions import BusinessError
from apps.common.permissions import IsPasswordChanged

from .models import ProxyInviteToken, ScoringSession
from .serializers import (
    BindScorerSerializer,
    ProxyQRSerializer,
    ScoringSessionCompleteSerializer,
    ScoringSessionCreateSerializer,
    ScoringSessionDetailSerializer,
    ScoringSessionListSerializer,
    ScoringSessionScoresUpdateSerializer,
    SwitchScoringModeSerializer,
    VoidSessionSerializer,
)
from .services.calculator import validate_and_calculate_session
from .services.proxy_service import bind_scorer_by_token, issue_proxy_token
from .services.rankings import build_user_stats


class ScoringSessionViewSet(
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.ListModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Manage archery scoring sessions, proxy QR lock, real-time score saving, deletion, and settlement.

    Direct PUT/PATCH on /sessions/{id}/ is intentionally disabled so all score mutations
    must go through /scores/ or /complete/ with full anti-cheat & server-side calculation.
    """

    http_method_names = ["get", "post", "put", "patch", "delete", "head", "options"]
    permission_classes = [permissions.IsAuthenticated, IsPasswordChanged]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return ScoringSession.objects.none()
        user = self.request.user
        qs = ScoringSession.objects.select_related(
            "archer",
            "scorer",
            "task",
            "archery_class",
            "archery_class__teacher",
        )

        access_q = Q(archer=user) | Q(scorer=user) | Q(archery_class__teacher=user)
        # Allow active classmates read-only access ONLY to completed task/class sessions on retrieve
        if self.action == "retrieve":
            access_q |= Q(
                status=ScoringSession.Status.COMPLETED,
                task__isnull=False,
                archery_class__memberships__student=user,
                archery_class__memberships__status=ClassMembership.Status.ACTIVE,
            )
        qs = qs.filter(access_q).distinct()

        scope = self.request.query_params.get("scope")
        if scope == "archer":
            qs = qs.filter(archer=user)
        elif scope == "scorer":
            qs = qs.filter(scorer=user).exclude(archer=user)

        task_id = self.request.query_params.get("task_id")
        if task_id and task_id.isdigit():
            qs = qs.filter(task_id=int(task_id))

        class_id = self.request.query_params.get("class_id")
        if class_id and class_id.isdigit():
            qs = qs.filter(archery_class_id=int(class_id))

        session_status = self.request.query_params.get("status")
        if session_status in ScoringSession.Status.values:
            qs = qs.filter(status=session_status)

        is_exam = self.request.query_params.get("is_exam")
        if is_exam is not None:
            qs = qs.filter(is_exam=is_exam.lower() in ("1", "true", "yes"))

        return qs

    def get_serializer_class(self):
        if self.action == "list":
            return ScoringSessionListSerializer
        return ScoringSessionDetailSerializer

    def _assert_can_edit(self, session: ScoringSession, user) -> None:
        if session.status == ScoringSession.Status.WAITING_SCORER:
            raise BusinessError("该场次尚未锁定记分员，请先完成扫码绑定。", code="waiting_scorer", status_code=409)
        if session.status == ScoringSession.Status.COMPLETED:
            raise BusinessError("该场次已结算完成，不可修改成绩。", code="session_completed", status_code=409)
        if session.status == ScoringSession.Status.VOIDED:
            raise BusinessError("该场次已作废。", code="session_voided", status_code=409)

        require_proxy = session.is_exam or (session.task is not None and session.task.require_proxy_scorer)
        if require_proxy:
            if session.scoring_mode != ScoringSession.ScoringMode.PROXY:
                raise BusinessError("考试/任务强制要求他人扫码代记。", code="exam_proxy_required", status_code=403)
            if not session.scorer_id or session.scorer_id == session.archer_id:
                raise BusinessError("防作弊校验失败：记分员不能与射手为同一人。", code="anti_cheat_failed", status_code=403)

        if not session.is_editable_by(user):
            if session.scoring_mode == ScoringSession.ScoringMode.PROXY and user.id == session.archer_id:
                raise BusinessError(
                    "当前场次处于他人代记模式，仅已锁定的记分员可录入环数。",
                    code="archer_readonly_in_proxy",
                    status_code=403,
                )
            raise BusinessError("您无权修改该场次的环数记录。", code="forbidden", status_code=403)

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        serializer = ScoringSessionCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = request.user

        task_id = data.get("task_id")
        task: ArcheryTask | None = None

        if task_id:
            task = ArcheryTask.objects.select_related("archery_class").filter(pk=task_id).first()
            if not task:
                raise BusinessError("指定任务不存在。", code="task_not_found", status_code=404)

            is_member = ClassMembership.objects.filter(
                archery_class_id=task.archery_class_id,
                student=user,
                status=ClassMembership.Status.ACTIVE,
            ).exists()
            is_teacher = user.is_superuser or task.archery_class.teacher_id == user.id
            if not (is_member or is_teacher):
                raise BusinessError("您尚未加入该任务所属班级，无法参与。", code="not_class_member", status_code=403)

            if task.status != ArcheryTask.Status.PUBLISHED:
                raise BusinessError("该任务当前未开放提交。", code="task_not_published", status_code=400)

            now = timezone.now()
            if task.start_time and now < task.start_time:
                raise BusinessError("该任务尚未到开始时间。", code="task_not_started", status_code=400)
            if task.end_time and now > task.end_time:
                raise BusinessError("该任务已过截止时间。", code="task_ended", status_code=400)

            # Reuse active unfinished session if requested (especially helpful for single-attempt exams)
            if data.get("reuse_active", True):
                existing_active = (
                    ScoringSession.objects.filter(
                        task=task,
                        archer=user,
                        status__in=[
                            ScoringSession.Status.WAITING_SCORER,
                            ScoringSession.Status.IN_PROGRESS,
                        ],
                    )
                    .select_related("archer", "scorer", "task", "archery_class")
                    .order_by("-created_at")
                    .first()
                )
                if existing_active:
                    proxy_qr = None
                    if existing_active.status == ScoringSession.Status.WAITING_SCORER:
                        active_token = (
                            existing_active.proxy_tokens.filter(
                                status=ProxyInviteToken.Status.PENDING,
                                expires_at__gt=now,
                            )
                            .order_by("-created_at")
                            .first()
                        )
                        if not active_token:
                            active_token = issue_proxy_token(existing_active, user)
                        proxy_qr = ProxyQRSerializer(active_token).data
                    resp_data = ScoringSessionDetailSerializer(
                        existing_active, context={"request": request}
                    ).data
                    if proxy_qr:
                        resp_data["proxy_qr"] = proxy_qr
                    resp_data["reused"] = True
                    return Response(resp_data, status=status.HTTP_200_OK)

            # Enforce attempt limit
            if task.max_attempts > 0:
                completed_attempts = ScoringSession.objects.filter(
                    task=task,
                    archer=user,
                    status=ScoringSession.Status.COMPLETED,
                ).count()
                if completed_attempts >= task.max_attempts:
                    raise BusinessError(
                        f"您已完成该任务（限 {task.max_attempts} 次），如需重测请联系教师作废异常记录。",
                        code="max_attempts_reached",
                        status_code=400,
                    )

            # Anti-cheat: exam / require_proxy_scorer strictly forbids self scoring
            requested_mode = data.get("scoring_mode")
            if task.is_exam or task.require_proxy_scorer:
                if requested_mode == ScoringSession.ScoringMode.SELF:
                    raise BusinessError(
                        "考试模式强制要求他人扫码代记，禁止选择自记模式。",
                        code="exam_proxy_required",
                        status_code=403,
                    )
                scoring_mode = ScoringSession.ScoringMode.PROXY
            else:
                scoring_mode = requested_mode or ScoringSession.ScoringMode.SELF

            distance = task.distance
            total_ends = task.total_ends
            arrows_per_end = task.arrows_per_end
            allow_x_ring = task.allow_x_ring
            archery_class = task.archery_class
            is_exam = task.is_exam
        else:
            scoring_mode = data.get("scoring_mode") or ScoringSession.ScoringMode.SELF
            distance = data["distance"]
            total_ends = data["total_ends"]
            arrows_per_end = data["arrows_per_end"]
            allow_x_ring = data["allow_x_ring"]
            archery_class = None
            is_exam = False

        if scoring_mode == ScoringSession.ScoringMode.SELF:
            session_status = ScoringSession.Status.IN_PROGRESS
            scorer = user
        else:
            session_status = ScoringSession.Status.WAITING_SCORER
            scorer = None

        session = ScoringSession.objects.create(
            archer=user,
            scorer=scorer,
            task=task,
            archery_class=archery_class,
            is_exam=is_exam,
            scoring_mode=scoring_mode,
            status=session_status,
            distance=distance,
            total_ends=total_ends,
            arrows_per_end=arrows_per_end,
            allow_x_ring=allow_x_ring,
            ends_data=[],
        )

        proxy_qr = None
        if scoring_mode == ScoringSession.ScoringMode.PROXY:
            token_obj = issue_proxy_token(session, user)
            proxy_qr = ProxyQRSerializer(token_obj).data

        output = ScoringSessionDetailSerializer(session, context={"request": request}).data
        if proxy_qr:
            output["proxy_qr"] = proxy_qr
        return Response(output, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="proxy-qr")
    def proxy_qr(self, request, pk=None):
        """Generate or refresh a 5-minute proxy scorer QR token."""
        session = self.get_object()
        token_obj = issue_proxy_token(session, request.user)
        return Response(ProxyQRSerializer(token_obj).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post"], url_path="bind-scorer")
    def bind_scorer(self, request):
        """Scan QR token to lock current user as the scorer for that session."""
        serializer = BindScorerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        session = bind_scorer_by_token(serializer.validated_data["token"], request.user)
        output = ScoringSessionDetailSerializer(session, context={"request": request}).data
        return Response(output, status=status.HTTP_200_OK)

    @action(detail=True, methods=["patch", "put"], url_path="scores")
    def update_scores(self, request, pk=None):
        """Incrementally save arrow labels and recalculate live totals server-side."""
        session = self.get_object()
        self._assert_can_edit(session, request.user)

        serializer = ScoringSessionScoresUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        scoring_rule = session.task.scoring_rule if session.task else None
        calc = validate_and_calculate_session(
            serializer.validated_data["ends_data"],
            total_ends=session.total_ends,
            arrows_per_end=session.arrows_per_end,
            allow_x_ring=session.allow_x_ring,
            scoring_rule=scoring_rule,
            require_complete=False,
        )

        session.ends_data = calc["ends_data"]
        session.total_arrows = calc["total_arrows"]
        session.total_score = calc["total_score"]
        session.avg_score = calc["avg_score"]
        session.score_variance = calc["score_variance"]
        session.score_std_dev = calc["score_std_dev"]
        session.ten_plus_x_count = calc["ten_plus_x_count"]
        session.x_count = calc["x_count"]
        session.miss_count = calc["miss_count"]
        session.save(
            update_fields=[
                "ends_data",
                "total_arrows",
                "total_score",
                "avg_score",
                "score_variance",
                "score_std_dev",
                "ten_plus_x_count",
                "x_count",
                "miss_count",
                "updated_at",
            ]
        )
        return Response(
            ScoringSessionDetailSerializer(session, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="complete")
    @transaction.atomic
    def complete(self, request, pk=None):
        """Validate completeness, enforce anti-cheat, compute final stats, and finalize session."""
        session = ScoringSession.objects.select_for_update(of=("self",)).select_related(
            "archer", "scorer", "task", "archery_class"
        ).get(pk=self.get_object().pk)
        self._assert_can_edit(session, request.user)

        serializer = ScoringSessionCompleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw_ends = serializer.validated_data.get("ends_data", session.ends_data)

        scoring_rule = session.task.scoring_rule if session.task else None
        calc = validate_and_calculate_session(
            raw_ends,
            total_ends=session.total_ends,
            arrows_per_end=session.arrows_per_end,
            allow_x_ring=session.allow_x_ring,
            scoring_rule=scoring_rule,
            require_complete=True,
        )

        session.ends_data = calc["ends_data"]
        session.total_arrows = calc["total_arrows"]
        session.total_score = calc["total_score"]
        session.avg_score = calc["avg_score"]
        session.score_variance = calc["score_variance"]
        session.score_std_dev = calc["score_std_dev"]
        session.ten_plus_x_count = calc["ten_plus_x_count"]
        session.x_count = calc["x_count"]
        session.miss_count = calc["miss_count"]
        session.converted_grade = calc["converted_grade"]
        session.grade_label = calc["grade_label"]
        session.status = ScoringSession.Status.COMPLETED
        session.completed_at = timezone.now()
        session.save()

        return Response(
            ScoringSessionDetailSerializer(session, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="switch-mode")
    @transaction.atomic
    def switch_mode(self, request, pk=None):
        """Allow the archer to switch an unfinished session between self and proxy scoring."""
        session = (
            ScoringSession.objects.select_for_update(of=("self",))
            .select_related("archer", "scorer", "task", "archery_class")
            .get(pk=self.get_object().pk)
        )
        user = request.user

        if session.archer_id != user.id:
            raise BusinessError("仅射手本人可切换该场次的记分方式。", code="forbidden", status_code=403)

        if session.status not in (
            ScoringSession.Status.WAITING_SCORER,
            ScoringSession.Status.IN_PROGRESS,
        ):
            raise BusinessError("该场次已结束或已作废，无法切换记分方式。", code="session_closed", status_code=409)

        serializer = SwitchScoringModeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_mode = serializer.validated_data["scoring_mode"]

        if target_mode == session.scoring_mode:
            raise BusinessError("当前已处于目标记分方式，无需重复切换。", code="same_scoring_mode", status_code=400)

        proxy_qr = None
        if target_mode == ScoringSession.ScoringMode.SELF:
            require_proxy = session.is_exam or (
                session.task is not None and session.task.require_proxy_scorer
            )
            if require_proxy:
                raise BusinessError(
                    "该任务/考试强制要求他人扫码代记，禁止切换为自记模式。",
                    code="exam_proxy_required",
                    status_code=403,
                )
            session.scoring_mode = ScoringSession.ScoringMode.SELF
            session.status = ScoringSession.Status.IN_PROGRESS
            session.scorer = session.archer
            session.scorer_bound_at = None
            session.save(update_fields=["scoring_mode", "status", "scorer", "scorer_bound_at", "updated_at"])

            ProxyInviteToken.objects.filter(
                session=session,
                status=ProxyInviteToken.Status.PENDING,
            ).update(status=ProxyInviteToken.Status.REVOKED)
        else:
            session.scoring_mode = ScoringSession.ScoringMode.PROXY
            session.status = ScoringSession.Status.WAITING_SCORER
            session.scorer = None
            session.scorer_bound_at = None
            session.save(update_fields=["scoring_mode", "status", "scorer", "scorer_bound_at", "updated_at"])

            token_obj = issue_proxy_token(session, user)
            proxy_qr = ProxyQRSerializer(token_obj).data

        output = ScoringSessionDetailSerializer(session, context={"request": request}).data
        if proxy_qr:
            output["proxy_qr"] = proxy_qr
        return Response(output, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="void")
    @transaction.atomic
    def void_session(self, request, pk=None):
        """Void a session (archer may abort unfinished session; teacher may void anomalous class records)."""
        session = self.get_object()
        if session.status == ScoringSession.Status.VOIDED:
            raise BusinessError("该场次已经处于作废状态。", code="already_voided", status_code=400)

        user = request.user
        is_class_teacher = bool(
            user.is_superuser
            or (session.archery_class_id and session.archery_class.teacher_id == user.id)
        )
        is_archer_unfinished = (
            session.archer_id == user.id
            and session.status in (ScoringSession.Status.WAITING_SCORER, ScoringSession.Status.IN_PROGRESS)
        )

        # Exams: archers may not abandon their own attempt, otherwise "start -> see live score ->
        # void -> retry" would bypass max_attempts. Unfinished exam sessions are resumed instead
        # (see create(reuse_active)); anomalies are voided by the class teacher.
        if session.is_exam and not is_class_teacher:
            raise BusinessError(
                "考试场次不可自行放弃，如遇异常请联系授课教师作废。",
                code="exam_void_forbidden",
                status_code=403,
            )

        if not (is_class_teacher or is_archer_unfinished):
            raise BusinessError(
                "仅可放弃本人未完成的场次；已完成成绩仅可由授课教师作废。",
                code="forbidden",
                status_code=403,
            )

        serializer = VoidSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        session.status = ScoringSession.Status.VOIDED
        session.void_reason = serializer.validated_data.get("reason", "").strip()
        session.voided_by = user
        session.save(update_fields=["status", "void_reason", "voided_by", "updated_at"])

        ProxyInviteToken.objects.filter(
            session=session,
            status=ProxyInviteToken.Status.PENDING,
        ).update(status=ProxyInviteToken.Status.REVOKED)

        return Response(
            ScoringSessionDetailSerializer(session, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        """Allow archers to delete their own free-practice sessions; block students from deleting task records."""
        session = self.get_object()
        user = request.user

        if session.task_id is not None:
            is_owner_teacher = bool(
                user.is_superuser
                or (session.archery_class_id and session.archery_class.teacher_id == user.id)
            )
            if not is_owner_teacher:
                raise BusinessError(
                    "教师发布的课堂任务或考试记录不允许自行删除，由授课教师统一管理。",
                    code="task_session_delete_forbidden",
                    status_code=403,
                )
        else:
            if session.archer_id != user.id and not user.is_superuser:
                raise BusinessError(
                    "仅射手本人可删除自己的自由训练记录。",
                    code="forbidden",
                    status_code=403,
                )

        session.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class UserStatsView(APIView):
    """Personal archery career statistics and recent trend."""

    permission_classes = [permissions.IsAuthenticated, IsPasswordChanged]

    @extend_schema(responses={200: dict})
    def get(self, request):
        distance = request.query_params.get("distance")
        days = request.query_params.get("days", "30")
        data = build_user_stats(
            user=request.user,
            distance=int(distance) if distance and distance.isdigit() else None,
            days=int(days) if days.isdigit() else 30,
        )
        return Response(data)
