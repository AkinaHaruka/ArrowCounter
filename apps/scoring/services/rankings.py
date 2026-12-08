"""Task rankings, class leaderboards, and personal analytics services."""
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP

from django.utils import timezone

from apps.classes.models import ArcheryClass, ArcheryTask, ClassMembership

from ..models import ScoringSession


def _fmt_dec(val: Decimal | float | None, places: str = "0.01") -> str | None:
    if val is None:
        return None
    return str(Decimal(str(val)).quantize(Decimal(places), rounding=ROUND_HALF_UP))


def _session_rank_sort_key(session: ScoringSession, sort_by: str = "total_score") -> tuple:
    """World Archery standard tie-break: total_score -> 10+X -> X -> lower variance -> earlier completion."""
    completed_ts = session.completed_at.timestamp() if session.completed_at else float("inf")
    if sort_by == "converted_grade" and session.converted_grade is not None:
        return (
            -float(session.converted_grade),
            -session.total_score,
            -session.ten_plus_x_count,
            -session.x_count,
            float(session.score_variance),
            completed_ts,
        )
    return (
        -session.total_score,
        -session.ten_plus_x_count,
        -session.x_count,
        float(session.score_variance),
        completed_ts,
    )


def get_best_sessions_for_task(
    task: ArcheryTask,
    sort_by: str = "total_score",
) -> list[ScoringSession]:
    """Return each student's best completed session for the task, sorted by ranking rule."""
    sessions = list(
        ScoringSession.objects.filter(
            task=task,
            status=ScoringSession.Status.COMPLETED,
        )
        .select_related("archer", "scorer")
        .order_by("archer_id", "-total_score", "-ten_plus_x_count", "-x_count", "score_variance", "completed_at")
    )

    best_by_archer: dict[int, ScoringSession] = {}
    for s in sessions:
        existing = best_by_archer.get(s.archer_id)
        if existing is None or _session_rank_sort_key(s, sort_by) < _session_rank_sort_key(existing, sort_by):
            best_by_archer[s.archer_id] = s

    ranked_sessions = list(best_by_archer.values())
    ranked_sessions.sort(key=lambda s: _session_rank_sort_key(s, sort_by))
    return ranked_sessions


def build_task_rankings(
    task: ArcheryTask,
    current_user,
    sort_by: str = "total_score",
) -> dict:
    """Build ranked leaderboard + completion summary for a classroom task or exam."""
    ranked_sessions = get_best_sessions_for_task(task, sort_by=sort_by)
    completed_archer_ids = {s.archer_id for s in ranked_sessions}

    active_memberships = list(
        ClassMembership.objects.filter(
            archery_class_id=task.archery_class_id,
            status=ClassMembership.Status.ACTIVE,
        )
        .select_related("student")
        .order_by("student__student_no", "joined_at")
    )
    total_students = len(active_memberships)

    rankings = []
    my_rank = None
    total_score_sum = 0
    pass_count = 0
    graded_count = 0
    pass_threshold = Decimal(str((task.scoring_rule or {}).get("pass_grade", 60)))

    for idx, session in enumerate(ranked_sessions, start=1):
        total_score_sum += session.total_score
        if session.converted_grade is not None:
            graded_count += 1
            if session.converted_grade >= pass_threshold:
                pass_count += 1

        entry = {
            "rank": idx,
            "session_id": session.id,
            "student_id": session.archer_id,
            "real_name": session.archer.real_name or session.archer.display_name,
            "display_name": session.archer.display_name,
            "student_no": session.archer.student_no or "",
            "total_score": session.total_score,
            "avg_score": _fmt_dec(session.avg_score, "0.01"),
            "score_variance": _fmt_dec(session.score_variance, "0.0001"),
            "score_std_dev": _fmt_dec(session.score_std_dev, "0.0001"),
            "ten_plus_x_count": session.ten_plus_x_count,
            "x_count": session.x_count,
            "miss_count": session.miss_count,
            "converted_grade": _fmt_dec(session.converted_grade, "0.01"),
            "grade_label": session.grade_label,
            "scoring_mode": session.scoring_mode,
            "scorer_name": session.scorer.display_name if session.scorer else "",
            "scorer_student_no": (session.scorer.student_no or "") if session.scorer else "",
            "completed_at": session.completed_at,
        }
        rankings.append(entry)
        if current_user and session.archer_id == current_user.id:
            my_rank = entry

    completed_count = len(ranked_sessions)
    avg_total_score = (
        _fmt_dec(total_score_sum / completed_count, "0.01")
        if completed_count > 0
        else "0.00"
    )
    highest_total_score = ranked_sessions[0].total_score if ranked_sessions else 0
    pass_rate = (
        _fmt_dec((pass_count / graded_count) * 100, "0.1")
        if graded_count > 0
        else None
    )

    is_teacher_viewer = bool(
        current_user
        and (current_user.is_superuser or task.archery_class.teacher_id == current_user.id)
    )
    uncompleted_students = []
    if is_teacher_viewer:
        for m in active_memberships:
            if m.student_id not in completed_archer_ids:
                uncompleted_students.append(
                    {
                        "student_id": m.student_id,
                        "real_name": m.student.real_name or m.student.display_name,
                        "student_no": m.student.student_no or "",
                    }
                )

    return {
        "task_id": task.id,
        "task_title": task.title,
        "task_type": task.task_type,
        "summary": {
            "total_students": total_students,
            "completed_count": completed_count,
            "uncompleted_count": max(0, total_students - completed_count),
            "avg_total_score": avg_total_score,
            "highest_total_score": highest_total_score,
            "pass_rate": pass_rate,
        },
        "rankings": rankings,
        "my_rank": my_rank,
        "uncompleted_students": uncompleted_students,
    }


def build_class_rankings(
    archery_class: ArcheryClass,
    current_user,
    *,
    distance: int | None = None,
    task_type: str | None = None,
) -> dict:
    """Aggregate class-wide leaderboard across completed sessions within the class."""
    active_members = list(
        ClassMembership.objects.filter(
            archery_class=archery_class,
            status=ClassMembership.Status.ACTIVE,
        ).select_related("student")
    )
    member_ids = [m.student_id for m in active_members]
    member_map = {m.student_id: m.student for m in active_members}

    qs = ScoringSession.objects.filter(
        archery_class=archery_class,
        archer_id__in=member_ids,
        status=ScoringSession.Status.COMPLETED,
    )
    if distance is not None:
        qs = qs.filter(distance=distance)
    if task_type in (ArcheryTask.TaskType.PRACTICE, ArcheryTask.TaskType.EXAM):
        qs = qs.filter(task__task_type=task_type)

    buckets: dict[int, dict] = {}
    for s in qs.only(
        "archer_id",
        "total_arrows",
        "total_score",
        "score_variance",
        "ten_plus_x_count",
        "x_count",
    ):
        b = buckets.setdefault(
            s.archer_id,
            {
                "sessions_count": 0,
                "total_arrows": 0,
                "total_score_sum": 0,
                "best_total_score": 0,
                "variance_sum": Decimal("0"),
                "ten_plus_x_count": 0,
                "x_count": 0,
            },
        )
        b["sessions_count"] += 1
        b["total_arrows"] += s.total_arrows
        b["total_score_sum"] += s.total_score
        b["best_total_score"] = max(b["best_total_score"], s.total_score)
        b["variance_sum"] += s.score_variance
        b["ten_plus_x_count"] += s.ten_plus_x_count
        b["x_count"] += s.x_count

    rows = []
    for student_id, stats in buckets.items():
        student = member_map[student_id]
        avg_arrow = (
            stats["total_score_sum"] / stats["total_arrows"]
            if stats["total_arrows"] > 0
            else 0.0
        )
        avg_var = (
            stats["variance_sum"] / stats["sessions_count"]
            if stats["sessions_count"] > 0
            else Decimal("0")
        )
        rows.append(
            {
                "student_id": student_id,
                "real_name": student.real_name or student.display_name,
                "display_name": student.display_name,
                "student_no": student.student_no or "",
                "sessions_count": stats["sessions_count"],
                "total_arrows": stats["total_arrows"],
                "avg_arrow_score": _fmt_dec(avg_arrow, "0.01"),
                "best_total_score": stats["best_total_score"],
                "avg_variance": _fmt_dec(avg_var, "0.0001"),
                "ten_plus_x_count": stats["ten_plus_x_count"],
                "x_count": stats["x_count"],
                "_sort_avg": avg_arrow,
                "_sort_var": float(avg_var),
            }
        )

    rows.sort(
        key=lambda r: (
            -r["_sort_avg"],
            -r["best_total_score"],
            -r["ten_plus_x_count"],
            -r["x_count"],
            r["_sort_var"],
        )
    )

    my_rank = None
    rankings = []
    for idx, row in enumerate(rows, start=1):
        row.pop("_sort_avg", None)
        row.pop("_sort_var", None)
        row["rank"] = idx
        rankings.append(row)
        if current_user and row["student_id"] == current_user.id:
            my_rank = row

    return {
        "class_id": archery_class.id,
        "class_name": archery_class.name,
        "total_students": len(active_members),
        "ranked_count": len(rankings),
        "rankings": rankings,
        "my_rank": my_rank,
    }


def build_user_stats(
    user,
    *,
    distance: int | None = None,
    days: int = 30,
) -> dict:
    """Build career summary & recent scoring trend for the current user."""
    qs = ScoringSession.objects.filter(
        archer=user,
        status=ScoringSession.Status.COMPLETED,
    )
    if distance is not None:
        qs = qs.filter(distance=distance)

    sessions = list(qs.order_by("completed_at"))
    total_sessions = len(sessions)
    total_arrows = sum(s.total_arrows for s in sessions)
    total_score_sum = sum(s.total_score for s in sessions)
    best_session_score = max((s.total_score for s in sessions), default=0)
    total_ten_plus_x = sum(s.ten_plus_x_count for s in sessions)
    total_x = sum(s.x_count for s in sessions)

    overall_avg_score = (
        _fmt_dec(total_score_sum / total_arrows, "0.01")
        if total_arrows > 0
        else "0.00"
    )
    avg_variance = (
        _fmt_dec(sum(s.score_variance for s in sessions) / total_sessions, "0.0001")
        if total_sessions > 0
        else "0.0000"
    )

    cutoff = timezone.now() - timedelta(days=max(1, min(days, 365)))
    recent_sessions = [
        s for s in sessions if s.completed_at and s.completed_at >= cutoff
    ][-15:]

    recent_trend = [
        {
            "session_id": s.id,
            "date": timezone.localtime(s.completed_at).strftime("%m-%d"),
            "distance": s.distance,
            "total_score": s.total_score,
            "avg_score": _fmt_dec(s.avg_score, "0.01"),
            "score_variance": _fmt_dec(s.score_variance, "0.0001"),
            "is_exam": s.is_exam,
        }
        for s in recent_sessions
    ]

    proxy_helped_count = ScoringSession.objects.filter(
        scorer=user,
        scoring_mode=ScoringSession.ScoringMode.PROXY,
        status=ScoringSession.Status.COMPLETED,
    ).exclude(archer=user).count()

    return {
        "total_sessions": total_sessions,
        "total_arrows": total_arrows,
        "best_session_score": best_session_score,
        "overall_avg_score": overall_avg_score,
        "avg_variance": avg_variance,
        "total_ten_plus_x": total_ten_plus_x,
        "total_x": total_x,
        "proxy_helped_count": proxy_helped_count,
        "recent_trend": recent_trend,
    }
